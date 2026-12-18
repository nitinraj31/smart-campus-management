import type { DayOfWeek } from './types.ts';

export type AdjustmentType = 'SUBSTITUTION' | 'RESCHEDULE' | 'ROOM_SWAP' | 'CANCELLATION';
export type AdjustmentStatus = 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED' | 'CANCELLED';

export interface SubstitutionTargetEntry {
  timetableVersionId: number;
  sectionId: number;
  sectionName: string;
  departmentId: number;
  studentCount: number;
  dayOfWeek: DayOfWeek;
  slotNumber: number;
  durationSlots: number;
  subjectId: number | null;
  subjectCode?: string;
  subjectName?: string;
  entryType: 'THEORY' | 'PRACTICAL' | 'TUTORIAL' | 'FIXED_EVENT';
  originalFacultyId: number | null;
  classroomId: number | null;
  laboratoryId: number | null;
  requiredLabType?: string | null;
}

export interface SubstitutionFacultyInput {
  id: number;
  employeeCode: string;
  fullName: string;
  designation: string;
  departmentId: number;
  departmentCode: string;
  maxWeeklyHours: number;
  maxDailyHours: number;
  specialization: string;
}

export interface SubstitutionAvailabilityInput {
  facultyId: number;
  dayOfWeek: DayOfWeek;
  slotNumber: number;
  isAvailable: boolean;
}

export interface ActiveScheduleAllocation {
  timetableVersionId: number;
  sectionId: number;
  sectionName: string;
  dayOfWeek: DayOfWeek;
  slotNumber: number;
  durationSlots: number;
  facultyId: number | null;
  classroomId: number | null;
  laboratoryId: number | null;
}

export interface ApprovedAdjustmentOnDate {
  id: number;
  effectiveDate: string;
  adjustmentType: AdjustmentType;
  sectionId: number;
  originalDay: DayOfWeek;
  originalSlot: number;
  targetDay: DayOfWeek | null;
  targetSlot: number | null;
  durationSlots: number;
  originalFacultyId: number | null;
  replacementFacultyId: number | null;
  targetClassroomId: number | null;
  targetLaboratoryId: number | null;
}

export interface RankedSubstituteCandidate {
  facultyId: number;
  fullName: string;
  employeeCode: string;
  designation: string;
  departmentCode: string;
  score: number;
  isConflictFree: boolean;
  reasons: string[];
  conflictReason: string | null;
  currentDailyHours: number;
  currentWeeklyHours: number;
  maxWeeklyHours: number;
  maxDailyHours: number;
}

export interface SubstitutionRoomInput {
  id: number;
  code: string;
  name: string;
  capacity: number;
  isLab: boolean;
  labType?: string | null;
  departmentId: number | null;
  isShared: boolean;
}

export interface RescheduleSlotOption {
  dayOfWeek: DayOfWeek;
  slotNumber: number;
  slotLabel: string;
  roomId: number;
  roomCode: string;
  isLab: boolean;
  roomCapacity: number;
  score: number;
  reasons: string[];
}

function slotsOverlap(startA: number, durA: number, startB: number, durB: number): boolean {
  const endA = startA + Math.max(1, durA);
  const endB = startB + Math.max(1, durB);
  return startA < endB && startB < endA;
}

export function rankSubstituteCandidates(params: {
  targetEntry: SubstitutionTargetEntry;
  effectiveDate: string;
  facultyList: SubstitutionFacultyInput[];
  facultySubjectMappings: Array<{ facultyId: number; subjectId: number }>;
  facultyAvailability: SubstitutionAvailabilityInput[];
  allActiveEntries: ActiveScheduleAllocation[];
  approvedAdjustmentsOnDate: ApprovedAdjustmentOnDate[];
}): RankedSubstituteCandidate[] {
  const {
    targetEntry,
    effectiveDate,
    facultyList,
    facultySubjectMappings,
    facultyAvailability,
    allActiveEntries,
    approvedAdjustmentsOnDate,
  } = params;

  const subjectSpecialists = new Set(
    targetEntry.subjectId
      ? facultySubjectMappings
          .filter((m) => m.subjectId === targetEntry.subjectId)
          .map((m) => m.facultyId)
      : [],
  );

  const reqSlots: number[] = [];
  for (let d = 0; d < Math.max(1, targetEntry.durationSlots); d++) {
    reqSlots.push(targetEntry.slotNumber + d);
  }

  const sameDateApprovals = approvedAdjustmentsOnDate.filter(
    (adj) => adj.effectiveDate === effectiveDate,
  );

  const candidates: RankedSubstituteCandidate[] = [];

  for (const fac of facultyList) {
    if (fac.id === targetEntry.originalFacultyId) continue;

    let conflictReason: string | null = null;

    // 1. Check explicit unavailability matrix
    for (const slot of reqSlots) {
      const unavail = facultyAvailability.find(
        (a) =>
          a.facultyId === fac.id &&
          a.dayOfWeek === targetEntry.dayOfWeek &&
          a.slotNumber === slot &&
          !a.isAvailable,
      );
      if (unavail) {
        conflictReason = `Marked unavailable on ${targetEntry.dayOfWeek} Slot ${slot}`;
        break;
      }
    }

    // 2. Check active timetable clashes (factoring out sessions moved/substituted away on effectiveDate)
    if (!conflictReason) {
      for (const alloc of allActiveEntries) {
        if (alloc.facultyId !== fac.id) continue;
        if (alloc.dayOfWeek !== targetEntry.dayOfWeek) continue;
        if (!slotsOverlap(alloc.slotNumber, alloc.durationSlots, targetEntry.slotNumber, targetEntry.durationSlots)) {
          continue;
        }
        // Check if this allocation was relieved on effectiveDate via an approved adjustment
        const relieved = sameDateApprovals.some(
          (adj) =>
            adj.sectionId === alloc.sectionId &&
            adj.originalDay === alloc.dayOfWeek &&
            adj.originalSlot === alloc.slotNumber &&
            adj.originalFacultyId === fac.id &&
            (adj.adjustmentType === 'SUBSTITUTION' ||
              adj.adjustmentType === 'CANCELLATION' ||
              adj.adjustmentType === 'RESCHEDULE'),
        );
        if (!relieved) {
          conflictReason = `Teaching ${alloc.sectionName} at ${alloc.dayOfWeek} Slot ${alloc.slotNumber}`;
          break;
        }
      }
    }

    // 3. Check approved substitutions/reschedules assigning this faculty at the target time on effectiveDate
    if (!conflictReason) {
      for (const adj of sameDateApprovals) {
        const adjDay = adj.targetDay ?? adj.originalDay;
        const adjSlot = adj.targetSlot ?? adj.originalSlot;
        const assignedFac =
          adj.adjustmentType === 'SUBSTITUTION'
            ? adj.replacementFacultyId
            : adj.adjustmentType === 'RESCHEDULE'
              ? adj.replacementFacultyId ?? adj.originalFacultyId
              : null;
        if (
          assignedFac === fac.id &&
          adjDay === targetEntry.dayOfWeek &&
          slotsOverlap(adjSlot, adj.durationSlots, targetEntry.slotNumber, targetEntry.durationSlots)
        ) {
          conflictReason = `Already covering an approved adjustment on ${effectiveDate} (${adjDay} Slot ${adjSlot})`;
          break;
        }
      }
    }

    // Compute daily & weekly teaching hours
    const facEntries = allActiveEntries.filter((e) => e.facultyId === fac.id);
    const currentWeeklyHours = facEntries.reduce((s, e) => s + Math.max(1, e.durationSlots), 0);
    const dayEntries = facEntries.filter((e) => e.dayOfWeek === targetEntry.dayOfWeek);
    const currentDailyHours = dayEntries.reduce((s, e) => s + Math.max(1, e.durationSlots), 0);

    const occupiedDaySlots = new Set<number>();
    for (const de of dayEntries) {
      for (let d = 0; d < Math.max(1, de.durationSlots); d++) {
        occupiedDaySlots.add(de.slotNumber + d);
      }
    }

    const dur = Math.max(1, targetEntry.durationSlots);
    const fitsDailyCap = currentDailyHours + dur <= fac.maxDailyHours;
    const fitsWeeklyCap = currentWeeklyHours + dur <= fac.maxWeeklyHours;
    const isSameDept = fac.departmentId === targetEntry.departmentId;
    const teachesSubject = subjectSpecialists.has(fac.id);
    const hasAdjacentBusy =
      occupiedDaySlots.has(targetEntry.slotNumber - 1) ||
      occupiedDaySlots.has(targetEntry.slotNumber + dur);

    let score = 0;
    const reasons: string[] = [];

    if (teachesSubject) {
      score += 35;
      reasons.push('Subject specialist');
    }
    if (isSameDept) {
      score += 25;
      reasons.push(`${fac.departmentCode} department`);
    }
    if (fitsDailyCap) {
      score += 20;
      reasons.push(`Daily cap headroom (${currentDailyHours}/${fac.maxDailyHours} hrs)`);
    } else {
      reasons.push(`Daily load heavy (${currentDailyHours}/${fac.maxDailyHours} hrs)`);
    }
    if (fitsWeeklyCap) {
      score += 15;
      reasons.push(`Weekly load ${currentWeeklyHours}/${fac.maxWeeklyHours} hrs`);
    }
    if (!hasAdjacentBusy) {
      score += 5;
      reasons.push('Balanced slot spacing');
    }

    const isConflictFree = conflictReason === null;
    if (!isConflictFree) {
      score = Math.max(0, Math.min(35, score - 50));
    }

    candidates.push({
      facultyId: fac.id,
      fullName: fac.fullName,
      employeeCode: fac.employeeCode,
      designation: fac.designation,
      departmentCode: fac.departmentCode,
      score,
      isConflictFree,
      reasons,
      conflictReason,
      currentDailyHours,
      currentWeeklyHours,
      maxWeeklyHours: fac.maxWeeklyHours,
      maxDailyHours: fac.maxDailyHours,
    });
  }

  candidates.sort((a, b) => {
    if (a.isConflictFree !== b.isConflictFree) {
      return a.isConflictFree ? -1 : 1;
    }
    if (b.score !== a.score) return b.score - a.score;
    return a.currentWeeklyHours - b.currentWeeklyHours;
  });

  return candidates;
}

export function findRescheduleSlots(params: {
  targetEntry: SubstitutionTargetEntry;
  effectiveDate: string;
  workingDays: DayOfWeek[];
  timeSlots: Array<{
    slotNumber: number;
    label: string;
    isBreak: boolean;
    isUndesirable: boolean;
  }>;
  classrooms: SubstitutionRoomInput[];
  laboratories: SubstitutionRoomInput[];
  facultyAvailability: SubstitutionAvailabilityInput[];
  allActiveEntries: ActiveScheduleAllocation[];
  approvedAdjustmentsOnDate: ApprovedAdjustmentOnDate[];
  facultyIdForReschedule?: number | null;
}): RescheduleSlotOption[] {
  const {
    targetEntry,
    effectiveDate,
    workingDays,
    timeSlots,
    classrooms,
    laboratories,
    facultyAvailability,
    allActiveEntries,
    approvedAdjustmentsOnDate,
    facultyIdForReschedule,
  } = params;

  const dur = Math.max(1, targetEntry.durationSlots);
  const facId =
    facultyIdForReschedule !== undefined ? facultyIdForReschedule : targetEntry.originalFacultyId;
  const isLab = targetEntry.entryType === 'PRACTICAL';
  const roomPool = (isLab ? laboratories : classrooms).filter(
    (r) =>
      r.capacity >= targetEntry.studentCount &&
      (r.departmentId === targetEntry.departmentId || r.isShared),
  );
  const slotMap = new Map(timeSlots.map((s) => [s.slotNumber, s]));
  const sameDateApprovals = approvedAdjustmentsOnDate.filter(
    (a) => a.effectiveDate === effectiveDate,
  );

  const options: RescheduleSlotOption[] = [];

  for (const day of workingDays) {
    for (const slot of timeSlots) {
      if (slot.isBreak) continue;
      if (day === targetEntry.dayOfWeek && slot.slotNumber === targetEntry.slotNumber) {
        continue;
      }

      // Verify contiguous teaching slots without break
      let contiguousOk = true;
      for (let d = 0; d < dur; d++) {
        const def = slotMap.get(slot.slotNumber + d);
        if (!def || def.isBreak) {
          contiguousOk = false;
          break;
        }
      }
      if (!contiguousOk) continue;

      // Section must be free
      const sectionBusy = allActiveEntries.some(
        (e) =>
          e.sectionId === targetEntry.sectionId &&
          e.dayOfWeek === day &&
          slotsOverlap(e.slotNumber, e.durationSlots, slot.slotNumber, dur),
      );
      if (sectionBusy) continue;

      const sectionAdjBusy = sameDateApprovals.some(
        (adj) =>
          adj.sectionId === targetEntry.sectionId &&
          adj.adjustmentType !== 'CANCELLATION' &&
          (adj.targetDay ?? adj.originalDay) === day &&
          slotsOverlap(adj.targetSlot ?? adj.originalSlot, adj.durationSlots, slot.slotNumber, dur),
      );
      if (sectionAdjBusy) continue;

      // Faculty must be free and available
      if (facId) {
        let facConflict = false;
        for (let d = 0; d < dur; d++) {
          const sNum = slot.slotNumber + d;
          if (
            facultyAvailability.some(
              (a) =>
                a.facultyId === facId &&
                a.dayOfWeek === day &&
                a.slotNumber === sNum &&
                !a.isAvailable,
            )
          ) {
            facConflict = true;
            break;
          }
        }
        if (facConflict) continue;

        const facBusy = allActiveEntries.some(
          (e) =>
            e.facultyId === facId &&
            e.dayOfWeek === day &&
            slotsOverlap(e.slotNumber, e.durationSlots, slot.slotNumber, dur),
        );
        if (facBusy) continue;

        const facAdjBusy = sameDateApprovals.some((adj) => {
          const adjDay = adj.targetDay ?? adj.originalDay;
          const adjSlot = adj.targetSlot ?? adj.originalSlot;
          const assigned = adj.replacementFacultyId ?? adj.originalFacultyId;
          return (
            assigned === facId &&
            adj.adjustmentType !== 'CANCELLATION' &&
            adjDay === day &&
            slotsOverlap(adjSlot, adj.durationSlots, slot.slotNumber, dur)
          );
        });
        if (facAdjBusy) continue;
      }

      // Find best free room
      const freeRooms = roomPool
        .filter((r) => {
          const busyInEntries = allActiveEntries.some(
            (e) =>
              e.dayOfWeek === day &&
              slotsOverlap(e.slotNumber, e.durationSlots, slot.slotNumber, dur) &&
              (r.isLab ? e.laboratoryId === r.id : e.classroomId === r.id),
          );
          if (busyInEntries) return false;

          const busyInAdj = sameDateApprovals.some(
            (adj) =>
              adj.adjustmentType !== 'CANCELLATION' &&
              (adj.targetDay ?? adj.originalDay) === day &&
              slotsOverlap(adj.targetSlot ?? adj.originalSlot, adj.durationSlots, slot.slotNumber, dur) &&
              (r.isLab ? adj.targetLaboratoryId === r.id : adj.targetClassroomId === r.id),
          );
          return !busyInAdj;
        })
        .sort(
          (a, b) =>
            Math.abs(a.capacity - targetEntry.studentCount) -
            Math.abs(b.capacity - targetEntry.studentCount),
        );

      const bestRoom = freeRooms[0];
      if (!bestRoom) continue;

      let score = 88;
      const reasons = ['Section & faculty free', `Room ${bestRoom.code} fits ${targetEntry.studentCount} students`];
      if (slot.isUndesirable) {
        score -= 18;
        reasons.push('Late/undesirable slot');
      } else {
        score += 8;
        reasons.push('Preferred instructional window');
      }
      if (
        (isLab && bestRoom.id === targetEntry.laboratoryId) ||
        (!isLab && bestRoom.id === targetEntry.classroomId)
      ) {
        score += 4;
        reasons.push('Preserves assigned room');
      }

      options.push({
        dayOfWeek: day,
        slotNumber: slot.slotNumber,
        slotLabel: slot.label,
        roomId: bestRoom.id,
        roomCode: bestRoom.code,
        isLab: bestRoom.isLab,
        roomCapacity: bestRoom.capacity,
        score: Math.min(100, score),
        reasons,
      });
    }
  }

  return options.sort((a, b) => b.score - a.score).slice(0, 12);
}
