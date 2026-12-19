import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBalancedLeaveCoveragePlan, expandWorkingDates } from './facultyLeave.ts';

test('expandWorkingDates skips weekends accurately', () => {
  const days = expandWorkingDates('2026-12-18', '2026-12-22'); // Fri -> Tue
  assert.deepEqual(
    days.map((d) => d.dayOfWeek),
    ['FRI', 'MON', 'TUE'],
  );
});

test('buildBalancedLeaveCoveragePlan balances cover duties across equally qualified faculty', () => {
  const plan = buildBalancedLeaveCoveragePlan({
    facultyId: 1,
    startDate: '2026-12-21', // Monday
    endDate: '2026-12-21',
    affectedCandidateEntries: [
      {
        timetableVersionId: 10,
        timetableEntryId: 101,
        departmentId: 1,
        sectionId: 1,
        sectionName: 'CSE-3A',
        studentCount: 58,
        dayOfWeek: 'MON',
        slotNumber: 1,
        durationSlots: 1,
        subjectId: 1,
        subjectCode: 'CS301',
        subjectName: 'DSA',
        entryType: 'THEORY',
        facultyId: 1,
        classroomId: 1,
        laboratoryId: null,
        roomLabel: 'A-201',
      },
      {
        timetableVersionId: 10,
        timetableEntryId: 102,
        departmentId: 1,
        sectionId: 1,
        sectionName: 'CSE-3A',
        studentCount: 58,
        dayOfWeek: 'MON',
        slotNumber: 3,
        durationSlots: 1,
        subjectId: 1,
        subjectCode: 'CS301',
        subjectName: 'DSA',
        entryType: 'THEORY',
        facultyId: 1,
        classroomId: 1,
        laboratoryId: null,
        roomLabel: 'A-201',
      },
    ],
    facultyList: [
      {
        id: 1,
        employeeCode: 'F1',
        fullName: 'Dr. Leave',
        designation: 'Prof',
        departmentId: 1,
        departmentCode: 'CSE',
        maxWeeklyHours: 16,
        maxDailyHours: 4,
        specialization: 'DSA',
      },
      {
        id: 2,
        employeeCode: 'F2',
        fullName: 'Prof. Alpha',
        designation: 'Asst Prof',
        departmentId: 1,
        departmentCode: 'CSE',
        maxWeeklyHours: 16,
        maxDailyHours: 4,
        specialization: 'DSA',
      },
      {
        id: 3,
        employeeCode: 'F3',
        fullName: 'Prof. Beta',
        designation: 'Asst Prof',
        departmentId: 1,
        departmentCode: 'CSE',
        maxWeeklyHours: 16,
        maxDailyHours: 4,
        specialization: 'DSA',
      },
    ],
    facultySubjectMappings: [
      { facultyId: 2, subjectId: 1 },
      { facultyId: 3, subjectId: 1 },
    ],
    facultyAvailability: [],
    allActiveEntries: [],
    existingApprovedAdjustments: [],
    existingDutyCounts: { 2: 2, 3: 0 }, // Prof. Alpha already has 2 cover duties
  });

  assert.equal(plan.length, 2);
  // First slot goes to Prof. Beta (0 duties vs 2 duties)
  assert.equal(plan[0].suggestedFacultyId, 3);
  // After Beta takes 1 duty (1 vs 2), second slot still prefers Beta OR Alpha depending on penalty;
  // check that fairness metadata mentions duties
  assert.ok(plan[0].suggestedReason.includes('Fresh duty balance'));
});
