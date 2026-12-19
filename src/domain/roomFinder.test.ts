import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateLiveRoomAvailability,
  isoDateToWeekday,
  type RoomDirectoryItem,
} from './roomFinder.ts';

const ROOMS: RoomDirectoryItem[] = [
  {
    id: 1,
    kind: 'CLASSROOM',
    code: 'A-201',
    name: 'Classroom A-201',
    building: 'Academic Block A',
    floor: 2,
    capacity: 68,
    subType: 'LECTURE_HALL',
    departmentId: 1,
    departmentCode: 'CSE',
    isShared: false,
  },
  {
    id: 2,
    kind: 'CLASSROOM',
    code: 'A-202',
    name: 'Classroom A-202',
    building: 'Academic Block A',
    floor: 2,
    capacity: 64,
    subType: 'LECTURE_HALL',
    departmentId: 1,
    departmentCode: 'CSE',
    isShared: false,
  },
  {
    id: 10,
    kind: 'LABORATORY',
    code: 'CSE-CL1',
    name: 'Systems Lab',
    building: 'Tech Block B',
    floor: 1,
    capacity: 60,
    subType: 'COMPUTING',
    departmentId: 1,
    departmentCode: 'CSE',
    isShared: false,
  },
];

test('isoDateToWeekday maps weekdays accurately and returns null on weekends', () => {
  assert.equal(isoDateToWeekday('2026-12-21'), 'MON');
  assert.equal(isoDateToWeekday('2026-12-25'), 'FRI');
  assert.equal(isoDateToWeekday('2026-12-26'), null);
});

test('evaluateLiveRoomAvailability flags classes, bookings, and freed cancellations properly', () => {
  const results = evaluateLiveRoomAvailability({
    rooms: ROOMS,
    activeEntries: [
      {
        timetableVersionId: 1,
        sectionId: 1,
        sectionName: 'CSE-3A',
        dayOfWeek: 'MON',
        slotNumber: 2,
        durationSlots: 1,
        facultyId: 1,
        classroomId: 1,
        laboratoryId: null,
      },
      {
        timetableVersionId: 2,
        sectionId: 2,
        sectionName: 'CSE-3B',
        dayOfWeek: 'MON',
        slotNumber: 2,
        durationSlots: 2,
        facultyId: 2,
        classroomId: null,
        laboratoryId: 10,
      },
    ],
    approvedAdjustmentsOnDate: [
      {
        id: 99,
        effectiveDate: '2026-12-21',
        adjustmentType: 'CANCELLATION',
        sectionId: 1,
        originalDay: 'MON',
        originalSlot: 2,
        targetDay: null,
        targetSlot: null,
        durationSlots: 1,
        originalFacultyId: 1,
        replacementFacultyId: null,
        targetClassroomId: null,
        targetLaboratoryId: null,
      },
    ],
    bookingsOnDate: [
      {
        id: 50,
        resourceKind: 'CLASSROOM',
        classroomId: 2,
        laboratoryId: null,
        bookingDate: '2026-12-21',
        dayOfWeek: 'MON',
        slotNumber: 2,
        durationSlots: 1,
        purposeTitle: 'AI Research Seminar',
        status: 'APPROVED',
      },
    ],
    date: '2026-12-21',
    dayOfWeek: 'MON',
    slotNumber: 2,
    durationSlots: 1,
  });

  const a201 = results.find((r) => r.code === 'A-201');
  const a202 = results.find((r) => r.code === 'A-202');
  const cl1 = results.find((r) => r.code === 'CSE-CL1');

  assert.equal(a201?.isAvailable, true, 'Cancelled class should free A-201');
  assert.equal(a202?.occupancyStatus, 'BOOKED');
  assert.equal(cl1?.occupancyStatus, 'CLASS_SCHEDULED');

  const freeOnly = evaluateLiveRoomAvailability({
    rooms: ROOMS,
    activeEntries: [],
    approvedAdjustmentsOnDate: [],
    bookingsOnDate: [
      {
        id: 50,
        resourceKind: 'CLASSROOM',
        classroomId: 2,
        laboratoryId: null,
        bookingDate: '2026-12-21',
        dayOfWeek: 'MON',
        slotNumber: 2,
        durationSlots: 1,
        purposeTitle: 'AI Research Seminar',
        status: 'APPROVED',
      },
    ],
    date: '2026-12-21',
    dayOfWeek: 'MON',
    slotNumber: 2,
    minCapacity: 65,
    freeOnly: true,
  });
  assert.equal(freeOnly.length, 1);
  assert.equal(freeOnly[0].code, 'A-201');
});
