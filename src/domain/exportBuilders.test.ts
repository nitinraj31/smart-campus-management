import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildConflictReportDatasets,
  buildTimetableMatrixDataset,
  buildTimetableSessionDataset,
  sanitizeExportFilename,
  toCsvString,
} from './exportBuilders.ts';
import type { InstitutionalConflictMatrixResult } from './conflictMatrix.ts';

test('sanitizeExportFilename normalizes titles and attaches expected extension', () => {
  assert.equal(
    sanitizeExportFilename('CSE-3A · Odd Sem 2026-27 (Draft)', 'xlsx'),
    'cse_3a_odd_sem_2026_27_draft.xlsx',
  );
  assert.equal(sanitizeExportFilename('   ', 'pdf'), 'smarttime_export.pdf');
});

test('toCsvString escapes commas, quotes, and newlines with UTF-8 BOM', () => {
  const csv = toCsvString(
    ['Section', 'Notes'],
    [['CSE-3A', 'Lab "A", Floor 2']],
    true,
  );
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes('"Lab ""A"", Floor 2"'));
});

test('buildTimetableMatrixDataset and buildTimetableSessionDataset format grid & multi-slot labs', () => {
  const slots = [
    { slotNumber: 1, label: '08:30 - 09:30', isBreak: false, breakName: null },
    { slotNumber: 2, label: '09:30 - 10:30', isBreak: false, breakName: null },
    { slotNumber: 3, label: '10:30 - 10:45', isBreak: true, breakName: 'Morning Break' },
  ];
  const entries = [
    {
      dayOfWeek: 'TUE',
      slotNumber: 1,
      durationSlots: 2,
      subjectCode: 'CS302L',
      subjectName: 'Algorithms Lab',
      facultyName: 'Dr. Anita Sharma',
      laboratoryCode: 'LAB-CS1',
      entryType: 'PRACTICAL',
      sectionName: 'CSE-3A',
    },
    {
      dayOfWeek: 'MON',
      slotNumber: 1,
      durationSlots: 1,
      subjectCode: 'CS301',
      subjectName: 'Operating Systems',
      facultyName: 'Prof. Rajesh Nair',
      classroomCode: 'C-101',
      entryType: 'THEORY',
      sectionName: 'CSE-3A',
    },
  ];

  const matrix = buildTimetableMatrixDataset(slots, entries, ['MON', 'TUE']);
  assert.deepEqual(matrix.headers, ['Time Slot', 'Monday', 'Tuesday']);
  assert.equal(matrix.rows.length, 3);
  assert.ok(String(matrix.rows[0][1]).includes('CS301'));
  assert.ok(String(matrix.rows[1][2]).includes('CS302L')); // multi-slot continuation
  assert.equal(matrix.rows[2][1], 'Morning Break');

  const sessions = buildTimetableSessionDataset(slots, entries);
  assert.equal(sessions.rows.length, 2);
  assert.equal(sessions.rows[0][0], 'Monday');
  assert.equal(sessions.rows[1][0], 'Tuesday');
  assert.equal(sessions.rows[1][3], 2);
});

test('buildConflictReportDatasets structures summary KPIs, violation ledger, and resource matrix', () => {
  const mockMatrix: InstitutionalConflictMatrixResult = {
    workingDays: ['MON', 'TUE'],
    teachingSlots: [
      {
        slotNumber: 1,
        label: '08:30 - 09:30',
        startTime: '08:30',
        endTime: '09:30',
        isBreak: false,
        isUndesirable: false,
      },
    ],
    summary: {
      totalViolations: 1,
      facultyDoubleBookings: 1,
      roomOverlaps: 0,
      classroomOverlaps: 0,
      laboratoryOverlaps: 0,
      sectionsScanned: 4,
      versionsScanned: 4,
      affectedSectionsCount: 2,
      cleanSlotsPct: 95,
    },
    violations: [
      {
        id: 'FACULTY:10:MON:1',
        type: 'FACULTY_DOUBLE_BOOKING',
        dayOfWeek: 'MON',
        slotNumber: 1,
        slotLabel: '08:30 - 09:30',
        resourceId: 10,
        resourceName: 'Dr. Anita Sharma',
        resourceCode: 'FAC-10',
        allocations: [
          {
            versionId: 1,
            versionTitle: 'CSE-3A',
            versionStatus: 'PUBLISHED',
            sectionId: 1,
            sectionName: 'CSE-3A',
            departmentId: 1,
            departmentCode: 'CSE',
            subjectCode: 'CS301',
            subjectName: 'OS',
            facultyName: 'Dr. Anita Sharma',
            roomLabel: 'C-101',
            entryType: 'THEORY',
          },
          {
            versionId: 2,
            versionTitle: 'CSE-3B',
            versionStatus: 'DRAFT',
            sectionId: 2,
            sectionName: 'CSE-3B',
            departmentId: 1,
            departmentCode: 'CSE',
            subjectCode: 'CS305',
            subjectName: 'DBMS',
            facultyName: 'Dr. Anita Sharma',
            roomLabel: 'C-102',
            entryType: 'THEORY',
          },
        ],
      },
    ],
    slotCells: [],
    facultyRows: [
      {
        resourceKind: 'FACULTY',
        resourceId: 10,
        resourceName: 'Dr. Anita Sharma',
        resourceCode: 'FAC-10',
        departmentCode: 'CSE',
        totalAssignedSlots: 6,
        conflictCount: 1,
        cells: {},
      },
    ],
    roomRows: [],
  };

  const bundle = buildConflictReportDatasets({
    summary: mockMatrix.summary,
    violations: mockMatrix.violations,
    facultyRows: mockMatrix.facultyRows,
    roomRows: mockMatrix.roomRows,
    scopeLabel: 'Latest Active · All Departments',
    scannedAt: '2026-12-16 05:40 AM',
  });

  assert.equal(bundle.summaryDataset.rows[2][1], 1);
  assert.equal(bundle.violationsDataset.rows.length, 1);
  assert.equal(bundle.violationsDataset.rows[0][1], 'Faculty Double-Booking');
  assert.ok(String(bundle.violationsDataset.rows[0][9]).includes('CSE-3A'));
  assert.ok(String(bundle.violationsDataset.rows[0][9]).includes('CSE-3B'));
  assert.equal(bundle.resourcesDataset.rows[0][6], 'CONFLICT DETECTED');
});
