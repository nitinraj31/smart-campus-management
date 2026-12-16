import { validateTimetable } from './schedulerEngine.ts';
import type {
  DayOfWeek,
  ScheduleEntryCandidate,
  SchedulerContext,
  SchedulerFacultyInput,
  SchedulerRoomInput,
  ValidationResult,
} from './types.ts';

export type SolverIssueCategory =
  | 'FACULTY_BOTTLENECK'
  | 'ROOM_CAPACITY_CLASH'
  | 'SCHEDULE_CONFLICT';

export interface SolverIssue {
  id: string;
  category: SolverIssueCategory;
  severity: 'HARD' | 'SOFT';
  code: string;
  message: string;
  dayOfWeek?: DayOfWeek;
  slotNumber?: number;
  entryIndex?: number;
  resolved: boolean;
}

export interface SolverRepairAction {
  id: string;
  actionType: 'ROOM_REASSIGN' | 'SLOT_RELOCATION' | 'SWAP_OPTIMIZATION' | 'MISSING_HOURS_ADDED' | 'LOAD_REBALANCE';
  subjectCode: string;
  summary: string;
  fromLabel: string;
  toLabel: string;
  resolvesCategory: SolverIssueCategory;
}

export interface HeuristicSolverResult {
  beforeValidation: ValidationResult;
  afterValidation: ValidationResult;
  issues: SolverIssue[];
  repairActions: SolverRepairAction[];
  resolvedEntries: ScheduleEntryCandidate[];
  stats: {
    beforeHardConflicts: number;
    afterHardConflicts: number;
    beforeScore: number;
    afterScore: number;
    facultyBottlenecksDetected: number;
    facultyBottlenecksResolved: number;
    roomClashesDetected: number;
    roomClashesResolved: number;
  };
}

function slotKey(day: DayOfWeek, slot: number): string {
  return `${day}:${slot}`;
}

function classifyCode(code: string): SolverIssueCategory {
  if (
    code.includes('FACULTY')
  ) {
    return 'FACULTY_BOTTLENECK';
  }
  if (
    code.includes('ROOM') ||
    code.includes('LAB')
  ) {
    return 'ROOM_CAPACITY_CLASH';
  }
  return 'SCHEDULE_CONFLICT';
}

export function detectBottlenecksAndClashes(
  entries: ScheduleEntryCandidate[],
  context: SchedulerContext,
): { validation: ValidationResult; issues: Omit<SolverIssue, 'resolved'>[] } {
  const validation = validateTimetable(entries, context);
  const issues: Omit<SolverIssue, 'resolved'>[] = [];

  validation.hardConflicts.forEach((c, idx) => {
    issues.push({
      id: `HARD:${c.code}:${c.dayOfWeek ?? 'ANY'}:${c.slotNumber ?? 0}:${idx}`,
      category: classifyCode(c.code),
      severity: 'HARD',
      code: c.code,
      message: c.message,
      dayOfWeek: c.dayOfWeek,
      slotNumber: c.slotNumber,
      entryIndex: c.entryIndex,
    });
  });

  validation.softWarnings.forEach((w, idx) => {
    issues.push({
      id: `SOFT:${w.code}:${idx}`,
      category: classifyCode(w.code),
      severity: 'SOFT',
      code: w.code,
      message: w.message,
      dayOfWeek: w.dayOfWeek,
      slotNumber: w.slotNumber,
      entryIndex: w.entryIndex,
    });
  });

  // Detect faculty consecutive >= 3 back-to-back teaching hours bottleneck
  const facultyMap = new Map<number, SchedulerFacultyInput>();
  for (const fa of context.facultyAssignments) {
    if (!facultyMap.has(fa.facultyId)) facultyMap.set(fa.facultyId, fa);
  }

  for (const [facId, fInfo] of facultyMap.entries()) {
    for (const day of context.workingDays) {
      const slotIndices = new Map<number, number>();
      const occupied = new Set<number>();

      entries.forEach((e, idx) => {
        if (e.facultyId === facId && e.dayOfWeek === day) {
          for (let d = 0; d < (e.durationSlots || 1); d++) {
            occupied.add(e.slotNumber + d);
            slotIndices.set(e.slotNumber + d, idx);
          }
        }
      });
      for (const ext of fInfo.externalBusySlots) {
        if (ext.dayOfWeek === day) occupied.add(ext.slotNumber);
      }

      const sorted = Array.from(occupied).sort((a, b) => a - b);
      let streak = 1;
      for (let i = 1; i < sorted.length; i++) {
        if (sorted[i] === sorted[i - 1] + 1) {
          streak++;
          if (streak === 3) {
            const targetSlot = sorted[i];
            issues.push({
              id: `SOFT:FACULTY_CONSECUTIVE_BOTTLENECK:${facId}:${day}:${targetSlot}`,
              category: 'FACULTY_BOTTLENECK',
              severity: 'SOFT',
              code: 'FACULTY_CONSECUTIVE_BOTTLENECK',
              message: `${fInfo.facultyName} has 3+ consecutive teaching hours on ${day} ending at Slot ${targetSlot}.`,
              dayOfWeek: day,
              slotNumber: targetSlot,
              entryIndex: slotIndices.get(targetSlot),
            });
          }
        } else {
          streak = 1;
        }
      }
    }
  }

  return { validation, issues };
}

function getEligibleRooms(
  entry: ScheduleEntryCandidate,
  context: SchedulerContext,
): SchedulerRoomInput[] {
  const isLab = entry.entryType === 'PRACTICAL';
  const subj = context.subjects.find((s) => s.id === entry.subjectId);
  const reqLabType = subj?.requiredLabType ?? null;
  const pool = isLab ? context.laboratories : context.classrooms;

  const sized = pool.filter((r) => r.capacity >= context.studentCount);
  if (isLab && reqLabType) {
    const typed = sized.filter((r) => !r.labType || r.labType === reqLabType);
    if (typed.length > 0) return typed;
  }
  return sized;
}

function isRoomFreeAt(
  room: SchedulerRoomInput,
  day: DayOfWeek,
  startSlot: number,
  duration: number,
  entries: ScheduleEntryCandidate[],
  ignoreIndex: number,
  slotMap: Map<number, { isBreak: boolean }>,
): boolean {
  for (let offset = 0; offset < duration; offset++) {
    const slot = startSlot + offset;
    const def = slotMap.get(slot);
    if (!def || def.isBreak) return false;
    if (room.externalBusySlots.some((b) => b.dayOfWeek === day && b.slotNumber === slot)) {
      return false;
    }
    for (let i = 0; i < entries.length; i++) {
      if (i === ignoreIndex) continue;
      const other = entries[i];
      if (other.dayOfWeek !== day) continue;
      const otherDur = other.durationSlots || 1;
      if (slot >= other.slotNumber && slot < other.slotNumber + otherDur) {
        if (room.isLab && other.laboratoryId === room.id) return false;
        if (!room.isLab && other.classroomId === room.id) return false;
      }
    }
  }
  return true;
}

function isSlotCandidateValid(
  entry: ScheduleEntryCandidate,
  day: DayOfWeek,
  startSlot: number,
  room: SchedulerRoomInput,
  entries: ScheduleEntryCandidate[],
  ignoreIndices: Set<number>,
  context: SchedulerContext,
  slotMap: Map<number, { isBreak: boolean }>,
  fixedSet: Set<string>,
  facultyMap: Map<number, SchedulerFacultyInput>,
): boolean {
  const duration = entry.durationSlots || 1;
  const facInfo = entry.facultyId ? facultyMap.get(entry.facultyId) : undefined;

  for (let offset = 0; offset < duration; offset++) {
    const slot = startSlot + offset;
    const def = slotMap.get(slot);
    if (!def || def.isBreak) return false;
    const key = slotKey(day, slot);
    if (fixedSet.has(key)) return false;

    if (facInfo) {
      if (facInfo.unavailableSlots.some((u) => u.dayOfWeek === day && u.slotNumber === slot)) {
        return false;
      }
      if (facInfo.externalBusySlots.some((b) => b.dayOfWeek === day && b.slotNumber === slot)) {
        return false;
      }
    }

    if (room.externalBusySlots.some((b) => b.dayOfWeek === day && b.slotNumber === slot)) {
      return false;
    }

    for (let i = 0; i < entries.length; i++) {
      if (ignoreIndices.has(i)) continue;
      const other = entries[i];
      if (other.dayOfWeek !== day) continue;
      const otherDur = other.durationSlots || 1;
      if (slot >= other.slotNumber && slot < other.slotNumber + otherDur) {
        return false; // section already occupied
      }
    }
  }

  return true;
}

function scorePlacement(
  entry: ScheduleEntryCandidate,
  day: DayOfWeek,
  startSlot: number,
  room: SchedulerRoomInput,
  entries: ScheduleEntryCandidate[],
  ignoreIndex: number,
  context: SchedulerContext,
  slotMap: Map<number, { isUndesirable: boolean }>,
  facultyMap: Map<number, SchedulerFacultyInput>,
): number {
  let penalty = 0;
  let daySectionCount = 0;
  let facultyDayHours = 0;
  let sameSubjectOnDay = 0;

  for (let i = 0; i < entries.length; i++) {
    if (i === ignoreIndex) continue;
    const e = entries[i];
    if (e.dayOfWeek !== day) continue;
    daySectionCount += e.durationSlots || 1;
    if (entry.facultyId && e.facultyId === entry.facultyId) {
      facultyDayHours += e.durationSlots || 1;
    }
    if (entry.subjectId && e.subjectId === entry.subjectId && entry.entryType === 'THEORY') {
      sameSubjectOnDay++;
    }
  }

  const facInfo = entry.facultyId ? facultyMap.get(entry.facultyId) : undefined;
  const dur = entry.durationSlots || 1;
  if (facInfo && facultyDayHours + dur > facInfo.maxDailyHours) {
    penalty += 60;
  }
  if (sameSubjectOnDay > 0 && entry.entryType === 'THEORY') {
    penalty += 55;
  }

  for (let offset = 0; offset < dur; offset++) {
    const s = slotMap.get(startSlot + offset);
    if (s?.isUndesirable) penalty += 22;
  }

  penalty += daySectionCount * 6;
  penalty += startSlot * 1.5;
  penalty += Math.max(0, room.capacity - context.studentCount) * 0.25;

  return penalty;
}

export function solveAndRepairTimetable(
  inputEntries: ScheduleEntryCandidate[],
  context: SchedulerContext,
): HeuristicSolverResult {
  const { validation: beforeValidation, issues: rawBeforeIssues } =
    detectBottlenecksAndClashes(inputEntries, context);

  const working: ScheduleEntryCandidate[] = inputEntries.map((e) => ({ ...e }));
  const repairActions: SolverRepairAction[] = [];

  const slotMap = new Map(context.timeSlots.map((s) => [s.slotNumber, s]));
  const teachingSlots = context.timeSlots
    .filter((s) => !s.isBreak)
    .slice()
    .sort((a, b) => a.slotNumber - b.slotNumber);
  const fixedSet = new Set(context.fixedEvents.map((f) => slotKey(f.dayOfWeek, f.slotNumber)));
  const facultyMap = new Map<number, SchedulerFacultyInput>();
  for (const fa of context.facultyAssignments) {
    if (!facultyMap.has(fa.facultyId)) facultyMap.set(fa.facultyId, fa);
  }
  const classroomMap = new Map(context.classrooms.map((c) => [c.id, c]));
  const labMap = new Map(context.laboratories.map((l) => [l.id, l]));

  // PASS 1: Fix Room/Lab Capacity & External/Internal Room Overlaps In-Place
  for (let idx = 0; idx < working.length; idx++) {
    const entry = working[idx];
    if (entry.entryType === 'FIXED_EVENT') continue;

    const currentRoom = entry.laboratoryId
      ? labMap.get(entry.laboratoryId)
      : entry.classroomId
        ? classroomMap.get(entry.classroomId)
        : undefined;

    const dur = entry.durationSlots || 1;
    const currentValid =
      currentRoom !== undefined &&
      currentRoom.capacity >= context.studentCount &&
      isRoomFreeAt(currentRoom, entry.dayOfWeek, entry.slotNumber, dur, working, idx, slotMap);

    if (!currentValid) {
      const candidates = getEligibleRooms(entry, context)
        .filter((r) => isRoomFreeAt(r, entry.dayOfWeek, entry.slotNumber, dur, working, idx, slotMap))
        .sort(
          (a, b) =>
            Math.abs(a.capacity - context.studentCount) -
            Math.abs(b.capacity - context.studentCount),
        );

      const bestRoom = candidates[0];
      if (bestRoom) {
        const oldRoomLabel = currentRoom?.code ?? entry.classroomCode ?? entry.laboratoryCode ?? 'Unassigned';
        working[idx] = {
          ...entry,
          classroomId: bestRoom.isLab ? null : bestRoom.id,
          classroomCode: bestRoom.isLab ? undefined : bestRoom.code,
          laboratoryId: bestRoom.isLab ? bestRoom.id : null,
          laboratoryCode: bestRoom.isLab ? bestRoom.code : undefined,
        };
        repairActions.push({
          id: `ACT:ROOM:${idx}`,
          actionType: 'ROOM_REASSIGN',
          subjectCode: entry.subjectCode ?? 'SESSION',
          summary: `Reassigned ${entry.subjectCode ?? 'session'} on ${entry.dayOfWeek} Slot ${entry.slotNumber} from ${oldRoomLabel} to ${bestRoom.code} (Cap ${bestRoom.capacity} >= ${context.studentCount} students).`,
          fromLabel: `${entry.dayOfWeek} Slot ${entry.slotNumber} (${oldRoomLabel})`,
          toLabel: `${entry.dayOfWeek} Slot ${entry.slotNumber} (${bestRoom.code})`,
          resolvesCategory: 'ROOM_CAPACITY_CLASH',
        });
      }
    }
  }

  // PASS 2: Relocate entries with Hard Conflicts (Faculty Bottlenecks, Section Overlap, Remaining Room Clashes)
  const midValidation = validateTimetable(working, context);
  const conflictingIndices = Array.from(
    new Set(
      midValidation.hardConflicts
        .map((c) => c.entryIndex)
        .filter((idx): idx is number => typeof idx === 'number'),
    ),
  );

  for (const idx of conflictingIndices) {
    const entry = working[idx];
    if (!entry || entry.entryType === 'FIXED_EVENT' || entry.isLocked) continue;

    // Re-check if this entry still actually conflicts after prior repairs
    const singleBefore = validateTimetable(working, context);
    const stillConflicting = singleBefore.hardConflicts.some((c) => c.entryIndex === idx);
    if (!stillConflicting) continue;

    const eligibleRooms = getEligibleRooms(entry, context);
    const placements: Array<{
      day: DayOfWeek;
      slotNumber: number;
      room: SchedulerRoomInput;
      penalty: number;
    }> = [];

    for (const day of context.workingDays) {
      for (const slot of teachingSlots) {
        for (const room of eligibleRooms) {
          if (
            !isSlotCandidateValid(
              entry,
              day,
              slot.slotNumber,
              room,
              working,
              new Set([idx]),
              context,
              slotMap,
              fixedSet,
              facultyMap,
            )
          ) {
            continue;
          }
          // Also check faculty isn't internally booked in `working` at same day/slot
          const dur = entry.durationSlots || 1;
          let internalFacBusy = false;
          if (entry.facultyId) {
            for (let off = 0; off < dur; off++) {
              const sNum = slot.slotNumber + off;
              for (let j = 0; j < working.length; j++) {
                if (j === idx) continue;
                const o = working[j];
                if (
                  o.facultyId === entry.facultyId &&
                  o.dayOfWeek === day &&
                  sNum >= o.slotNumber &&
                  sNum < o.slotNumber + (o.durationSlots || 1)
                ) {
                  internalFacBusy = true;
                  break;
                }
              }
              if (internalFacBusy) break;
            }
          }
          if (internalFacBusy) continue;

          if (!isRoomFreeAt(room, day, slot.slotNumber, dur, working, idx, slotMap)) continue;

          const penalty = scorePlacement(
            entry,
            day,
            slot.slotNumber,
            room,
            working,
            idx,
            context,
            slotMap,
            facultyMap,
          );
          placements.push({ day, slotNumber: slot.slotNumber, room, penalty });
        }
      }
    }

    placements.sort((a, b) => a.penalty - b.penalty);
    const best = placements[0];

    if (best) {
      const oldRoom = entry.laboratoryCode || entry.classroomCode || 'Room';
      const origLabel = `${entry.dayOfWeek} Slot ${entry.slotNumber} (${oldRoom})`;
      const conflictForIdx = singleBefore.hardConflicts.find((c) => c.entryIndex === idx);
      const cat = conflictForIdx ? classifyCode(conflictForIdx.code) : 'SCHEDULE_CONFLICT';

      working[idx] = {
        ...entry,
        dayOfWeek: best.day,
        slotNumber: best.slotNumber,
        classroomId: best.room.isLab ? null : best.room.id,
        classroomCode: best.room.isLab ? undefined : best.room.code,
        laboratoryId: best.room.isLab ? best.room.id : null,
        laboratoryCode: best.room.isLab ? best.room.code : undefined,
      };
      repairActions.push({
        id: `ACT:MOVE:${idx}`,
        actionType: 'SLOT_RELOCATION',
        subjectCode: entry.subjectCode ?? 'SESSION',
        summary: `Relocated ${entry.subjectCode ?? 'session'} (${entry.facultyName ?? 'Faculty'}) from ${origLabel} to ${best.day} Slot ${best.slotNumber} (${best.room.code}) to eliminate ${conflictForIdx?.code.replace(/_/g, ' ') ?? 'conflict'}.`,
        fromLabel: origLabel,
        toLabel: `${best.day} Slot ${best.slotNumber} (${best.room.code})`,
        resolvesCategory: cat,
      });
    } else {
      // PASS 3: 2-Opt Swap Fallback with another movable entry of equal duration
      const dur = entry.durationSlots || 1;
      for (let otherIdx = 0; otherIdx < working.length; otherIdx++) {
        if (otherIdx === idx) continue;
        const other = working[otherIdx];
        if (other.entryType === 'FIXED_EVENT' || other.isLocked) continue;
        if ((other.durationSlots || 1) !== dur) continue;

        const roomsForEntry = getEligibleRooms(entry, context);
        const roomsForOther = getEligibleRooms(other, context);

        const ignoreBoth = new Set([idx, otherIdx]);
        const roomA = roomsForEntry.find(
          (r) =>
            isSlotCandidateValid(entry, other.dayOfWeek, other.slotNumber, r, working, ignoreBoth, context, slotMap, fixedSet, facultyMap) &&
            isRoomFreeAt(r, other.dayOfWeek, other.slotNumber, dur, working, idx, slotMap),
        );
        const roomB = roomsForOther.find(
          (r) =>
            isSlotCandidateValid(other, entry.dayOfWeek, entry.slotNumber, r, working, ignoreBoth, context, slotMap, fixedSet, facultyMap) &&
            isRoomFreeAt(r, entry.dayOfWeek, entry.slotNumber, dur, working, otherIdx, slotMap),
        );

        if (roomA && roomB) {
          const cloned = working.map((w) => ({ ...w }));
          cloned[idx] = {
            ...entry,
            dayOfWeek: other.dayOfWeek,
            slotNumber: other.slotNumber,
            classroomId: roomA.isLab ? null : roomA.id,
            classroomCode: roomA.isLab ? undefined : roomA.code,
            laboratoryId: roomA.isLab ? roomA.id : null,
            laboratoryCode: roomA.isLab ? roomA.code : undefined,
          };
          cloned[otherIdx] = {
            ...other,
            dayOfWeek: entry.dayOfWeek,
            slotNumber: entry.slotNumber,
            classroomId: roomB.isLab ? null : roomB.id,
            classroomCode: roomB.isLab ? undefined : roomB.code,
            laboratoryId: roomB.isLab ? roomB.id : null,
            laboratoryCode: roomB.isLab ? roomB.code : undefined,
          };

          const swapCheck = validateTimetable(cloned, context);
          if (swapCheck.hardConflicts.length < singleBefore.hardConflicts.length) {
            working[idx] = cloned[idx];
            working[otherIdx] = cloned[otherIdx];
            repairActions.push({
              id: `ACT:SWAP:${idx}:${otherIdx}`,
              actionType: 'SWAP_OPTIMIZATION',
              subjectCode: `${entry.subjectCode ?? 'A'} ↔ ${other.subjectCode ?? 'B'}`,
              summary: `Performed 2-opt heuristic swap between ${entry.subjectCode} (${entry.dayOfWeek} Slot ${entry.slotNumber}) and ${other.subjectCode} (${other.dayOfWeek} Slot ${other.slotNumber}) to resolve scheduling bottleneck.`,
              fromLabel: `${entry.dayOfWeek} Slot ${entry.slotNumber}`,
              toLabel: `${other.dayOfWeek} Slot ${other.slotNumber}`,
              resolvesCategory: 'FACULTY_BOTTLENECK',
            });
            break;
          }
        }
      }
    }
  }

  // PASS 4: Soft Faculty Daily Overload / Consecutive Bottleneck Rebalancing
  const preSoft = detectBottlenecksAndClashes(working, context);
  const softFacBottlenecks = preSoft.issues.filter(
    (iss) => iss.severity === 'SOFT' && iss.category === 'FACULTY_BOTTLENECK' && typeof iss.entryIndex === 'number',
  );

  for (const bottleneck of softFacBottlenecks) {
    const idx = bottleneck.entryIndex!;
    const entry = working[idx];
    if (!entry || entry.entryType === 'FIXED_EVENT' || entry.isLocked) continue;

    const currentScore = validateTimetable(working, context).qualityScore;
    const eligibleRooms = getEligibleRooms(entry, context);
    const dur = entry.durationSlots || 1;
    let bestScore = currentScore;
    let bestCandidate: ScheduleEntryCandidate | null = null;

    for (const day of context.workingDays) {
      if (day === entry.dayOfWeek) continue;
      for (const slot of teachingSlots) {
        for (const room of eligibleRooms) {
          if (
            !isSlotCandidateValid(
              entry,
              day,
              slot.slotNumber,
              room,
              working,
              new Set([idx]),
              context,
              slotMap,
              fixedSet,
              facultyMap,
            )
          ) {
            continue;
          }
          if (!isRoomFreeAt(room, day, slot.slotNumber, dur, working, idx, slotMap)) continue;

          const trial = working.map((w) => ({ ...w }));
          trial[idx] = {
            ...entry,
            dayOfWeek: day,
            slotNumber: slot.slotNumber,
            classroomId: room.isLab ? null : room.id,
            classroomCode: room.isLab ? undefined : room.code,
            laboratoryId: room.isLab ? room.id : null,
            laboratoryCode: room.isLab ? room.code : undefined,
          };
          const check = validateTimetable(trial, context);
          if (check.hardConflicts.length <= preSoft.validation.hardConflicts.length && check.qualityScore > bestScore) {
            bestScore = check.qualityScore;
            bestCandidate = trial[idx];
          }
        }
      }
    }

    if (bestCandidate) {
      const oldLabel = `${entry.dayOfWeek} Slot ${entry.slotNumber}`;
      working[idx] = bestCandidate;
      repairActions.push({
        id: `ACT:LOAD:${idx}`,
        actionType: 'LOAD_REBALANCE',
        subjectCode: entry.subjectCode ?? 'SESSION',
        summary: `Rebalanced ${entry.facultyName ?? 'faculty'} workload by shifting ${entry.subjectCode} from ${oldLabel} to ${bestCandidate.dayOfWeek} Slot ${bestCandidate.slotNumber}.`,
        fromLabel: oldLabel,
        toLabel: `${bestCandidate.dayOfWeek} Slot ${bestCandidate.slotNumber}`,
        resolvesCategory: 'FACULTY_BOTTLENECK',
      });
    }
  }

  const { validation: afterValidation, issues: rawAfterIssues } =
    detectBottlenecksAndClashes(working, context);

  const afterSignatures = new Set(
    rawAfterIssues.map((i) => `${i.code}:${i.dayOfWeek ?? ''}:${i.slotNumber ?? ''}`),
  );

  const issues: SolverIssue[] = rawBeforeIssues.map((iss) => ({
    ...iss,
    resolved: !afterSignatures.has(`${iss.code}:${iss.dayOfWeek ?? ''}:${iss.slotNumber ?? ''}`),
  }));

  const facultyBefore = issues.filter((i) => i.category === 'FACULTY_BOTTLENECK');
  const roomBefore = issues.filter((i) => i.category === 'ROOM_CAPACITY_CLASH');

  return {
    beforeValidation,
    afterValidation,
    issues,
    repairActions,
    resolvedEntries: working,
    stats: {
      beforeHardConflicts: beforeValidation.hardConflicts.length,
      afterHardConflicts: afterValidation.hardConflicts.length,
      beforeScore: beforeValidation.qualityScore,
      afterScore: afterValidation.qualityScore,
      facultyBottlenecksDetected: facultyBefore.length,
      facultyBottlenecksResolved: facultyBefore.filter((i) => i.resolved).length,
      roomClashesDetected: roomBefore.length,
      roomClashesResolved: roomBefore.filter((i) => i.resolved).length,
    },
  };
}
