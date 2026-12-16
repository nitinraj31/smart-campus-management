import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildRoomUtilizationHeatmap,
  selectLatestActiveVersionIds,
} from './roomUtilizationHeatmap.ts';
import type { SchedulerTimeSlot } from './types.ts';

const SLOTS: SchedulerTimeSlot[] = [
  { slotNumber: 1, label: '08:30 - 09:30', startTime: '08:30', endTime: '09:30', isBreak: false, isUndesirable: true },
  { slotNumber: 2, label: '09:30 - 10:30', startTime: '09:30', endTime: '10:30', isBreak: false, isUndesirable: false },
  { slotNumber: 3, label: '10:30 - 10:45', startTime: '10:30', endTime: '10:45', isBreak: true, breakName: 'Break', isUndesirable: false },
  { slotNumber: 4, label: '10:45 - 11:45', startTime: '10:45', endTime: '11:45', isBreak: false, isUndesirable: false },
];

test('selectLatestActiveVersionIds excludes REJECTED/SUPERSEDED and keeps highest version per section', () => {
  const ids = selectLatestActiveVersionIds([
    { id: 1, sectionId: 10, versionNumber: 1, status: 'PUBLISHED' },
    { id: 2, sectionId: 10, versionNumber: 2, status: 'DRAFT' },
    { id: 3, sectionId: 20, versionNumber: 1, status: 'REJECTED' },
    { id: 4, sectionId: 30, versionNumber: 1, status: 'FORWARDED_TO_DEAN' },
  ]);
  assert.equal(ids.has(2), true);
  assert.equal(ids.has(1), false);
  assert.equal(ids.has(3), false);
  assert.equal(ids.has(4), true);
});

test('buildRoomUtilizationHeatmap computes hourly occupancy rates across campus buildings and laboratories including multi-slot labs', () => {
  const result = buildRoomUtilizationHeatmap({
    workingDays: ['MON', 'TUE'],
    timeSlots: SLOTS,
    classrooms: [
      { id: 1, roomNumber: 'A-201', building: 'Academic Block A', capacity: 64, roomType: 'LECTURE_HALL', isShared: false },
      { id: 2, roomNumber: 'A-202', building: 'Academic Block A', capacity: 64, roomType: 'LECTURE_HALL', isShared: false },
      { id: 3, roomNumber: 'B-101', building: 'Academic Block B', capacity: 60, roomType: 'LECTURE_HALL', isShared: false },
    ],
    laboratories: [
      { id: 10, labCode: 'CSE-CL1', name: 'Systems Lab', building: 'Academic Block A', capacity: 60, labType: 'COMPUTING', isShared: false },
    ],
    entries: [
      // Academic Block A has 2 classrooms + 1 lab = 3 units.
      // MON Slot 1: A-201 booked, CSE-CL1 booked for 2 slots (Slot 1 & Slot 2)
      {
        timetableVersionId: 1,
        sectionName: 'CSE-3A',
        departmentCode: 'CSE',
        dayOfWeek: 'MON',
        slotNumber: 1,
        durationSlots: 1,
        classroomId: 1,
        laboratoryId: null,
        subjectCode: 'CS301',
        subjectName: 'OS',
        facultyName: 'Prof. Nair',
        entryType: 'THEORY',
      },
      {
        timetableVersionId: 1,
        sectionName: 'CSE-3B',
        departmentCode: 'CSE',
        dayOfWeek: 'MON',
        slotNumber: 1,
        durationSlots: 2,
        classroomId: null,
        laboratoryId: 10,
        subjectCode: 'CS302L',
        subjectName: 'OS Lab',
        facultyName: 'Dr. Sharma',
        entryType: 'PRACTICAL',
      },
      // TUE Slot 2: A-202 booked
      {
        timetableVersionId: 2,
        sectionName: 'CSE-5A',
        departmentCode: 'CSE',
        dayOfWeek: 'TUE',
        slotNumber: 2,
        durationSlots: 1,
        classroomId: 2,
        laboratoryId: null,
        subjectCode: 'CS501',
        subjectName: 'AI',
        facultyName: 'Prof. Menon',
        entryType: 'THEORY',
      },
    ],
  });

  // Break slot excluded -> 3 teaching slots
  assert.equal(result.teachingSlots.length, 3);

  const blockA = result.overviewRows.find((r) => r.id === 'BLDG:Academic Block A')!;
  assert.ok(blockA);
  assert.equal(blockA.unitCount, 3);
  // MON Slot 1: 2 of 3 units occupied = 67%
  assert.equal(blockA.cells[1].byDay.MON.pct, 67);
  // TUE Slot 1: 0 of 3 = 0% -> weeklyAvgPct = 2 / 6 = 33%
  assert.equal(blockA.cells[1].weeklyAvgPct, 33);

  // Laboratory row: CSE-CL1 occupied MON Slot 1 & Slot 2 (100% on MON, 0% on TUE -> 50% weekly avg)
  const labRow = result.overviewRows.find((r) => r.id === 'LAB:10')!;
  assert.ok(labRow);
  assert.equal(labRow.cells[1].byDay.MON.pct, 100);
  assert.equal(labRow.cells[2].byDay.MON.pct, 100);
  assert.equal(labRow.cells[2].weeklyAvgPct, 50);
  assert.equal(labRow.cells[4].weeklyAvgPct, 0);

  // Peak hour across campus should be Slot 1 or Slot 2 (both have 2 unit-days out of 8)
  assert.ok(result.summary.peakSlotPct > 0);
  assert.equal(result.summary.totalBuildings, 2);
  assert.equal(result.summary.totalLaboratories, 1);
});
