import { and, eq, inArray, ne } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  academicCalendar,
  classrooms,
  departments,
  faculty,
  facultyAvailability,
  facultySubjects,
  institutions,
  laboratories,
  sections,
  semesters,
  subjects,
  timeSlots,
  timetableEntries,
  timetableVersions,
} from '../db/schema.ts';
import {
  generateTimetableAlternatives,
  validateTimetable,
} from '../domain/schedulerEngine.ts';
import type {
  DayOfWeek,
  ScheduleEntryCandidate,
  SchedulerContext,
} from '../domain/types.ts';

export async function buildSchedulerContextForSection(
  sectionId: number,
  excludeVersionId?: number,
): Promise<SchedulerContext> {
  const [section] = await db
    .select()
    .from(sections)
    .where(eq(sections.id, sectionId))
    .limit(1);
  if (!section) {
    throw new Error('Section not found.');
  }

  const [[semester], [dept]] = await Promise.all([
    db.select().from(semesters).where(eq(semesters.id, section.semesterId)).limit(1),
    db.select().from(departments).where(eq(departments.id, section.departmentId)).limit(1),
  ]);
  if (!semester) {
    throw new Error('Semester not found.');
  }

  const [inst] = await db
    .select()
    .from(institutions)
    .where(eq(institutions.id, dept.institutionId))
    .limit(1);

  const [
    slots,
    sectionSubjects,
    allFaculty,
    allAvail,
    allRooms,
    allLabs,
    calEvents,
    otherVersions,
  ] = await Promise.all([
    db.select().from(timeSlots).where(eq(timeSlots.institutionId, inst.id)),
    db
      .select()
      .from(subjects)
      .where(
        and(
          eq(subjects.departmentId, section.departmentId),
          eq(subjects.semesterNumber, semester.number),
        ),
      ),
    db.select().from(faculty),
    db.select().from(facultyAvailability),
    db.select().from(classrooms),
    db.select().from(laboratories),
    db
      .select()
      .from(academicCalendar)
      .where(eq(academicCalendar.academicYearId, semester.academicYearId)),
    db
      .select({
        id: timetableVersions.id,
        sectionName: sections.name,
        status: timetableVersions.status,
      })
      .from(timetableVersions)
      .innerJoin(sections, eq(timetableVersions.sectionId, sections.id))
      .where(
        and(
          eq(timetableVersions.academicYearId, semester.academicYearId),
          ne(timetableVersions.sectionId, sectionId),
          ne(timetableVersions.status, 'REJECTED'),
          ne(timetableVersions.status, 'SUPERSEDED'),
        ),
      ),
  ]);

  const subjectIds = sectionSubjects.map((s) => s.id);
  const activeOtherVersionIds = otherVersions
    .filter((v) => v.id !== excludeVersionId)
    .map((v) => v.id);
  const versionNameMap = new Map(otherVersions.map((v) => [v.id, v.sectionName]));

  const [facSubRows, externalEntries] = await Promise.all([
    subjectIds.length > 0
      ? db.select().from(facultySubjects).where(inArray(facultySubjects.subjectId, subjectIds))
      : Promise.resolve([]),
    activeOtherVersionIds.length > 0
      ? db
          .select()
          .from(timetableEntries)
          .where(inArray(timetableEntries.timetableVersionId, activeOtherVersionIds))
      : Promise.resolve([]),
  ]);

  const facultyBusyMap = new Map<
    number,
    Array<{ dayOfWeek: DayOfWeek; slotNumber: number; source: string }>
  >();
  const roomBusyMap = new Map<
    number,
    Array<{ dayOfWeek: DayOfWeek; slotNumber: number; source: string }>
  >();
  const labBusyMap = new Map<
    number,
    Array<{ dayOfWeek: DayOfWeek; slotNumber: number; source: string }>
  >();

  for (const e of externalEntries) {
    const src = versionNameMap.get(e.timetableVersionId) ?? 'Other Section';
    for (let d = 0; d < (e.durationSlots || 1); d++) {
      const slotNum = e.slotNumber + d;
      const day = e.dayOfWeek as DayOfWeek;
      if (e.facultyId) {
        const list = facultyBusyMap.get(e.facultyId) ?? [];
        list.push({ dayOfWeek: day, slotNumber: slotNum, source: src });
        facultyBusyMap.set(e.facultyId, list);
      }
      if (e.classroomId) {
        const list = roomBusyMap.get(e.classroomId) ?? [];
        list.push({ dayOfWeek: day, slotNumber: slotNum, source: src });
        roomBusyMap.set(e.classroomId, list);
      }
      if (e.laboratoryId) {
        const list = labBusyMap.get(e.laboratoryId) ?? [];
        list.push({ dayOfWeek: day, slotNumber: slotNum, source: src });
        labBusyMap.set(e.laboratoryId, list);
      }
    }
  }

  const facultyAssignments = sectionSubjects
    .map((subj) => {
      const exactSectionMap = facSubRows.find(
        (fs) => fs.subjectId === subj.id && fs.sectionId === sectionId,
      );
      const fallbackMap = facSubRows.find((fs) => fs.subjectId === subj.id);
      const chosenMap = exactSectionMap ?? fallbackMap;
      if (!chosenMap) return null;
      const fac = allFaculty.find((f) => f.id === chosenMap.facultyId);
      if (!fac) return null;
      return {
        facultyId: fac.id,
        facultyName: fac.fullName,
        subjectId: subj.id,
        maxWeeklyHours: fac.maxWeeklyHours,
        maxDailyHours: fac.maxDailyHours,
        unavailableSlots: allAvail
          .filter((a) => a.facultyId === fac.id && !a.isAvailable)
          .map((a) => ({
            dayOfWeek: a.dayOfWeek as DayOfWeek,
            slotNumber: a.slotNumber,
          })),
        externalBusySlots: facultyBusyMap.get(fac.id) ?? [],
      };
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x));

  const deptRooms = allRooms.filter(
    (r) => r.departmentId === section.departmentId || r.isShared,
  );
  const deptLabs = allLabs.filter(
    (l) => l.departmentId === section.departmentId || l.isShared,
  );

  const fixedEvents = calEvents
    .filter(
      (ev) =>
        ev.eventType === 'FIXED_ACTIVITY' &&
        ev.dayOfWeek &&
        ev.slotNumber &&
        (ev.affectsAllDepartments || ev.departmentId === section.departmentId),
    )
    .map((ev) => ({
      dayOfWeek: ev.dayOfWeek as DayOfWeek,
      slotNumber: ev.slotNumber!,
      title: ev.title,
    }));

  const workingDays = (inst.workingDays as DayOfWeek[]).filter((d) =>
    ['MON', 'TUE', 'WED', 'THU', 'FRI'].includes(d),
  );

  return {
    workingDays: workingDays.length > 0 ? workingDays : ['MON', 'TUE', 'WED', 'THU', 'FRI'],
    timeSlots: slots
      .sort((a, b) => a.slotNumber - b.slotNumber)
      .map((s) => ({
        slotNumber: s.slotNumber,
        label: s.label,
        startTime: s.startTime,
        endTime: s.endTime,
        isBreak: s.isBreak,
        breakName: s.breakName,
        isUndesirable: s.isUndesirable,
      })),
    sectionId: section.id,
    sectionName: section.name,
    studentCount: section.studentCount,
    subjects: sectionSubjects.map((s) => ({
      id: s.id,
      code: s.code,
      name: s.name,
      category: s.category,
      subjectType: s.subjectType,
      lectureHoursPerWeek: s.lectureHoursPerWeek,
      practicalHoursPerWeek: s.practicalHoursPerWeek,
      practicalBlockDuration: s.practicalBlockDuration,
      requiredLabType: s.requiredLabType,
    })),
    facultyAssignments,
    classrooms: deptRooms.map((r) => ({
      id: r.id,
      code: r.roomNumber,
      name: `${r.building} · ${r.roomNumber}`,
      capacity: r.capacity,
      roomType: r.roomType,
      isLab: false,
      externalBusySlots: roomBusyMap.get(r.id) ?? [],
    })),
    laboratories: deptLabs.map((l) => ({
      id: l.id,
      code: l.labCode,
      name: l.name,
      capacity: l.capacity,
      roomType: 'LAB',
      isLab: true,
      labType: l.labType,
      externalBusySlots: labBusyMap.get(l.id) ?? [],
    })),
    fixedEvents,
  };
}

export async function generateForSection(sectionId: number, excludeVersionId?: number) {
  const ctx = await buildSchedulerContextForSection(sectionId, excludeVersionId);
  return {
    context: ctx,
    alternatives: generateTimetableAlternatives(ctx),
  };
}

export async function validateEntriesForVersion(
  versionId: number,
  candidateEntries?: ScheduleEntryCandidate[],
) {
  const [version] = await db
    .select()
    .from(timetableVersions)
    .where(eq(timetableVersions.id, versionId))
    .limit(1);
  if (!version) throw new Error('Timetable version not found.');

  const ctx = await buildSchedulerContextForSection(version.sectionId, versionId);

  let entriesToCheck = candidateEntries;
  if (!entriesToCheck) {
    const dbEntries = await db
      .select()
      .from(timetableEntries)
      .where(eq(timetableEntries.timetableVersionId, versionId));
    const allSubj = await db.select().from(subjects);
    const allFac = await db.select().from(faculty);
    const allRooms = await db.select().from(classrooms);
    const allLabs = await db.select().from(laboratories);

    const subjMap = new Map(allSubj.map((s) => [s.id, s]));
    const facMap = new Map(allFac.map((f) => [f.id, f]));
    const roomMap = new Map(allRooms.map((r) => [r.id, r]));
    const labMap = new Map(allLabs.map((l) => [l.id, l]));

    entriesToCheck = dbEntries.map((e) => ({
      dayOfWeek: e.dayOfWeek as DayOfWeek,
      slotNumber: e.slotNumber,
      durationSlots: e.durationSlots,
      subjectId: e.subjectId,
      subjectCode: e.subjectId ? subjMap.get(e.subjectId)?.code : 'EVENT',
      subjectName: e.subjectId ? subjMap.get(e.subjectId)?.name : e.notes,
      facultyId: e.facultyId,
      facultyName: e.facultyId ? facMap.get(e.facultyId)?.fullName : undefined,
      classroomId: e.classroomId,
      classroomCode: e.classroomId ? roomMap.get(e.classroomId)?.roomNumber : undefined,
      laboratoryId: e.laboratoryId,
      laboratoryCode: e.laboratoryId ? labMap.get(e.laboratoryId)?.labCode : undefined,
      entryType: e.entryType as ScheduleEntryCandidate['entryType'],
      isLocked: e.isLocked,
      notes: e.notes,
    }));
  }

  return validateTimetable(entriesToCheck, ctx);
}
