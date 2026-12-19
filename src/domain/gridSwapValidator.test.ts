import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateSlotSwap, getRoomAvailabilityChips } from './gridSwapValidator';
import type { ScheduleEntryCandidate } from './types';

const SAMPLE_ENTRIES: ScheduleEntryCandidate[] = [
  {
    dayOfWeek: 'MON',
    slotNumber: 1,
    durationSlots: 1,
    subjectId: 1,
    subjectCode: 'CS301',
    subjectName: 'DSA',
    facultyId: 10,
    facultyName: 'Prof. Nair',
    classroomId: 100,
    classroomCode: 'A-201',
    laboratoryId: null,
    entryType: 'THEORY',
  },
  {
    dayOfWeek: 'TUE',
    slotNumber: 2,
    durationSlots: 1,
    subjectId: 2,
    subjectCode: 'CS302',
    subjectName: 'OS',
    facultyId: 11,
    facultyName: 'Dr. Sharma',
    classroomId: 101,
    classroomCode: 'A-202',
    laboratoryId: null,
    entryType: 'THEORY',
  },
];

test('evaluateSlotSwap flags cross-section faculty clash and permits safe empty move', () => {
  const blockedMove = evaluateSlotSwap({
    entries: SAMPLE_ENTRIES,
    dragIndex: 0,
    targetDay: 'WED',
    targetSlot: 3,
    externalBusyFaculty: [
      { resourceId: 10, dayOfWeek: 'WED', slotNumber: 3, source: 'CSE-3B' },
    ],
  });
  assert.equal(blockedMove.safe, false);
  assert.equal(blockedMove.severity, 'WARNING');
  assert.match(blockedMove.reason, /CSE-3B/);

  const safeMove = evaluateSlotSwap({
    entries: SAMPLE_ENTRIES,
    dragIndex: 0,
    targetDay: 'THU',
    targetSlot: 4,
    externalBusyFaculty: [
      { resourceId: 10, dayOfWeek: 'WED', slotNumber: 3, source: 'CSE-3B' },
    ],
  });
  assert.equal(safeMove.safe, true);
  assert.equal(safeMove.severity, 'SAFE');
});

test('getRoomAvailabilityChips marks busy external rooms and undersized capacity accurately', () => {
  const { classroomChips } = getRoomAvailabilityChips({
    classrooms: [
      { id: 100, roomNumber: 'A-201', capacity: 64 },
      { id: 101, roomNumber: 'A-202', capacity: 50 },
    ],
    laboratories: [],
    entries: SAMPLE_ENTRIES,
    excludeEntryIndex: null,
    targetDay: 'MON',
    targetSlot: 1,
    durationSlots: 1,
    studentCount: 60,
    externalBusyRooms: [
      { resourceId: 101, dayOfWeek: 'MON', slotNumber: 1, source: 'ECE-3A' },
    ],
  });

  const a201 = classroomChips.find((c) => c.code === 'A-201')!;
  const a202 = classroomChips.find((c) => c.code === 'A-202')!;

  assert.equal(a201.isFreeInSection, false);
  assert.equal(a201.fitsCapacity, true);
  assert.equal(a202.isFreeInstitutionWide, false);
  assert.equal(a202.conflictSource, 'ECE-3A');
  assert.equal(a202.fitsCapacity, false);
});
