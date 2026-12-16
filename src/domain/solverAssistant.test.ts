import assert from 'node:assert/strict';
import test from 'node:test';
import { solveAndRepairTimetable } from './solverAssistant.ts';
import type { ScheduleEntryCandidate, SchedulerContext } from './types.ts';

function createContext(): SchedulerContext {
  return {
    workingDays: ['MON', 'TUE', 'WED'],
    timeSlots: [
      { slotNumber: 1, label: '08:30 - 09:30', startTime: '08:30', endTime: '09:30', isBreak: false, isUndesirable: true },
      { slotNumber: 2, label: '09:30 - 10:30', startTime: '09:30', endTime: '10:30', isBreak: false, isUndesirable: false },
      { slotNumber: 3, label: '10:30 - 11:30', startTime: '10:30', endTime: '11:30', isBreak: false, isUndesirable: false },
      { slotNumber: 4, label: '11:30 - 12:30', startTime: '11:30', endTime: '12:30', isBreak: false, isUndesirable: false },
    ],
    sectionId: 1,
    sectionName: 'CSE-3A',
    studentCount: 64,
    subjects: [
      {
        id: 101,
        code: 'CS301',
        name: 'Operating Systems',
        category: 'CORE',
        subjectType: 'THEORY',
        lectureHoursPerWeek: 1,
        practicalHoursPerWeek: 0,
        practicalBlockDuration: 2,
      },
      {
        id: 102,
        code: 'CS302',
        name: 'Algorithms',
        category: 'CORE',
        subjectType: 'THEORY',
        lectureHoursPerWeek: 1,
        practicalHoursPerWeek: 0,
        practicalBlockDuration: 2,
      },
    ],
    facultyAssignments: [
      {
        facultyId: 10,
        facultyName: 'Dr. Ananya Sharma',
        subjectId: 101,
        maxWeeklyHours: 16,
        maxDailyHours: 4,
        unavailableSlots: [{ dayOfWeek: 'MON', slotNumber: 2 }],
        externalBusySlots: [{ dayOfWeek: 'MON', slotNumber: 3, source: 'CSE-3B' }],
      },
      {
        facultyId: 11,
        facultyName: 'Prof. Rajesh Nair',
        subjectId: 102,
        maxWeeklyHours: 16,
        maxDailyHours: 4,
        unavailableSlots: [],
        externalBusySlots: [],
      },
    ],
    classrooms: [
      {
        id: 50,
        code: 'D-102',
        name: 'Block D 102',
        capacity: 52, // undersized for 64 students!
        roomType: 'LECTURE_HALL',
        isLab: false,
        externalBusySlots: [],
      },
      {
        id: 51,
        code: 'A-202',
        name: 'Block A 202',
        capacity: 68, // sufficient capacity
        roomType: 'LECTURE_HALL',
        isLab: false,
        externalBusySlots: [],
      },
    ],
    laboratories: [],
    fixedEvents: [],
  };
}

test('solveAndRepairTimetable automatically resolves undersized room capacity clash and faculty bottleneck', () => {
  const ctx = createContext();
  const brokenEntries: ScheduleEntryCandidate[] = [
    // Faculty unavailable on MON Slot 2 AND room D-102 undersized (52 < 64)
    {
      dayOfWeek: 'MON',
      slotNumber: 2,
      durationSlots: 1,
      subjectId: 101,
      subjectCode: 'CS301',
      subjectName: 'Operating Systems',
      facultyId: 10,
      facultyName: 'Dr. Ananya Sharma',
      classroomId: 50,
      classroomCode: 'D-102',
      laboratoryId: null,
      entryType: 'THEORY',
    },
    // Undersized room D-102 (52 < 64) on TUE Slot 2
    {
      dayOfWeek: 'TUE',
      slotNumber: 2,
      durationSlots: 1,
      subjectId: 102,
      subjectCode: 'CS302',
      subjectName: 'Algorithms',
      facultyId: 11,
      facultyName: 'Prof. Rajesh Nair',
      classroomId: 50,
      classroomCode: 'D-102',
      laboratoryId: null,
      entryType: 'THEORY',
    },
  ];

  const result = solveAndRepairTimetable(brokenEntries, ctx);

  assert.ok(result.stats.beforeHardConflicts >= 3);
  assert.equal(result.stats.afterHardConflicts, 0);
  assert.ok(result.stats.afterScore > result.stats.beforeScore);
  assert.ok(result.stats.roomClashesDetected >= 2);
  assert.equal(result.stats.roomClashesResolved, result.stats.roomClashesDetected);
  assert.ok(result.stats.facultyBottlenecksDetected >= 1);
  assert.equal(result.stats.facultyBottlenecksResolved, result.stats.facultyBottlenecksDetected);
  assert.ok(result.repairActions.length >= 2);

  // Verify repaired entries all use A-202 (capacity 68) and moved CS301 off MON Slot 2/3
  for (const e of result.resolvedEntries) {
    assert.equal(e.classroomId, 51);
  }
  const cs301 = result.resolvedEntries.find((e) => e.subjectCode === 'CS301')!;
  assert.ok(!(cs301.dayOfWeek === 'MON' && (cs301.slotNumber === 2 || cs301.slotNumber === 3)));
});
