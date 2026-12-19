import type { DayOfWeek } from './types.ts';
import {
  rankSubstituteCandidates,
  type ActiveScheduleAllocation,
  type ApprovedAdjustmentOnDate,
  type RankedSubstituteCandidate,
  type SubstitutionAvailabilityInput,
  type SubstitutionFacultyInput,
} from './substitutionEngine.ts';
import { isoDateToWeekday } from './roomFinder.ts';

export type LeaveType =
  | 'CASUAL'
  | 'MEDICAL'
  | 'ACADEMIC_DUTY'
  | 'CONFERENCE'
  | 'PERSONAL';

export interface LeaveAffectedSessionInput {
  timetableVersionId: number;
  timetableEntryId: number;
  departmentId: number;
  sectionId: number;
  sectionName: string;
  studentCount: number;
  dayOfWeek: DayOfWeek;
  slotNumber: number;
  durationSlots: number;
  subjectId: number | null;
  subjectCode: string;
  subjectName: string;
  entryType: 'THEORY' | 'PRACTICAL' | 'TUTORIAL' | 'FIXED_EVENT';
  facultyId: number | null;
  classroomId: number | null;
  laboratoryId: number | null;
  roomLabel: string;
}

export interface BalancedCoverageSuggestion {
  effectiveDate: string;
  dayOfWeek: DayOfWeek;
  slotNumber: number;
  durationSlots: number;
  timetableVersionId: number;
  timetableEntryId: number;
  sectionId: number;
  sectionName: string;
  subjectCode: string;
  subjectName: string;
  roomLabel: string;
  suggestedFacultyId: number | null;
  suggestedFacultyName: string | null;
  suggestedScore: number;
  suggestedReason: string;
  rankedOptions: RankedSubstituteCandidate[];
  action: 'SUBSTITUTE' | 'CANCEL';
}

export function expandWorkingDates(startDate: string, endDate: string): Array<{ date: string; dayOfWeek: DayOfWeek }> {
  const startParts = startDate.split('-').map(Number);
  const endParts = endDate.split('-').map(Number);
  if (
    startParts.length !== 3 ||
    endParts.length !== 3 ||
    startParts.some(Number.isNaN) ||
    endParts.some(Number.isNaN)
  ) {
    return [];
  }

  const start = new Date(Date.UTC(startParts[0], startParts[1] - 1, startParts[2]));
  const end = new Date(Date.UTC(endParts[0], endParts[1] - 1, endParts[2]));
  if (end < start) return [];

  const result: Array<{ date: string; dayOfWeek: DayOfWeek }> = [];
  const cursor = new Date(start.getTime());
  // Guard range to at most 14 calendar days per leave request preview
  let safety = 0;
  while (cursor <= end && safety < 14) {
    const iso = cursor.toISOString().slice(0, 10);
    const dayOfWeek = isoDateToWeekday(iso);
    if (dayOfWeek) {
      result.push({ date: iso, dayOfWeek });
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    safety++;
  }
  return result;
}

/**
 * Finds all sessions taught by a faculty member across a leave date range
 * and assigns balanced, clash-free substitute suggestions that account for
 * existing substitution duty loads AND duties already assigned earlier in the batch.
 */
export function buildBalancedLeaveCoveragePlan(params: {
  facultyId: number;
  startDate: string;
  endDate: string;
  affectedCandidateEntries: LeaveAffectedSessionInput[];
  facultyList: SubstitutionFacultyInput[];
  facultySubjectMappings: Array<{ facultyId: number; subjectId: number }>;
  facultyAvailability: SubstitutionAvailabilityInput[];
  allActiveEntries: ActiveScheduleAllocation[];
  existingApprovedAdjustments: ApprovedAdjustmentOnDate[];
  existingDutyCounts: Record<number, number>;
}): BalancedCoverageSuggestion[] {
  const {
    facultyId,
    startDate,
    endDate,
    affectedCandidateEntries,
    facultyList,
    facultySubjectMappings,
    facultyAvailability,
    allActiveEntries,
    existingApprovedAdjustments,
    existingDutyCounts,
  } = params;

  const workingDates = expandWorkingDates(startDate, endDate);
  const runningDuties = new Map<number, number>();
  for (const [k, v] of Object.entries(existingDutyCounts)) {
    runningDuties.set(Number(k), v);
  }
  const virtualApprovals: ApprovedAdjustmentOnDate[] = [...existingApprovedAdjustments];
  const suggestions: BalancedCoverageSuggestion[] = [];

  for (const { date, dayOfWeek } of workingDates) {
    const daySessions = affectedCandidateEntries
      .filter(
        (e) =>
          e.facultyId === facultyId &&
          e.dayOfWeek === dayOfWeek &&
          e.entryType !== 'FIXED_EVENT',
      )
      .sort((a, b) => a.slotNumber - b.slotNumber);

    for (const session of daySessions) {
      // Skip if already cancelled on this date
      const alreadyCancelled = virtualApprovals.some(
        (adj) =>
          adj.effectiveDate === date &&
          adj.sectionId === session.sectionId &&
          adj.originalDay === session.dayOfWeek &&
          adj.originalSlot === session.slotNumber &&
          adj.adjustmentType === 'CANCELLATION',
      );
      if (alreadyCancelled) continue;

      const rawRanked = rankSubstituteCandidates({
        targetEntry: {
          timetableVersionId: session.timetableVersionId,
          sectionId: session.sectionId,
          sectionName: session.sectionName,
          departmentId: session.departmentId,
          studentCount: session.studentCount,
          dayOfWeek: session.dayOfWeek,
          slotNumber: session.slotNumber,
          durationSlots: session.durationSlots,
          subjectId: session.subjectId,
          entryType: session.entryType,
          originalFacultyId: facultyId,
          classroomId: session.classroomId,
          laboratoryId: session.laboratoryId,
        },
        effectiveDate: date,
        facultyList,
        facultySubjectMappings,
        facultyAvailability,
        allActiveEntries,
        approvedAdjustmentsOnDate: virtualApprovals.filter((a) => a.effectiveDate === date),
      });

      // Apply fairness penalty (-8 points per existing/queued substitution duty)
      const balanced = rawRanked
        .map((cand) => {
          const dutyLoad = runningDuties.get(cand.facultyId) ?? 0;
          const adjustedScore = Math.max(0, cand.score - dutyLoad * 8);
          const reasons =
            dutyLoad > 0
              ? [...cand.reasons, `${dutyLoad} active cover ${dutyLoad === 1 ? 'duty' : 'duties'}`]
              : [...cand.reasons, 'Fresh duty balance (0 covers)'];
          return {
            ...cand,
            score: adjustedScore,
            reasons,
          };
        })
        .sort((a, b) => {
          if (a.isConflictFree !== b.isConflictFree) return a.isConflictFree ? -1 : 1;
          return b.score - a.score;
        });

      const top = balanced.find((c) => c.isConflictFree) ?? null;

      if (top) {
        runningDuties.set(top.facultyId, (runningDuties.get(top.facultyId) ?? 0) + 1);
        virtualApprovals.push({
          id: -1 * (suggestions.length + 1),
          effectiveDate: date,
          adjustmentType: 'SUBSTITUTION',
          sectionId: session.sectionId,
          originalDay: session.dayOfWeek,
          originalSlot: session.slotNumber,
          targetDay: session.dayOfWeek,
          targetSlot: session.slotNumber,
          durationSlots: session.durationSlots,
          originalFacultyId: facultyId,
          replacementFacultyId: top.facultyId,
          targetClassroomId: session.classroomId,
          targetLaboratoryId: session.laboratoryId,
        });
      }

      suggestions.push({
        effectiveDate: date,
        dayOfWeek,
        slotNumber: session.slotNumber,
        durationSlots: session.durationSlots,
        timetableVersionId: session.timetableVersionId,
        timetableEntryId: session.timetableEntryId,
        sectionId: session.sectionId,
        sectionName: session.sectionName,
        subjectCode: session.subjectCode,
        subjectName: session.subjectName,
        roomLabel: session.roomLabel,
        suggestedFacultyId: top?.facultyId ?? null,
        suggestedFacultyName: top?.fullName ?? null,
        suggestedScore: top?.score ?? 0,
        suggestedReason: top
          ? [top.reasons[0], top.reasons[top.reasons.length - 1]]
              .filter((v, i, arr) => Boolean(v) && arr.indexOf(v) === i)
              .join(' · ')
          : 'No clash-free faculty available — recommend cancel/reschedule',
        rankedOptions: balanced.slice(0, 6),
        action: top ? 'SUBSTITUTE' : 'CANCEL',
      });
    }
  }

  return suggestions;
}
