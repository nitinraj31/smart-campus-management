import test from 'node:test';
import assert from 'node:assert/strict';
import { computeConflictMatrix } from './conflictMatrix.ts';
import type { SchedulerTimeSlot } from './types.ts';

const slots: SchedulerTimeSlot[] = [
  { slotNumber: 1, label: '08:30 - 09:30', startTime: '08:30', endTime: '09:30', isBreak: false, isUndesirable: false },
  { slotNumber: 2, label: '09:30 - 10:30', startTime: '09:30', endTime: '10:30', isBreak: false, isUndesirable: false },
  { slotNumber: 3, label: '10:30 - 11:30', startTime: '10:30', endTime: '11:30', isBreak: false, isUndesirable: false },
  { slotNumber: 4, label: '11:30 - 12:30', startTime: '11:30', endTime: '12:30', isBreak: true, breakName: 'Break', isUndesirable: false },
];

test('detects faculty double-booking and room overlap across concurrent sections including multi-slot lab blocks', () => {
  const result = computeConflictMatrix({
    workingDays: ['MON', 'TUE'],
    timeSlots: slots,
    sectionsScanned: 2,
    versionsScanned: 2,
    facultyList: [
      { id: 1, employeeCode: 'FAC-1', fullName: 'Dr. Ananya Sharma', departmentCode: 'CSE' },
      { id: 2, employeeCode: 'FAC-2', fullName: 'Prof. Vikram Menon', departmentCode: 'CSE' },
    ],
    classroomsList: [
      { id: 10, roomNumber: 'A-201', building: 'Block A', departmentCode: 'CSE', isShared: false },
    ],
    laboratoriesList: [
      { id: 20, labCode: 'CSE-CL1', name: 'Systems Lab', departmentCode: 'CSE', isShared: true },
    ],
    entries: [
      // Section 1: Lab block spanning MON slots 1 and 2 in CSE-CL1 with Dr. Ananya Sharma
      {
        versionId: 101,
        versionTitle: 'CSE-3A',
        versionNumber: 1,
        versionStatus: 'PUBLISHED',
        departmentId: 1,
        departmentCode: 'CSE',
        departmentName: 'Computer Science',
        sectionId: 1,
        sectionName: 'CSE-3A',
        dayOfWeek: 'MON',
        slotNumber: 1,
        durationSlots: 2,
        entryType: 'PRACTICAL',
        subjectCode: 'CS301L',
        subjectName: 'OS Lab',
        facultyId: 1,
        facultyName: 'Dr. Ananya Sharma',
        classroomId: null,
        classroomCode: '',
        laboratoryId: 20,
        laboratoryCode: 'CSE-CL1',
      },
      // Section 2: Theory lecture at MON slot 2 colliding on faculty 1 AND lab overlap at MON slot 2
      {
        versionId: 102,
        versionTitle: 'ECE-3A',
        versionNumber: 1,
        versionStatus: 'DRAFT',
        departmentId: 2,
        departmentCode: 'ECE',
        departmentName: 'Electronics',
        sectionId: 2,
        sectionName: 'ECE-3A',
        dayOfWeek: 'MON',
        slotNumber: 2,
        durationSlots: 1,
        entryType: 'PRACTICAL',
        subjectCode: 'EC301L',
        subjectName: 'Embedded Lab',
        facultyId: 1,
        facultyName: 'Dr. Ananya Sharma',
        classroomId: null,
        classroomCode: '',
        laboratoryId: 20,
        laboratoryCode: 'CSE-CL1',
      },
      // Two different sections using classroom A-201 simultaneously on TUE slot 1
      {
        versionId: 101,
        versionTitle: 'CSE-3A',
        versionNumber: 1,
        versionStatus: 'PUBLISHED',
        departmentId: 1,
        departmentCode: 'CSE',
        departmentName: 'Computer Science',
        sectionId: 1,
        sectionName: 'CSE-3A',
        dayOfWeek: 'TUE',
        slotNumber: 1,
        durationSlots: 1,
        entryType: 'THEORY',
        subjectCode: 'CS302',
        subjectName: 'Algorithms',
        facultyId: 2,
        facultyName: 'Prof. Vikram Menon',
        classroomId: 10,
        classroomCode: 'A-201',
        laboratoryId: null,
        laboratoryCode: '',
      },
      {
        versionId: 102,
        versionTitle: 'ECE-3A',
        versionNumber: 1,
        versionStatus: 'DRAFT',
        departmentId: 2,
        departmentCode: 'ECE',
        departmentName: 'Electronics',
        sectionId: 2,
        sectionName: 'ECE-3A',
        dayOfWeek: 'TUE',
        slotNumber: 1,
        durationSlots: 1,
        entryType: 'THEORY',
        subjectCode: 'EC302',
        subjectName: 'Signals',
        facultyId: 1,
        facultyName: 'Dr. Ananya Sharma',
        classroomId: 10,
        classroomCode: 'A-201',
        laboratoryId: null,
        laboratoryCode: '',
      },
    ],
  });

  assert.equal(result.summary.facultyDoubleBookings, 1);
  assert.equal(result.summary.laboratoryOverlaps, 1);
  assert.equal(result.summary.classroomOverlaps, 1);
  assert.equal(result.summary.roomOverlaps, 2);
  assert.equal(result.summary.totalViolations, 3);
  assert.equal(result.summary.affectedSectionsCount, 2);

  const monSlot2 = result.slotCells.find((c) => c.dayOfWeek === 'MON' && c.slotNumber === 2);
  assert.ok(monSlot2);
  assert.equal(monSlot2.facultyDoubleBookings.length, 1);
  assert.equal(monSlot2.roomOverlaps.length, 1);

  const fac1Row = result.facultyRows.find((r) => r.resourceId === 1);
  assert.ok(fac1Row);
  assert.equal(fac1Row.conflictCount, 1);
  assert.equal(fac1Row.cells['MON:2'].hasConflict, true);
  assert.equal(fac1Row.cells['MON:2'].count, 2);
});

test('reports zero violations when schedules are completely conflict-free', () => {
  const result = computeConflictMatrix({
    workingDays: ['MON', 'TUE'],
    timeSlots: slots,
    sectionsScanned: 2,
    versionsScanned: 2,
    facultyList: [
      { id: 1, employeeCode: 'FAC-1', fullName: 'Dr. Ananya Sharma', departmentCode: 'CSE' },
    ],
    classroomsList: [
      { id: 10, roomNumber: 'A-201', building: 'Block A', departmentCode: 'CSE', isShared: false },
    ],
    laboratoriesList: [],
    entries: [
      {
        versionId: 101,
        versionTitle: 'CSE-3A',
        versionNumber: 1,
        versionStatus: 'PUBLISHED',
        departmentId: 1,
        departmentCode: 'CSE',
        departmentName: 'Computer Science',
        sectionId: 1,
        sectionName: 'CSE-3A',
        dayOfWeek: 'MON',
        slotNumber: 1,
        durationSlots: 1,
        entryType: 'THEORY',
        subjectCode: 'CS301',
        subjectName: 'OS',
        facultyId: 1,
        facultyName: 'Dr. Ananya Sharma',
        classroomId: 10,
        classroomCode: 'A-201',
        laboratoryId: null,
        laboratoryCode: '',
      },
    ],
  });

  assert.equal(result.summary.totalViolations, 0);
  assert.equal(result.summary.cleanSlotsPct, 100);
  assert.equal(result.violations.length, 0);
});
