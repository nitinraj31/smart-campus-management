import type { AdjustmentStatus, AdjustmentType } from './substitutionEngine.ts';

export type TimelineGroupMode = 'COVERING_FACULTY' | 'REPLACED_FACULTY';
export type TimelineStatusFilter = 'ACTIVE' | 'APPROVED' | 'PENDING_APPROVAL' | 'ALL';

export interface TimelineAdjustmentInput {
  id: number;
  timetableVersionId: number;
  sectionName: string;
  departmentCode: string;
  adjustmentType: AdjustmentType;
  effectiveDate: string;
  originalDay: string;
  originalSlot: number;
  durationSlots: number;
  subjectCode: string;
  subjectName: string;
  originalFacultyName: string;
  replacementFacultyName: string | null;
  targetDay: string | null;
  targetSlot: number | null;
  targetRoomLabel: string;
  reason: string;
  status: AdjustmentStatus;
  requestedByName: string;
  reviewedByName: string | null;
  reviewRemarks: string;
}

export interface TimelineSlotInput {
  slotNumber: number;
  label: string;
  startTime: string;
  endTime: string;
  isBreak: boolean;
}

export interface TimelineDateColumn {
  date: string;
  weekdayShort: string;
  shortLabel: string;
  itemCount: number;
}

export interface TimelineBarItem {
  id: number;
  adjustmentType: AdjustmentType;
  status: AdjustmentStatus;
  effectiveDate: string;
  dateIndex: number;
  slotNumber: number;
  durationSlots: number;
  startMinutes: number;
  endMinutes: number;
  timeRangeLabel: string;
  leftPct: number;
  widthPct: number;
  subjectCode: string;
  subjectName: string;
  sectionName: string;
  departmentCode: string;
  originalFacultyName: string;
  replacementFacultyName: string | null;
  targetDay: string;
  targetRoomLabel: string;
  reason: string;
  requestedByName: string;
  reviewedByName: string | null;
  reviewRemarks: string;
  hasSlotOverlap: boolean;
}

export interface TimelineFacultyRow {
  rowKey: string;
  facultyName: string;
  roleKind: 'COVERING' | 'REPLACED' | 'UNASSIGNED';
  totalSessions: number;
  totalSlots: number;
  approvedCount: number;
  pendingCount: number;
  hasConflict: boolean;
  bars: TimelineBarItem[];
}

export interface SubstitutionTimelineModel {
  dates: TimelineDateColumn[];
  rows: TimelineFacultyRow[];
  totalBars: number;
  minDayMinutes: number;
  maxDayMinutes: number;
  axisTicks: Array<{ label: string; pct: number }>;
}

function parseHhMmToMinutes(hhmm: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

function formatDateHeading(dateStr: string): { weekdayShort: string; shortLabel: string } {
  const parsed = new Date(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) {
    return { weekdayShort: 'Day', shortLabel: dateStr };
  }
  const weekdayShort = parsed.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
  const shortLabel = parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
  return { weekdayShort, shortLabel };
}

function slotsOverlap(
  aStart: number,
  aDur: number,
  bStart: number,
  bDur: number,
): boolean {
  const aEnd = aStart + Math.max(1, aDur);
  const bEnd = bStart + Math.max(1, bDur);
  return aStart < bEnd && bStart < aEnd;
}

export function buildSubstitutionTimeline(params: {
  adjustments: TimelineAdjustmentInput[];
  timeSlots: TimelineSlotInput[];
  groupBy: TimelineGroupMode;
  statusFilter: TimelineStatusFilter;
  typeFilter?: 'ALL' | AdjustmentType;
  searchQuery?: string;
}): SubstitutionTimelineModel {
  const {
    adjustments,
    timeSlots,
    groupBy,
    statusFilter,
    typeFilter = 'ALL',
    searchQuery = '',
  } = params;

  const q = searchQuery.trim().toLowerCase();

  const filtered = adjustments.filter((adj) => {
    if (statusFilter === 'ACTIVE') {
      if (adj.status !== 'APPROVED' && adj.status !== 'PENDING_APPROVAL') return false;
    } else if (statusFilter !== 'ALL' && adj.status !== statusFilter) {
      return false;
    }

    if (typeFilter !== 'ALL' && adj.adjustmentType !== typeFilter) {
      return false;
    }

    if (q) {
      const haystack = [
        adj.originalFacultyName,
        adj.replacementFacultyName ?? '',
        adj.subjectCode,
        adj.subjectName,
        adj.sectionName,
        adj.effectiveDate,
        adj.targetRoomLabel,
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }

    return true;
  });

  // Compute day time boundaries from institution time slots
  const slotMap = new Map<number, TimelineSlotInput>();
  let minDayMinutes = 8 * 60 + 30;
  let maxDayMinutes = 17 * 60 + 30;
  const parsedStarts: number[] = [];
  const parsedEnds: number[] = [];

  for (const s of timeSlots) {
    slotMap.set(s.slotNumber, s);
    const st = parseHhMmToMinutes(s.startTime);
    const en = parseHhMmToMinutes(s.endTime);
    if (st !== null) parsedStarts.push(st);
    if (en !== null) parsedEnds.push(en);
  }
  if (parsedStarts.length > 0) minDayMinutes = Math.min(...parsedStarts);
  if (parsedEnds.length > 0) maxDayMinutes = Math.max(...parsedEnds);
  const totalDaySpan = Math.max(60, maxDayMinutes - minDayMinutes);

  const axisTicks = [
    { label: `${String(Math.floor(minDayMinutes / 60)).padStart(2, '0')}:${String(minDayMinutes % 60).padStart(2, '0')}`, pct: 0 },
    { label: '12:30', pct: Math.min(92, Math.max(8, ((12 * 60 + 30 - minDayMinutes) / totalDaySpan) * 100)) },
    { label: `${String(Math.floor(maxDayMinutes / 60)).padStart(2, '0')}:${String(maxDayMinutes % 60).padStart(2, '0')}`, pct: 100 },
  ];

  // Collect chronological date columns
  const uniqueDates = Array.from(new Set(filtered.map((a) => a.effectiveDate))).sort((a, b) =>
    a.localeCompare(b),
  );
  const dateIndexMap = new Map<string, number>();
  const dates: TimelineDateColumn[] = uniqueDates.map((d, idx) => {
    dateIndexMap.set(d, idx);
    const heading = formatDateHeading(d);
    return {
      date: d,
      weekdayShort: heading.weekdayShort,
      shortLabel: heading.shortLabel,
      itemCount: filtered.filter((a) => a.effectiveDate === d).length,
    };
  });

  // Group adjustments by chosen faculty perspective
  const grouped = new Map<
    string,
    { facultyName: string; roleKind: TimelineFacultyRow['roleKind']; items: TimelineAdjustmentInput[] }
  >();

  for (const adj of filtered) {
    let facultyName = '';
    let roleKind: TimelineFacultyRow['roleKind'] = 'COVERING';

    if (groupBy === 'COVERING_FACULTY') {
      if (adj.adjustmentType === 'SUBSTITUTION') {
        facultyName = adj.replacementFacultyName?.trim() || 'Unassigned Substitute';
        roleKind = adj.replacementFacultyName ? 'COVERING' : 'UNASSIGNED';
      } else if (adj.adjustmentType === 'CANCELLATION') {
        facultyName = adj.originalFacultyName?.trim() || 'Cancelled Session';
        roleKind = 'REPLACED';
      } else {
        // RESCHEDULE or ROOM_SWAP keeps regular faculty leading the adjusted slot
        facultyName = adj.originalFacultyName?.trim() || 'Assigned Faculty';
        roleKind = 'COVERING';
      }
    } else {
      facultyName = adj.originalFacultyName?.trim() || 'Unassigned Faculty';
      roleKind = 'REPLACED';
    }

    const rowKey = `${roleKind}:${facultyName}`;
    const bucket = grouped.get(rowKey);
    if (bucket) {
      bucket.items.push(adj);
    } else {
      grouped.set(rowKey, { facultyName, roleKind, items: [adj] });
    }
  }

  const rows: TimelineFacultyRow[] = [];
  for (const [rowKey, bucket] of grouped.entries()) {
    const sortedItems = [...bucket.items].sort((a, b) => {
      const dateCmp = a.effectiveDate.localeCompare(b.effectiveDate);
      if (dateCmp !== 0) return dateCmp;
      const slotA = a.targetSlot ?? a.originalSlot;
      const slotB = b.targetSlot ?? b.originalSlot;
      return slotA - slotB;
    });

    const bars: TimelineBarItem[] = sortedItems.map((adj) => {
      const effSlot = adj.adjustmentType === 'RESCHEDULE' && adj.targetSlot ? adj.targetSlot : adj.originalSlot;
      const effDay = adj.adjustmentType === 'RESCHEDULE' && adj.targetDay ? adj.targetDay : adj.originalDay;
      const dur = Math.max(1, adj.durationSlots || 1);

      const startSlotDef = slotMap.get(effSlot);
      const endSlotDef = slotMap.get(effSlot + dur - 1) ?? startSlotDef;

      const startMinutes =
        (startSlotDef ? parseHhMmToMinutes(startSlotDef.startTime) : null) ??
        minDayMinutes + (effSlot - 1) * 60;
      const endMinutes =
        (endSlotDef ? parseHhMmToMinutes(endSlotDef.endTime) : null) ??
        startMinutes + dur * 60;

      const rawLeft = ((startMinutes - minDayMinutes) / totalDaySpan) * 100;
      const rawWidth = ((endMinutes - startMinutes) / totalDaySpan) * 100;
      const leftPct = Math.max(2, Math.min(90, rawLeft));
      const widthPct = Math.max(16, Math.min(98 - leftPct, rawWidth));

      const hasSlotOverlap = sortedItems.some((other) => {
        if (other.id === adj.id) return false;
        if (other.effectiveDate !== adj.effectiveDate) return false;
        if (other.status === 'REJECTED' || other.status === 'CANCELLED') return false;
        if (adj.status === 'REJECTED' || adj.status === 'CANCELLED') return false;
        if (bucket.roleKind !== 'COVERING') {
          const otherEffDay =
            other.adjustmentType === 'RESCHEDULE' && other.targetDay
              ? other.targetDay
              : other.originalDay;
          if (otherEffDay !== effDay) return false;
        }
        const otherSlot =
          other.adjustmentType === 'RESCHEDULE' && other.targetSlot
            ? other.targetSlot
            : other.originalSlot;
        return slotsOverlap(effSlot, dur, otherSlot, other.durationSlots || 1);
      });

      const timeRangeLabel =
        startSlotDef && endSlotDef
          ? `${startSlotDef.startTime}–${endSlotDef.endTime}`
          : `Slot ${effSlot}`;

      return {
        id: adj.id,
        adjustmentType: adj.adjustmentType,
        status: adj.status,
        effectiveDate: adj.effectiveDate,
        dateIndex: dateIndexMap.get(adj.effectiveDate) ?? 0,
        slotNumber: effSlot,
        durationSlots: dur,
        startMinutes,
        endMinutes,
        timeRangeLabel,
        leftPct,
        widthPct,
        subjectCode: adj.subjectCode,
        subjectName: adj.subjectName,
        sectionName: adj.sectionName,
        departmentCode: adj.departmentCode,
        originalFacultyName: adj.originalFacultyName,
        replacementFacultyName: adj.replacementFacultyName,
        targetDay: effDay,
        targetRoomLabel: adj.targetRoomLabel,
        reason: adj.reason,
        requestedByName: adj.requestedByName,
        reviewedByName: adj.reviewedByName,
        reviewRemarks: adj.reviewRemarks,
        hasSlotOverlap,
      };
    });

    rows.push({
      rowKey,
      facultyName: bucket.facultyName,
      roleKind: bucket.roleKind,
      totalSessions: bars.length,
      totalSlots: bars.reduce((acc, b) => acc + b.durationSlots, 0),
      approvedCount: bars.filter((b) => b.status === 'APPROVED').length,
      pendingCount: bars.filter((b) => b.status === 'PENDING_APPROVAL').length,
      hasConflict: bars.some((b) => b.hasSlotOverlap),
      bars,
    });
  }

  // Sort rows by session count descending, then alphabetically
  rows.sort((a, b) => {
    if (a.bars[0] && b.bars[0]) {
      const firstDateCmp = a.bars[0].effectiveDate.localeCompare(b.bars[0].effectiveDate);
      if (firstDateCmp !== 0) return firstDateCmp;
    }
    return a.facultyName.localeCompare(b.facultyName);
  });

  return {
    dates,
    rows,
    totalBars: filtered.length,
    minDayMinutes,
    maxDayMinutes,
    axisTicks,
  };
}
