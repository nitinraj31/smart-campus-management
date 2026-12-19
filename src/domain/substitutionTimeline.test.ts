import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSubstitutionTimeline,
  type TimelineAdjustmentInput,
  type TimelineSlotInput,
} from './substitutionTimeline';

const TIME_SLOTS: TimelineSlotInput[] = [
  { slotNumber: 1, label: 'Slot 1 (08:30 - 09:30)', startTime: '08:30', endTime: '09:30', isBreak: false },
  { slotNumber: 2, label: 'Slot 2 (09:30 - 10:30)', startTime: '09:30', endTime: '10:30', isBreak: false },
  { slotNumber: 3, label: 'Slot 3 (10:30 - 11:30)', startTime: '10:30', endTime: '11:30', isBreak: false },
  { slotNumber: 4, label: 'Slot 4 (11:30 - 12:30)', startTime: '11:30', endTime: '12:30', isBreak: false },
  { slotNumber: 6, label: 'Slot 6 (13:30 - 14:30)', startTime: '13:30', endTime: '14:30', isBreak: false },
];

const SAMPLE_ADJUSTMENTS: TimelineAdjustmentInput[] = [
  {
    id: 1,
    timetableVersionId: 10,
    sectionName: 'CSE-3A',
    departmentCode: 'CSE',
    adjustmentType: 'SUBSTITUTION',
    effectiveDate: '2026-12-21',
    originalDay: 'MON',
    originalSlot: 2,
    durationSlots: 1,
    subjectCode: 'CS302',
    subjectName: 'Operating Systems',
    originalFacultyName: 'Dr. Ananya Sharma',
    replacementFacultyName: 'Prof. Vikram Menon',
    targetDay: 'MON',
    targetSlot: 2,
    targetRoomLabel: 'A-202',
    reason: 'Conference duty',
    status: 'APPROVED',
    requestedByName: 'Prof. Rajesh Nair',
    reviewedByName: 'Dr. Kavita Rao',
    reviewRemarks: 'Approved',
  },
  {
    id: 2,
    timetableVersionId: 10,
    sectionName: 'CSE-3B',
    departmentCode: 'CSE',
    adjustmentType: 'SUBSTITUTION',
    effectiveDate: '2026-12-19',
    originalDay: 'SAT',
    originalSlot: 4,
    durationSlots: 1,
    subjectCode: 'CS301',
    subjectName: 'Data Structures',
    originalFacultyName: 'Prof. Rajesh Nair',
    replacementFacultyName: 'Dr. Priya Subramanian',
    targetDay: 'SAT',
    targetSlot: 4,
    targetRoomLabel: 'A-201',
    reason: 'NBA audit duty',
    status: 'PENDING_APPROVAL',
    requestedByName: 'Prof. Rajesh Nair',
    reviewedByName: null,
    reviewRemarks: '',
  },
  {
    id: 3,
    timetableVersionId: 10,
    sectionName: 'CSE-5A',
    departmentCode: 'CSE',
    adjustmentType: 'SUBSTITUTION',
    effectiveDate: '2026-12-21',
    originalDay: 'MON',
    originalSlot: 2,
    durationSlots: 1,
    subjectCode: 'CS501',
    subjectName: 'Compiler Design',
    originalFacultyName: 'Dr. Priya Subramanian',
    replacementFacultyName: 'Prof. Vikram Menon',
    targetDay: 'MON',
    targetSlot: 2,
    targetRoomLabel: 'A-301',
    reason: 'Medical leave',
    status: 'PENDING_APPROVAL',
    requestedByName: 'Prof. Rajesh Nair',
    reviewedByName: null,
    reviewRemarks: '',
  },
  {
    id: 4,
    timetableVersionId: 10,
    sectionName: 'CSE-3A',
    departmentCode: 'CSE',
    adjustmentType: 'SUBSTITUTION',
    effectiveDate: '2026-12-22',
    originalDay: 'TUE',
    originalSlot: 1,
    durationSlots: 1,
    subjectCode: 'CS304',
    subjectName: 'Computer Networks',
    originalFacultyName: 'Dr. Priya Subramanian',
    replacementFacultyName: 'Prof. Siddharth Verma',
    targetDay: 'TUE',
    targetSlot: 1,
    targetRoomLabel: 'A-202',
    reason: 'Rejected test',
    status: 'REJECTED',
    requestedByName: 'Prof. Rajesh Nair',
    reviewedByName: 'Dr. Kavita Rao',
    reviewRemarks: 'Conflict',
  },
];

test('buildSubstitutionTimeline sorts chronological dates, filters active statuses, and flags covering overlap', () => {
  const model = buildSubstitutionTimeline({
    adjustments: SAMPLE_ADJUSTMENTS,
    timeSlots: TIME_SLOTS,
    groupBy: 'COVERING_FACULTY',
    statusFilter: 'ACTIVE',
  });

  // REJECTED row excluded from ACTIVE
  assert.equal(model.totalBars, 3);
  assert.deepEqual(
    model.dates.map((d) => d.date),
    ['2026-12-19', '2026-12-21'],
  );

  const vikramRow = model.rows.find((r) => r.facultyName === 'Prof. Vikram Menon');
  assert.ok(vikramRow, 'Covering professor Vikram Menon should appear');
  assert.equal(vikramRow.totalSessions, 2);
  assert.equal(vikramRow.hasConflict, true);
  assert.equal(vikramRow.bars[0].hasSlotOverlap, true);
  assert.equal(vikramRow.bars[0].timeRangeLabel, '09:30–10:30');

  const priyaRow = model.rows.find((r) => r.facultyName === 'Dr. Priya Subramanian');
  assert.ok(priyaRow);
  assert.equal(priyaRow.hasConflict, false);
  assert.equal(priyaRow.pendingCount, 1);
});

test('buildSubstitutionTimeline supports REPLACED_FACULTY perspective and search filtering', () => {
  const model = buildSubstitutionTimeline({
    adjustments: SAMPLE_ADJUSTMENTS,
    timeSlots: TIME_SLOTS,
    groupBy: 'REPLACED_FACULTY',
    statusFilter: 'ALL',
    searchQuery: 'Priya',
  });

  assert.equal(model.totalBars, 3);
  assert.ok(model.rows.some((r) => r.facultyName === 'Dr. Priya Subramanian'));
});
