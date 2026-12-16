import type {
  ConflictItem,
  DayOfWeek,
  GeneratedAlternative,
  ScheduleEntryCandidate,
  SchedulerContext,
  SchedulerFacultyInput,
  SchedulerRoomInput,
  SoftScoreBreakdown,
  ValidationResult,
} from './types.ts';

interface SchedulingTask {
  id: string;
  subjectId: number;
  subjectCode: string;
  subjectName: string;
  entryType: 'THEORY' | 'PRACTICAL' | 'TUTORIAL';
  durationSlots: number;
  requiredLabType: string | null;
  faculty: SchedulerFacultyInput;
}

function slotKey(day: DayOfWeek, slot: number): string {
  return `${day}:${slot}`;
}

export function validateTimetable(
  entries: ScheduleEntryCandidate[],
  context: SchedulerContext,
): ValidationResult {
  const hardConflicts: ConflictItem[] = [];
  const softWarnings: ConflictItem[] = [];

  const slotMap = new Map(context.timeSlots.map((s) => [s.slotNumber, s]));
  const facultyMap = new Map<number, SchedulerFacultyInput>();
  for (const fa of context.facultyAssignments) {
    if (!facultyMap.has(fa.facultyId)) {
      facultyMap.set(fa.facultyId, fa);
    }
  }
  const classroomMap = new Map(context.classrooms.map((c) => [c.id, c]));
  const labMap = new Map(context.laboratories.map((l) => [l.id, l]));
  const fixedSet = new Set(context.fixedEvents.map((f) => slotKey(f.dayOfWeek, f.slotNumber)));

  const sectionBusy = new Map<string, number>();
  const facultyBusy = new Map<string, number>();
  const roomBusy = new Map<string, number>();
  const labBusy = new Map<string, number>();

  const facultyWeeklyCount = new Map<number, number>();
  const facultyDailyCount = new Map<string, number>();
  const sectionDailySlots = new Map<DayOfWeek, number[]>();
  const subjectDailyCount = new Map<string, number>();

  for (const day of context.workingDays) {
    sectionDailySlots.set(day, []);
  }

  let undesirableSlotCount = 0;
  let totalInstructionalEntries = 0;
  let roomFitGoodCount = 0;
  let roomCheckedCount = 0;

  entries.forEach((entry, index) => {
    const duration = entry.durationSlots || 1;
    for (let offset = 0; offset < duration; offset++) {
      const currentSlot = entry.slotNumber + offset;
      const key = slotKey(entry.dayOfWeek, currentSlot);
      const slotDef = slotMap.get(currentSlot);

      if (!slotDef) {
        hardConflicts.push({
          severity: 'HARD',
          code: 'INVALID_TIME_SLOT',
          message: `Slot ${currentSlot} on ${entry.dayOfWeek} is outside configured working hours.`,
          dayOfWeek: entry.dayOfWeek,
          slotNumber: currentSlot,
          entryIndex: index,
        });
        continue;
      }

      if (slotDef.isBreak) {
        hardConflicts.push({
          severity: 'HARD',
          code: 'BREAK_PERIOD_VIOLATION',
          message: `${entry.subjectCode ?? 'Session'} overlaps ${slotDef.breakName ?? 'break period'} on ${entry.dayOfWeek} Slot ${currentSlot}.`,
          dayOfWeek: entry.dayOfWeek,
          slotNumber: currentSlot,
          entryIndex: index,
        });
      }

      if (entry.entryType !== 'FIXED_EVENT' && fixedSet.has(key)) {
        hardConflicts.push({
          severity: 'HARD',
          code: 'FIXED_EVENT_CONFLICT',
          message: `${entry.subjectCode ?? 'Class'} conflicts with institutional fixed event on ${entry.dayOfWeek} Slot ${currentSlot}.`,
          dayOfWeek: entry.dayOfWeek,
          slotNumber: currentSlot,
          entryIndex: index,
        });
      }

      if (sectionBusy.has(key)) {
        hardConflicts.push({
          severity: 'HARD',
          code: 'SECTION_DOUBLE_BOOKED',
          message: `Section ${context.sectionName} has multiple classes on ${entry.dayOfWeek} Slot ${currentSlot}.`,
          dayOfWeek: entry.dayOfWeek,
          slotNumber: currentSlot,
          entryIndex: index,
        });
      } else {
        sectionBusy.set(key, index);
        sectionDailySlots.get(entry.dayOfWeek)?.push(currentSlot);
      }

      if (entry.facultyId) {
        const fKey = `${entry.facultyId}:${key}`;
        if (facultyBusy.has(fKey)) {
          hardConflicts.push({
            severity: 'HARD',
            code: 'FACULTY_DOUBLE_BOOKED',
            message: `${entry.facultyName ?? 'Faculty #' + entry.facultyId} is double-booked on ${entry.dayOfWeek} Slot ${currentSlot}.`,
            dayOfWeek: entry.dayOfWeek,
            slotNumber: currentSlot,
            entryIndex: index,
          });
        } else {
          facultyBusy.set(fKey, index);
        }

        const fInfo = facultyMap.get(entry.facultyId);
        if (fInfo) {
          const isUnavailable = fInfo.unavailableSlots.some(
            (u) => u.dayOfWeek === entry.dayOfWeek && u.slotNumber === currentSlot,
          );
          if (isUnavailable) {
            hardConflicts.push({
              severity: 'HARD',
              code: 'FACULTY_UNAVAILABLE',
              message: `${fInfo.facultyName} is marked unavailable on ${entry.dayOfWeek} Slot ${currentSlot}.`,
              dayOfWeek: entry.dayOfWeek,
              slotNumber: currentSlot,
              entryIndex: index,
            });
          }
          const extBusy = fInfo.externalBusySlots.find(
            (b) => b.dayOfWeek === entry.dayOfWeek && b.slotNumber === currentSlot,
          );
          if (extBusy) {
            hardConflicts.push({
              severity: 'HARD',
              code: 'CROSS_SECTION_FACULTY_CONFLICT',
              message: `${fInfo.facultyName} is already assigned to ${extBusy.source} on ${entry.dayOfWeek} Slot ${currentSlot}.`,
              dayOfWeek: entry.dayOfWeek,
              slotNumber: currentSlot,
              entryIndex: index,
            });
          }
        }
      }

      if (entry.classroomId) {
        const rKey = `${entry.classroomId}:${key}`;
        if (roomBusy.has(rKey)) {
          hardConflicts.push({
            severity: 'HARD',
            code: 'CLASSROOM_DOUBLE_BOOKED',
            message: `Classroom ${entry.classroomCode ?? entry.classroomId} is double-booked on ${entry.dayOfWeek} Slot ${currentSlot}.`,
            dayOfWeek: entry.dayOfWeek,
            slotNumber: currentSlot,
            entryIndex: index,
          });
        } else {
          roomBusy.set(rKey, index);
        }

        const room = classroomMap.get(entry.classroomId);
        if (room) {
          if (room.capacity < context.studentCount) {
            hardConflicts.push({
              severity: 'HARD',
              code: 'ROOM_CAPACITY_EXCEEDED',
              message: `Classroom ${room.code} capacity (${room.capacity}) is smaller than section size (${context.studentCount}).`,
              dayOfWeek: entry.dayOfWeek,
              slotNumber: currentSlot,
              entryIndex: index,
            });
          }
          const extRoomBusy = room.externalBusySlots.find(
            (b) => b.dayOfWeek === entry.dayOfWeek && b.slotNumber === currentSlot,
          );
          if (extRoomBusy) {
            hardConflicts.push({
              severity: 'HARD',
              code: 'CROSS_DEPT_ROOM_CONFLICT',
              message: `Classroom ${room.code} is occupied by ${extRoomBusy.source} on ${entry.dayOfWeek} Slot ${currentSlot}.`,
              dayOfWeek: entry.dayOfWeek,
              slotNumber: currentSlot,
              entryIndex: index,
            });
          }
        }
      }

      if (entry.laboratoryId) {
        const lKey = `${entry.laboratoryId}:${key}`;
        if (labBusy.has(lKey)) {
          hardConflicts.push({
            severity: 'HARD',
            code: 'LAB_DOUBLE_BOOKED',
            message: `Laboratory ${entry.laboratoryCode ?? entry.laboratoryId} is double-booked on ${entry.dayOfWeek} Slot ${currentSlot}.`,
            dayOfWeek: entry.dayOfWeek,
            slotNumber: currentSlot,
            entryIndex: index,
          });
        } else {
          labBusy.set(lKey, index);
        }

        const lab = labMap.get(entry.laboratoryId);
        if (lab) {
          if (lab.capacity < context.studentCount) {
            hardConflicts.push({
              severity: 'HARD',
              code: 'LAB_CAPACITY_EXCEEDED',
              message: `Laboratory ${lab.code} capacity (${lab.capacity}) is smaller than section size (${context.studentCount}).`,
              dayOfWeek: entry.dayOfWeek,
              slotNumber: currentSlot,
              entryIndex: index,
            });
          }
          const extLabBusy = lab.externalBusySlots.find(
            (b) => b.dayOfWeek === entry.dayOfWeek && b.slotNumber === currentSlot,
          );
          if (extLabBusy) {
            hardConflicts.push({
              severity: 'HARD',
              code: 'CROSS_DEPT_LAB_CONFLICT',
              message: `Laboratory ${lab.code} is occupied by ${extLabBusy.source} on ${entry.dayOfWeek} Slot ${currentSlot}.`,
              dayOfWeek: entry.dayOfWeek,
              slotNumber: currentSlot,
              entryIndex: index,
            });
          }
        }
      }

      if (slotDef.isUndesirable) {
        undesirableSlotCount++;
      }
    }

    if (entry.entryType !== 'FIXED_EVENT') {
      totalInstructionalEntries++;
      if (entry.facultyId) {
        facultyWeeklyCount.set(
          entry.facultyId,
          (facultyWeeklyCount.get(entry.facultyId) ?? 0) + duration,
        );
        const fdKey = `${entry.facultyId}:${entry.dayOfWeek}`;
        facultyDailyCount.set(fdKey, (facultyDailyCount.get(fdKey) ?? 0) + duration);
      }
      if (entry.subjectId && entry.entryType === 'THEORY') {
        const sdKey = `${entry.subjectId}:${entry.dayOfWeek}`;
        subjectDailyCount.set(sdKey, (subjectDailyCount.get(sdKey) ?? 0) + 1);
      }
      const assignedRoom = entry.classroomId
        ? classroomMap.get(entry.classroomId)
        : entry.laboratoryId
          ? labMap.get(entry.laboratoryId)
          : undefined;
      if (assignedRoom) {
        roomCheckedCount++;
        if (assignedRoom.capacity >= context.studentCount && assignedRoom.capacity <= context.studentCount + 25) {
          roomFitGoodCount++;
        }
      }
    }
  });

  // Validate mandatory weekly hours per subject
  const scheduledLectureHours = new Map<number, number>();
  const scheduledPracticalHours = new Map<number, number>();
  for (const entry of entries) {
    if (!entry.subjectId) continue;
    const dur = entry.durationSlots || 1;
    if (entry.entryType === 'PRACTICAL') {
      scheduledPracticalHours.set(
        entry.subjectId,
        (scheduledPracticalHours.get(entry.subjectId) ?? 0) + dur,
      );
    } else if (entry.entryType === 'THEORY' || entry.entryType === 'TUTORIAL') {
      scheduledLectureHours.set(
        entry.subjectId,
        (scheduledLectureHours.get(entry.subjectId) ?? 0) + dur,
      );
    }
  }

  for (const subject of context.subjects) {
    const lecActual = scheduledLectureHours.get(subject.id) ?? 0;
    if (lecActual < subject.lectureHoursPerWeek) {
      hardConflicts.push({
        severity: 'HARD',
        code: 'MISSING_SUBJECT_HOURS',
        message: `${subject.code} (${subject.name}) requires ${subject.lectureHoursPerWeek} theory hrs/wk, only ${lecActual} scheduled.`,
      });
    }
    const pracActual = scheduledPracticalHours.get(subject.id) ?? 0;
    if (pracActual < subject.practicalHoursPerWeek) {
      hardConflicts.push({
        severity: 'HARD',
        code: 'MISSING_PRACTICAL_HOURS',
        message: `${subject.code} (${subject.name}) requires ${subject.practicalHoursPerWeek} practical hrs/wk, only ${pracActual} scheduled.`,
      });
    }
  }

  // Soft constraint evaluations
  let facultyOverloads = 0;
  for (const [fId, dailyCount] of facultyDailyCount.entries()) {
    const numId = Number(fId.split(':')[0]);
    const fInfo = facultyMap.get(numId);
    if (fInfo && dailyCount > fInfo.maxDailyHours) {
      facultyOverloads++;
      softWarnings.push({
        severity: 'SOFT',
        code: 'FACULTY_DAILY_LOAD',
        message: `${fInfo.facultyName} exceeds recommended ${fInfo.maxDailyHours} hrs on ${fId.split(':')[1]} (${dailyCount} hrs).`,
      });
    }
  }

  let repeatSubjectDays = 0;
  for (const [sdKey, count] of subjectDailyCount.entries()) {
    if (count > 1) {
      repeatSubjectDays++;
      softWarnings.push({
        severity: 'SOFT',
        code: 'SAME_SUBJECT_TWICE_DAY',
        message: `Theory subject #${sdKey.split(':')[0]} is scheduled ${count} times on ${sdKey.split(':')[1]}.`,
      });
    }
  }

  let totalGaps = 0;
  const dailyCounts: number[] = [];
  for (const day of context.workingDays) {
    const slots = (sectionDailySlots.get(day) ?? []).sort((a, b) => a - b);
    dailyCounts.push(slots.length);
    for (let i = 1; i < slots.length; i++) {
      const gap = slots[i] - slots[i - 1] - 1;
      for (let g = 1; g <= gap; g++) {
        const betweenSlot = slotMap.get(slots[i - 1] + g);
        if (betweenSlot && !betweenSlot.isBreak) {
          totalGaps++;
        }
      }
    }
  }

  const maxDaily = Math.max(...dailyCounts, 0);
  const minDaily = Math.min(...dailyCounts, 0);
  const dailySpreadDiff = maxDaily - minDaily;

  const breakdown: SoftScoreBreakdown = {
    facultyBalance: Math.max(40, 100 - facultyOverloads * 12),
    studentLoadBalance: Math.max(50, 100 - Math.max(0, dailySpreadDiff - 1) * 10),
    gapMinimization: Math.max(40, 100 - totalGaps * 14),
    weeklySpread: Math.max(45, 100 - repeatSubjectDays * 12),
    timePreference: Math.max(50, 100 - undesirableSlotCount * 6),
    roomFit: roomCheckedCount > 0 ? Math.round(70 + (roomFitGoodCount / roomCheckedCount) * 30) : 90,
  };

  const avgSoft = Math.round(
    (breakdown.facultyBalance +
      breakdown.studentLoadBalance +
      breakdown.gapMinimization +
      breakdown.weeklySpread +
      breakdown.timePreference +
      breakdown.roomFit) /
      6,
  );

  const qualityScore =
    hardConflicts.length === 0 ? avgSoft : Math.max(10, avgSoft - hardConflicts.length * 12);

  return {
    valid: hardConflicts.length === 0,
    hardConflicts,
    softWarnings,
    qualityScore,
    breakdown,
  };
}

function buildSchedulingTasks(context: SchedulerContext): {
  tasks: SchedulingTask[];
  unassignedSubjects: Array<{ subjectCode: string; subjectName: string; hoursMissing: number; reason: string }>;
} {
  const tasks: SchedulingTask[] = [];
  const unassignedSubjects: Array<{
    subjectCode: string;
    subjectName: string;
    hoursMissing: number;
    reason: string;
  }> = [];

  for (const subject of context.subjects) {
    const faculty = context.facultyAssignments.find((fa) => fa.subjectId === subject.id);
    if (!faculty) {
      const totalMissing = subject.lectureHoursPerWeek + subject.practicalHoursPerWeek;
      if (totalMissing > 0) {
        unassignedSubjects.push({
          subjectCode: subject.code,
          subjectName: subject.name,
          hoursMissing: totalMissing,
          reason: `No faculty assigned to ${subject.code}.`,
        });
      }
      continue;
    }

    if (subject.practicalHoursPerWeek > 0) {
      const blockDur = Math.max(1, subject.practicalBlockDuration || 2);
      const blocks = Math.ceil(subject.practicalHoursPerWeek / blockDur);
      for (let b = 0; b < blocks; b++) {
        const dur =
          b === blocks - 1 && subject.practicalHoursPerWeek % blockDur !== 0
            ? subject.practicalHoursPerWeek % blockDur
            : blockDur;
        tasks.push({
          id: `${subject.code}-LAB-${b + 1}`,
          subjectId: subject.id,
          subjectCode: subject.code,
          subjectName: subject.name,
          entryType: 'PRACTICAL',
          durationSlots: dur,
          requiredLabType: subject.requiredLabType ?? null,
          faculty,
        });
      }
    }

    for (let h = 0; h < subject.lectureHoursPerWeek; h++) {
      tasks.push({
        id: `${subject.code}-LEC-${h + 1}`,
        subjectId: subject.id,
        subjectCode: subject.code,
        subjectName: subject.name,
        entryType: subject.subjectType === 'TUTORIAL' ? 'TUTORIAL' : 'THEORY',
        durationSlots: 1,
        requiredLabType: null,
        faculty,
      });
    }
  }

  return { tasks, unassignedSubjects };
}

type StrategyBias = 'BALANCED' | 'MORNING_COMPACT' | 'SPREAD_WEEK';

function solveWithStrategy(
  context: SchedulerContext,
  strategy: StrategyBias,
): {
  entries: ScheduleEntryCandidate[];
  unscheduled: Array<{ subjectCode: string; subjectName: string; hoursMissing: number; reason: string }>;
} {
  const { tasks, unassignedSubjects } = buildSchedulingTasks(context);
  const slotMap = new Map(context.timeSlots.map((s) => [s.slotNumber, s]));
  const fixedSet = new Set(context.fixedEvents.map((f) => slotKey(f.dayOfWeek, f.slotNumber)));

  const sortedTasks = [...tasks].sort((a, b) => {
    if (b.durationSlots !== a.durationSlots) return b.durationSlots - a.durationSlots;
    const aAvailLoss = a.faculty.unavailableSlots.length + a.faculty.externalBusySlots.length;
    const bAvailLoss = b.faculty.unavailableSlots.length + b.faculty.externalBusySlots.length;
    return bAvailLoss - aAvailLoss;
  });

  const entries: ScheduleEntryCandidate[] = context.fixedEvents.map((ev) => ({
    dayOfWeek: ev.dayOfWeek,
    slotNumber: ev.slotNumber,
    durationSlots: 1,
    subjectId: null,
    subjectCode: 'EVENT',
    subjectName: ev.title,
    facultyId: null,
    classroomId: null,
    laboratoryId: null,
    entryType: 'FIXED_EVENT',
    isLocked: true,
    notes: ev.title,
  }));

  const sectionUsed = new Set<string>(
    context.fixedEvents.map((ev) => slotKey(ev.dayOfWeek, ev.slotNumber)),
  );
  const facultyUsed = new Set<string>();
  const roomUsed = new Set<string>();
  const labUsed = new Set<string>();
  const dayLoad = new Map<DayOfWeek, number>(context.workingDays.map((d) => [d, 0]));
  const facultyDayLoad = new Map<string, number>();
  const subjectDayCount = new Map<string, number>();
  const unscheduled = [...unassignedSubjects];

  const teachingSlots = context.timeSlots.filter((s) => !s.isBreak).sort((a, b) => a.slotNumber - b.slotNumber);

  function canPlaceTask(
    task: SchedulingTask,
    day: DayOfWeek,
    startSlot: number,
    room: SchedulerRoomInput,
  ): boolean {
    if (room.capacity < context.studentCount) return false;
    if (task.entryType === 'PRACTICAL' && task.requiredLabType && room.labType) {
      if (room.labType !== task.requiredLabType) return false;
    }

    for (let offset = 0; offset < task.durationSlots; offset++) {
      const slot = startSlot + offset;
      const sDef = slotMap.get(slot);
      if (!sDef || sDef.isBreak) return false;
      const k = slotKey(day, slot);
      if (fixedSet.has(k) || sectionUsed.has(k)) return false;

      if (facultyUsed.has(`${task.faculty.facultyId}:${k}`)) return false;
      if (task.faculty.unavailableSlots.some((u) => u.dayOfWeek === day && u.slotNumber === slot)) {
        return false;
      }
      if (task.faculty.externalBusySlots.some((b) => b.dayOfWeek === day && b.slotNumber === slot)) {
        return false;
      }

      const rSet = room.isLab ? labUsed : roomUsed;
      if (rSet.has(`${room.id}:${k}`)) return false;
      if (room.externalBusySlots.some((b) => b.dayOfWeek === day && b.slotNumber === slot)) {
        return false;
      }
    }
    return true;
  }

  for (const task of sortedTasks) {
    const candidateRooms = (
      task.entryType === 'PRACTICAL' ? context.laboratories : context.classrooms
    ).filter((r) => r.capacity >= context.studentCount);

    const candidates: Array<{
      day: DayOfWeek;
      slotNumber: number;
      room: SchedulerRoomInput;
      penalty: number;
    }> = [];

    for (const day of context.workingDays) {
      for (const slot of teachingSlots) {
        for (const room of candidateRooms) {
          if (!canPlaceTask(task, day, slot.slotNumber, room)) continue;

          let penalty = 0;
          const dLoad = dayLoad.get(day) ?? 0;
          const fDayKey = `${task.faculty.facultyId}:${day}`;
          const fDayCount = facultyDayLoad.get(fDayKey) ?? 0;
          const sDayKey = `${task.subjectId}:${day}`;
          const sDayCount = subjectDayCount.get(sDayKey) ?? 0;

          if (sDayCount > 0 && task.entryType !== 'PRACTICAL') {
            penalty += strategy === 'SPREAD_WEEK' ? 80 : 45;
          }
          if (fDayCount + task.durationSlots > task.faculty.maxDailyHours) {
            penalty += 50;
          }
          if (slot.isUndesirable) {
            penalty += strategy === 'MORNING_COMPACT' ? 35 : 18;
          }
          if (strategy === 'MORNING_COMPACT') {
            penalty += slot.slotNumber * 4;
          } else if (strategy === 'BALANCED') {
            penalty += dLoad * 6 + slot.slotNumber * 1.5;
          } else {
            penalty += dLoad * 8;
          }
          penalty += Math.max(0, room.capacity - context.studentCount) * 0.25;

          candidates.push({ day, slotNumber: slot.slotNumber, room, penalty });
        }
      }
    }

    candidates.sort((a, b) => a.penalty - b.penalty);
    const chosen = candidates[0];

    if (!chosen) {
      unscheduled.push({
        subjectCode: task.subjectCode,
        subjectName: task.subjectName,
        hoursMissing: task.durationSlots,
        reason: `No conflict-free ${task.entryType === 'PRACTICAL' ? 'laboratory' : 'classroom'} & faculty slot available for ${task.faculty.facultyName}.`,
      });
      continue;
    }

    for (let offset = 0; offset < task.durationSlots; offset++) {
      const slot = chosen.slotNumber + offset;
      const k = slotKey(chosen.day, slot);
      sectionUsed.add(k);
      facultyUsed.add(`${task.faculty.facultyId}:${k}`);
      if (chosen.room.isLab) {
        labUsed.add(`${chosen.room.id}:${k}`);
      } else {
        roomUsed.add(`${chosen.room.id}:${k}`);
      }
    }

    dayLoad.set(chosen.day, (dayLoad.get(chosen.day) ?? 0) + task.durationSlots);
    const fDayKey = `${task.faculty.facultyId}:${chosen.day}`;
    facultyDayLoad.set(fDayKey, (facultyDayLoad.get(fDayKey) ?? 0) + task.durationSlots);
    const sDayKey = `${task.subjectId}:${chosen.day}`;
    subjectDayCount.set(sDayKey, (subjectDayCount.get(sDayKey) ?? 0) + 1);

    entries.push({
      dayOfWeek: chosen.day,
      slotNumber: chosen.slotNumber,
      durationSlots: task.durationSlots,
      subjectId: task.subjectId,
      subjectCode: task.subjectCode,
      subjectName: task.subjectName,
      facultyId: task.faculty.facultyId,
      facultyName: task.faculty.facultyName,
      classroomId: chosen.room.isLab ? null : chosen.room.id,
      classroomCode: chosen.room.isLab ? undefined : chosen.room.code,
      laboratoryId: chosen.room.isLab ? chosen.room.id : null,
      laboratoryCode: chosen.room.isLab ? chosen.room.code : undefined,
      entryType: task.entryType,
      isLocked: false,
      notes: '',
    });
  }

  return { entries, unscheduled };
}

export function generateTimetableAlternatives(context: SchedulerContext): GeneratedAlternative[] {
  const strategies: Array<{ key: StrategyBias; name: string; desc: string }> = [
    {
      key: 'BALANCED',
      name: 'Balanced Academic Distribution',
      desc: 'Evenly distributes daily student hours, balances faculty workload, and fits optimal room capacity.',
    },
    {
      key: 'MORNING_COMPACT',
      name: 'Morning-Weighted Compact Schedule',
      desc: 'Prioritizes core morning time slots and minimizes late-afternoon sessions and student gaps.',
    },
    {
      key: 'SPREAD_WEEK',
      name: 'Weekly Subject-Spread Optimization',
      desc: 'Maximizes day-to-day subject diversity so theory topics never cluster on the same day.',
    },
  ];

  const results = strategies.map((strat) => {
    const solved = solveWithStrategy(context, strat.key);
    const validation = validateTimetable(solved.entries, context);
    return {
      strategyName: strat.name,
      strategyDescription: strat.desc,
      entries: solved.entries,
      validation,
      unscheduled: solved.unscheduled,
    };
  });

  return results.sort((a, b) => b.validation.qualityScore - a.validation.qualityScore);
}
