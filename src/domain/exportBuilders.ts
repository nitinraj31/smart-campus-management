import type {
  InstitutionalConflictMatrixResult,
  MatrixViolation,
  ResourceMatrixRow,
} from './conflictMatrix.ts';
import type { RoomUtilizationHeatmapResult } from './roomUtilizationHeatmap.ts';
import type { ConflictItem, DayOfWeek } from './types.ts';

export interface ExportTableDataset {
  sheetName: string;
  headers: string[];
  rows: Array<Array<string | number>>;
}

export interface ExportGridEntry {
  dayOfWeek: string;
  slotNumber: number;
  durationSlots?: number;
  subjectCode: string;
  subjectName: string;
  facultyName: string;
  classroomCode?: string;
  laboratoryCode?: string;
  entryType: string;
  sectionName?: string;
}

export interface ExportGridSlot {
  slotNumber: number;
  label: string;
  isBreak: boolean;
  breakName?: string | null;
}

const DAY_ORDER: DayOfWeek[] = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

const DAY_LABELS: Record<DayOfWeek, string> = {
  MON: 'Monday',
  TUE: 'Tuesday',
  WED: 'Wednesday',
  THU: 'Thursday',
  FRI: 'Friday',
  SAT: 'Saturday',
};

export function sanitizeExportFilename(baseName: string, extension: 'pdf' | 'xlsx' | 'csv'): string {
  const clean = baseName
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return `${clean || 'smarttime_export'}.${extension}`;
}

export function toCsvString(
  headers: string[],
  rows: Array<Array<string | number | boolean | null | undefined>>,
  includeBom = true,
): string {
  const escapeCell = (val: string | number | boolean | null | undefined): string => {
    const raw = String(val ?? '');
    if (/[",\r\n]/.test(raw)) {
      return `"${raw.replace(/"/g, '""')}"`;
    }
    return raw;
  };

  const lines = [headers, ...rows].map((row) => row.map(escapeCell).join(','));
  const body = lines.join('\r\n');
  return includeBom ? `\uFEFF${body}` : body;
}

export function buildTimetableMatrixDataset(
  slots: ExportGridSlot[],
  entries: ExportGridEntry[],
  workingDays: DayOfWeek[] = ['MON', 'TUE', 'WED', 'THU', 'FRI'],
): ExportTableDataset {
  const headers = ['Time Slot', ...workingDays.map((d) => DAY_LABELS[d] ?? d)];
  const rows: Array<Array<string | number>> = slots.map((slot) => {
    if (slot.isBreak) {
      const breakLabel = slot.breakName || 'Scheduled Recess';
      return [slot.label, ...workingDays.map(() => breakLabel)];
    }

    const row: Array<string | number> = [`Slot ${slot.slotNumber} (${slot.label})`];
    for (const day of workingDays) {
      const matched = entries.filter(
        (e) =>
          e.dayOfWeek === day &&
          e.slotNumber <= slot.slotNumber &&
          e.slotNumber + (e.durationSlots || 1) - 1 >= slot.slotNumber,
      );
      if (matched.length === 0) {
        row.push('—');
      } else {
        row.push(
          matched
            .map((m) => {
              const room = m.laboratoryCode || m.classroomCode || 'Campus';
              const sec = m.sectionName ? ` (${m.sectionName})` : '';
              const fac = m.facultyName || m.subjectName;
              return `${m.subjectCode}${sec} | ${fac} | ${room}`.trim();
            })
            .join('\n'),
        );
      }
    }
    return row;
  });

  return {
    sheetName: 'Weekly Grid',
    headers,
    rows,
  };
}

export function buildTimetableSessionDataset(
  slots: ExportGridSlot[],
  entries: ExportGridEntry[],
): ExportTableDataset {
  const slotMap = new Map(slots.map((s) => [s.slotNumber, s]));
  const dayRank = new Map(DAY_ORDER.map((d, idx) => [d, idx]));

  const sorted = [...entries].sort(
    (a, b) =>
      (dayRank.get(a.dayOfWeek as DayOfWeek) ?? 99) -
        (dayRank.get(b.dayOfWeek as DayOfWeek) ?? 99) ||
      a.slotNumber - b.slotNumber ||
      a.subjectCode.localeCompare(b.subjectCode),
  );

  const headers = [
    'Day',
    'Slot',
    'Time Window',
    'Duration (hrs)',
    'Subject Code',
    'Subject Name',
    'Session Type',
    'Faculty',
    'Room / Lab',
    'Section',
  ];

  const rows = sorted.map((e) => [
    DAY_LABELS[e.dayOfWeek as DayOfWeek] ?? e.dayOfWeek,
    e.slotNumber,
    slotMap.get(e.slotNumber)?.label ?? `Slot ${e.slotNumber}`,
    e.durationSlots || 1,
    e.subjectCode,
    e.subjectName,
    e.entryType,
    e.facultyName,
    e.laboratoryCode || e.classroomCode || '',
    e.sectionName || '',
  ]);

  return {
    sheetName: 'Session Ledger',
    headers,
    rows,
  };
}

export function buildTimetableConflictDataset(conflicts: ConflictItem[]): ExportTableDataset {
  return {
    sheetName: 'Conflicts',
    headers: ['Conflict Code', 'Severity', 'Day', 'Slot', 'Details'],
    rows: conflicts.map((c) => [
      c.code.replace(/_/g, ' '),
      c.severity,
      c.dayOfWeek ? DAY_LABELS[c.dayOfWeek] ?? c.dayOfWeek : '—',
      c.slotNumber ?? '—',
      c.message,
    ]),
  };
}

function formatViolationType(type: MatrixViolation['type']): string {
  if (type === 'FACULTY_DOUBLE_BOOKING') return 'Faculty Double-Booking';
  if (type === 'CLASSROOM_OVERLAP') return 'Classroom Overlap';
  return 'Laboratory Overlap';
}

export interface ConflictReportDatasetBundle {
  summaryDataset: ExportTableDataset;
  violationsDataset: ExportTableDataset;
  resourcesDataset: ExportTableDataset;
}

export function buildConflictReportDatasets(params: {
  summary: InstitutionalConflictMatrixResult['summary'];
  violations: MatrixViolation[];
  facultyRows: ResourceMatrixRow[];
  roomRows: ResourceMatrixRow[];
  scopeLabel: string;
  scannedAt: string;
}): ConflictReportDatasetBundle {
  const { summary, violations, facultyRows, roomRows, scopeLabel, scannedAt } = params;

  const summaryDataset: ExportTableDataset = {
    sheetName: 'Conflict Summary',
    headers: ['Audit Metric', 'Value', 'Notes'],
    rows: [
      ['Scan Scope', scopeLabel, 'Active institutional filter'],
      ['Scan Timestamp', scannedAt, 'ISO / local audit timestamp'],
      ['Total Active Violations', summary.totalViolations, 'Faculty + Room/Lab collisions'],
      ['Faculty Double-Bookings', summary.facultyDoubleBookings, 'Concurrent faculty assignments'],
      ['Room & Lab Overlaps', summary.roomOverlaps, 'Combined physical space collisions'],
      ['Classroom Overlaps', summary.classroomOverlaps, 'Concurrent lecture room bookings'],
      ['Laboratory Overlaps', summary.laboratoryOverlaps, 'Concurrent laboratory bookings'],
      ['Timetable Versions Scanned', summary.versionsScanned, 'Active versions analyzed'],
      ['Sections Scanned', summary.sectionsScanned, 'Distinct academic sections'],
      ['Affected Sections', summary.affectedSectionsCount, 'Sections with >= 1 collision'],
      ['Institutional Slot Integrity %', `${summary.cleanSlotsPct}%`, 'Percentage of clean slots'],
    ],
  };

  const violationsDataset: ExportTableDataset = {
    sheetName: 'Violation Ledger',
    headers: [
      'Violation ID',
      'Violation Type',
      'Day',
      'Slot',
      'Time Window',
      'Resource Code',
      'Resource Name',
      'Resource Kind',
      'Concurrent Allocations',
      'Affected Sections & Subjects',
    ],
    rows: violations.map((v) => {
      const resourceKind =
        v.type === 'FACULTY_DOUBLE_BOOKING'
          ? 'FACULTY'
          : v.type === 'CLASSROOM_OVERLAP'
            ? 'CLASSROOM'
            : 'LABORATORY';
      return [
        v.id,
        formatViolationType(v.type),
        DAY_LABELS[v.dayOfWeek] ?? v.dayOfWeek,
        v.slotNumber,
        v.slotLabel,
        v.resourceCode,
        v.resourceName,
        resourceKind,
        v.allocations.length,
        v.allocations
          .map(
            (a) =>
              `${a.sectionName} (${a.departmentCode}) - ${a.subjectCode} - ${a.facultyName || 'Staff'} [${a.roomLabel}]`,
          )
          .join(' | '),
      ];
    }),
  };

  const allResources = [...facultyRows, ...roomRows];
  const resourcesDataset: ExportTableDataset = {
    sheetName: 'Resource Matrix',
    headers: [
      'Resource Kind',
      'Code',
      'Name',
      'Department',
      'Weekly Assigned Slots',
      'Detected Conflicts',
      'Compliance Status',
    ],
    rows: allResources.map((r) => [
      r.resourceKind,
      r.resourceCode,
      r.resourceName,
      r.departmentCode,
      r.totalAssignedSlots,
      r.conflictCount,
      r.conflictCount > 0 ? 'CONFLICT DETECTED' : 'CLEAN',
    ]),
  };

  return {
    summaryDataset,
    violationsDataset,
    resourcesDataset,
  };
}

export interface AnalyticsExportInput {
  facultyWorkload: Array<{
    name: string;
    employeeCode: string;
    assignedHours: number;
    maxWeeklyHours: number;
    utilizationPct: number;
  }>;
  classroomUtilization: Array<{
    roomNumber: string;
    building: string;
    capacity: number;
    usedHours: number;
    availableHours: number;
    utilizationPct: number;
  }>;
  labUtilization: Array<{
    labCode: string;
    name: string;
    capacity: number;
    usedHours: number;
    availableHours: number;
    utilizationPct: number;
  }>;
  deptComparison: Array<{
    department: string;
    versions: number;
    avgQuality: number;
    published: number;
  }>;
  roomHeatmap?: RoomUtilizationHeatmapResult;
}

export function buildAnalyticsReportDatasets(data: AnalyticsExportInput): ExportTableDataset[] {
  const sheets: ExportTableDataset[] = [
    {
      sheetName: 'Faculty Workload',
      headers: ['Faculty Name', 'Employee Code', 'Assigned Hours', 'Max Weekly Hours', 'Utilization %'],
      rows: data.facultyWorkload.map((f) => [
        f.name,
        f.employeeCode,
        f.assignedHours,
        f.maxWeeklyHours,
        `${f.utilizationPct}%`,
      ]),
    },
    {
      sheetName: 'Classroom Utilization',
      headers: ['Room Number', 'Building', 'Capacity', 'Used Hours', 'Available Hours', 'Utilization %'],
      rows: data.classroomUtilization.map((r) => [
        r.roomNumber,
        r.building,
        r.capacity,
        r.usedHours,
        r.availableHours,
        `${r.utilizationPct}%`,
      ]),
    },
    {
      sheetName: 'Lab Utilization',
      headers: ['Lab Code', 'Laboratory Name', 'Capacity', 'Used Hours', 'Available Hours', 'Utilization %'],
      rows: data.labUtilization.map((l) => [
        l.labCode,
        l.name,
        l.capacity,
        l.usedHours,
        l.availableHours,
        `${l.utilizationPct}%`,
      ]),
    },
    {
      sheetName: 'Department Comparison',
      headers: ['Department', 'Timetable Versions', 'Average Quality Score', 'Published Versions'],
      rows: data.deptComparison.map((d) => [
        d.department,
        d.versions,
        d.avgQuality,
        d.published,
      ]),
    },
  ];

  if (data.roomHeatmap) {
    sheets.push({
      sheetName: 'Hourly Room Occupancy',
      headers: [
        'Building / Laboratory',
        'Category',
        'Avg Occupancy %',
        ...data.roomHeatmap.teachingSlots.map((s) => `Slot ${s.slotNumber} (${s.startTime}-${s.endTime})`),
      ],
      rows: data.roomHeatmap.overviewRows.map((row) => [
        row.label,
        row.category,
        `${row.overallPct}%`,
        ...data.roomHeatmap!.teachingSlots.map(
          (s) => `${row.cells[s.slotNumber]?.weeklyAvgPct ?? 0}%`,
        ),
      ]),
    });
  }

  return sheets;
}
