import type { DayOfWeek } from './types.ts';

export interface IcsTimeSlotInput {
  slotNumber: number;
  startTime: string;
  endTime: string;
  isBreak: boolean;
}

export interface IcsScheduleEntryInput {
  dayOfWeek: DayOfWeek;
  slotNumber: number;
  durationSlots: number;
  subjectCode: string;
  subjectName: string;
  facultyName?: string;
  sectionName?: string;
  classroomCode?: string;
  laboratoryCode?: string;
  entryType: string;
}

export interface IcsAdjustmentInput {
  id: number;
  adjustmentType: string;
  effectiveDate: string;
  originalDay: string;
  originalSlot: number;
  targetDay: string | null;
  targetSlot: number | null;
  durationSlots: number;
  subjectCode: string;
  subjectName: string;
  sectionName: string;
  originalFacultyName: string;
  replacementFacultyName: string | null;
  roomLabel: string;
  reason: string;
}

const DAY_TO_OFFSET: Record<string, number> = {
  MON: 0,
  TUE: 1,
  WED: 2,
  THU: 3,
  FRI: 4,
  SAT: 5,
};

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

function formatIcsDateTime(dateIso: string, timeHm: string): string {
  const cleanDate = dateIso.replace(/-/g, '');
  const [hhRaw, mmRaw] = timeHm.split(':');
  const hh = String(hhRaw || '09').padStart(2, '0');
  const mm = String(mmRaw || '00').padStart(2, '0');
  return `${cleanDate}T${hh}${mm}00`;
}

function addDaysIso(dateIso: string, days: number): string {
  const [y, m, d] = dateIso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + days));
  return dt.toISOString().slice(0, 10);
}

export function getWeekMondayIso(referenceDate = new Date()): string {
  const utcDay = referenceDate.getUTCDay(); // 0=Sun..6=Sat
  const diffToMonday = utcDay === 0 ? 1 : 1 - utcDay;
  const dt = new Date(
    Date.UTC(
      referenceDate.getUTCFullYear(),
      referenceDate.getUTCMonth(),
      referenceDate.getUTCDate() + diffToMonday,
    ),
  );
  return dt.toISOString().slice(0, 10);
}

export function buildIcsCalendar(params: {
  calendarTitle: string;
  timeSlots: IcsTimeSlotInput[];
  entries: IcsScheduleEntryInput[];
  adjustments?: IcsAdjustmentInput[];
  weekStartDate?: string;
}): string {
  const {
    calendarTitle,
    timeSlots,
    entries,
    adjustments = [],
    weekStartDate = getWeekMondayIso(),
  } = params;

  const slotMap = new Map(timeSlots.map((s) => [s.slotNumber, s]));
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//SmartTime AI//Institutional Timetable ERP//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(calendarTitle)}`,
  ];

  entries.forEach((entry, idx) => {
    const startSlot = slotMap.get(entry.slotNumber);
    const endSlot = slotMap.get(entry.slotNumber + Math.max(1, entry.durationSlots || 1) - 1) ?? startSlot;
    if (!startSlot || !endSlot) return;

    const offset = DAY_TO_OFFSET[entry.dayOfWeek] ?? 0;
    const eventDate = addDaysIso(weekStartDate, offset);
    const room = entry.laboratoryCode || entry.classroomCode || 'Campus';
    const titlePrefix = entry.subjectCode ? `${entry.subjectCode} · ` : '';
    const sectionSuffix = entry.sectionName ? ` (${entry.sectionName})` : '';
    const summary = `${titlePrefix}${entry.subjectName}${sectionSuffix}`;
    const descParts = [
      entry.facultyName ? `Faculty: ${entry.facultyName}` : null,
      `Type: ${entry.entryType}`,
      `Room: ${room}`,
    ].filter(Boolean);

    lines.push('BEGIN:VEVENT');
    lines.push(`UID:smarttime-base-${idx}-${eventDate}-${entry.slotNumber}@smarttime.ai`);
    lines.push(`DTSTART:${formatIcsDateTime(eventDate, startSlot.startTime)}`);
    lines.push(`DTEND:${formatIcsDateTime(eventDate, endSlot.endTime)}`);
    lines.push('RRULE:FREQ=WEEKLY;COUNT=16');
    lines.push(`SUMMARY:${escapeIcsText(summary)}`);
    lines.push(`LOCATION:${escapeIcsText(room)}`);
    lines.push(`DESCRIPTION:${escapeIcsText(descParts.join(' | '))}`);
    lines.push('STATUS:CONFIRMED');
    lines.push('END:VEVENT');
  });

  adjustments.forEach((adj) => {
    const slotNum = adj.targetSlot ?? adj.originalSlot;
    const startSlot = slotMap.get(slotNum);
    const endSlot = slotMap.get(slotNum + Math.max(1, adj.durationSlots || 1) - 1) ?? startSlot;
    if (!startSlot || !endSlot) return;

    const label =
      adj.adjustmentType === 'CANCELLATION'
        ? `[CANCELLED] ${adj.subjectCode} · ${adj.subjectName}`
        : adj.adjustmentType === 'SUBSTITUTION'
          ? `[SUBSTITUTE: ${adj.replacementFacultyName || 'Assigned'}] ${adj.subjectCode} · ${adj.subjectName}`
          : adj.adjustmentType === 'RESCHEDULE'
            ? `[RESCHEDULED] ${adj.subjectCode} · ${adj.subjectName}`
            : `[ROOM UPDATE] ${adj.subjectCode} · ${adj.subjectName}`;

    lines.push('BEGIN:VEVENT');
    lines.push(`UID:smarttime-adj-${adj.id}-${adj.effectiveDate}@smarttime.ai`);
    lines.push(`DTSTART:${formatIcsDateTime(adj.effectiveDate, startSlot.startTime)}`);
    lines.push(`DTEND:${formatIcsDateTime(adj.effectiveDate, endSlot.endTime)}`);
    lines.push(`SUMMARY:${escapeIcsText(`${label} (${adj.sectionName})`)}`);
    lines.push(`LOCATION:${escapeIcsText(adj.roomLabel || 'Campus')}`);
    lines.push(
      `DESCRIPTION:${escapeIcsText(
        `Schedule Adjustment (${adj.adjustmentType}) | Original Faculty: ${adj.originalFacultyName}${
          adj.replacementFacultyName ? ` | Replacement: ${adj.replacementFacultyName}` : ''
        } | Reason: ${adj.reason}`,
      )}`,
    );
    lines.push(adj.adjustmentType === 'CANCELLATION' ? 'STATUS:CANCELLED' : 'STATUS:CONFIRMED');
    lines.push('END:VEVENT');
  });

  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}
