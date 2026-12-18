import assert from 'node:assert/strict';
import test from 'node:test';
import {
  findRescheduleSlots,
  rankSubstituteCandidates,
} from './substitutionEngine.ts';

const baseTarget = {
  timetableVersionId: 1,
  sectionId: 10,
  sectionName: 'CSE-3A',
  departmentId: 1,
  studentCount: 58,
  dayOfWeek: 'MON' as const,
  slotNumber: 2,
  durationSlots: 1,
  subjectId: 101,
  subjectCode: 'CS301',
  subjectName: 'Data Structures',
  entryType: 'THEORY' as const,
  originalFacultyId: 1,
  classroomId: 201,
  laboratoryId: null,
};

test('rankSubstituteCandidates prioritizes conflict-free subject specialists over busy or external-dept faculty', () => {
  const ranked = rankSubstituteCandidates({
    targetEntry: baseTarget,
    effectiveDate: '2026-12-21',
    facultyList: [
      {
        id: 1,
        employeeCode: 'FAC01',
        fullName: 'Dr. Ananya Sharma',
        designation: 'Professor',
        departmentId: 1,
        departmentCode: 'CSE',
        maxWeeklyHours: 16,
        maxDailyHours: 4,
        specialization: 'Algorithms',
      },
      {
        id: 2,
        employeeCode: 'FAC02',
        fullName: 'Prof. Rajesh Nair',
        designation: 'Assoc. Professor',
        departmentId: 1,
        departmentCode: 'CSE',
        maxWeeklyHours: 16,
        maxDailyHours: 4,
        specialization: 'Systems',
      },
      {
        id: 3,
        employeeCode: 'FAC03',
        fullName: 'Prof. Vikram Menon',
        designation: 'Assistant Professor',
        departmentId: 1,
        departmentCode: 'CSE',
        maxWeeklyHours: 16,
        maxDailyHours: 4,
        specialization: 'ML',
      },
      {
        id: 4,
        employeeCode: 'FAC04',
        fullName: 'Prof. Meera Iyer',
        designation: 'Professor',
        departmentId: 2,
        departmentCode: 'ECE',
        maxWeeklyHours: 16,
        maxDailyHours: 4,
        specialization: 'DSP',
      },
    ],
    facultySubjectMappings: [{ facultyId: 2, subjectId: 101 }],
    facultyAvailability: [
      { facultyId: 4, dayOfWeek: 'MON', slotNumber: 2, isAvailable: false },
    ],
    allActiveEntries: [
      // Prof. Vikram Menon is already teaching CSE-3B at MON Slot 2
      {
        timetableVersionId: 2,
        sectionId: 11,
        sectionName: 'CSE-3B',
        dayOfWeek: 'MON',
        slotNumber: 2,
        durationSlots: 1,
        facultyId: 3,
        classroomId: 202,
        laboratoryId: null,
      },
    ],
    approvedAdjustmentsOnDate: [],
  });

  // Original faculty excluded -> 3 candidates returned
  assert.equal(ranked.length, 3);
  assert.equal(ranked[0].facultyId, 2);
  assert.equal(ranked[0].isConflictFree, true);
  assert.equal(ranked[0].score, 100);
  assert.equal(ranked[1].isConflictFree, false);
  assert.match(ranked[1].conflictReason ?? '', /Teaching CSE-3B/);
  assert.equal(ranked[2].isConflictFree, false);
  assert.match(ranked[2].conflictReason ?? '', /unavailable/i);
});

test('findRescheduleSlots skips occupied slots and breaks and recommends valid room', () => {
  const slots = findRescheduleSlots({
    targetEntry: baseTarget,
    effectiveDate: '2026-12-21',
    workingDays: ['MON', 'TUE'],
    timeSlots: [
      { slotNumber: 1, label: '08:30-09:30', isBreak: false, isUndesirable: false },
      { slotNumber: 2, label: '09:30-10:30', isBreak: false, isUndesirable: false },
      { slotNumber: 3, label: '10:30-11:00', isBreak: true, isUndesirable: false },
      { slotNumber: 4, label: '11:00-12:00', isBreak: false, isUndesirable: true },
    ],
    classrooms: [
      { id: 201, code: 'A-201', name: 'A-201', capacity: 64, isLab: false, departmentId: 1, isShared: false },
      { id: 299, code: 'S-101', name: 'Small', capacity: 40, isLab: false, departmentId: 1, isShared: false },
    ],
    laboratories: [],
    facultyAvailability: [
      { facultyId: 1, dayOfWeek: 'MON', slotNumber: 1, isAvailable: false },
    ],
    allActiveEntries: [
      // Section CSE-3A busy on TUE Slot 1
      {
        timetableVersionId: 1,
        sectionId: 10,
        sectionName: 'CSE-3A',
        dayOfWeek: 'TUE',
        slotNumber: 1,
        durationSlots: 1,
        facultyId: 2,
        classroomId: 201,
        laboratoryId: null,
      },
    ],
    approvedAdjustmentsOnDate: [],
  });

  // MON 1 unavailable, MON 2 is current, Slot 3 is break, TUE 1 section busy -> TUE 2, MON 4, TUE 4 remain
  assert.ok(slots.length >= 1);
  assert.equal(slots[0].dayOfWeek, 'TUE');
  assert.equal(slots[0].slotNumber, 2);
  assert.equal(slots[0].roomCode, 'A-201');
  assert.ok(slots.every((s) => s.roomCapacity >= 58));
});
