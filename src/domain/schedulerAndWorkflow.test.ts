import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateApprovalTransition, getPermittedActions } from './approvalStateMachine.ts';
import { generateTimetableAlternatives, validateTimetable } from './schedulerEngine.ts';
import type { SchedulerContext } from './types.ts';

test('Approval workflow enforces strict five-stage sequential order without skipping', () => {
  // Cannot jump from DRAFT directly to HOD or PUBLISHED
  const skipToPrincipal = evaluateApprovalTransition({
    currentStatus: 'DRAFT',
    action: 'APPROVE_FINAL',
    actorRole: 'PRINCIPAL',
    actorDepartmentId: null,
    targetDepartmentId: 1,
  });
  assert.equal(skipToPrincipal.allowed, false);

  // Dept Coordinator submits valid timetable
  const submit = evaluateApprovalTransition({
    currentStatus: 'DRAFT',
    action: 'SUBMIT',
    actorRole: 'DEPT_COORDINATOR',
    actorDepartmentId: 1,
    targetDepartmentId: 1,
    hardConstraintsPassed: true,
    conflictCount: 0,
  });
  assert.equal(submit.allowed, true);
  assert.equal(submit.nextStatus, 'SUBMITTED_TO_INSTITUTE');

  // Dept Coordinator from another department cannot submit
  const wrongDept = evaluateApprovalTransition({
    currentStatus: 'DRAFT',
    action: 'SUBMIT',
    actorRole: 'DEPT_COORDINATOR',
    actorDepartmentId: 2,
    targetDepartmentId: 1,
    hardConstraintsPassed: true,
    conflictCount: 0,
  });
  assert.equal(wrongDept.allowed, false);

  // Institute -> HOD -> Dean -> Principal -> Publish
  const inst = evaluateApprovalTransition({
    currentStatus: 'SUBMITTED_TO_INSTITUTE',
    action: 'APPROVE_FORWARD',
    actorRole: 'INSTITUTE_COORDINATOR',
    actorDepartmentId: null,
    targetDepartmentId: 1,
  });
  assert.equal(inst.nextStatus, 'FORWARDED_TO_HOD');

  const hod = evaluateApprovalTransition({
    currentStatus: 'FORWARDED_TO_HOD',
    action: 'APPROVE_FORWARD',
    actorRole: 'HOD',
    actorDepartmentId: 1,
    targetDepartmentId: 1,
  });
  assert.equal(hod.nextStatus, 'FORWARDED_TO_DEAN');

  const dean = evaluateApprovalTransition({
    currentStatus: 'FORWARDED_TO_DEAN',
    action: 'APPROVE_FORWARD',
    actorRole: 'ACADEMIC_DEAN',
    actorDepartmentId: null,
    targetDepartmentId: 1,
  });
  assert.equal(dean.nextStatus, 'FORWARDED_TO_PRINCIPAL');

  const principalApprove = evaluateApprovalTransition({
    currentStatus: 'FORWARDED_TO_PRINCIPAL',
    action: 'APPROVE_FINAL',
    actorRole: 'PRINCIPAL',
    actorDepartmentId: null,
    targetDepartmentId: 1,
  });
  assert.equal(principalApprove.nextStatus, 'APPROVED');

  const nonPrincipalPublish = evaluateApprovalTransition({
    currentStatus: 'APPROVED',
    action: 'PUBLISH',
    actorRole: 'ACADEMIC_DEAN',
    actorDepartmentId: null,
    targetDepartmentId: 1,
  });
  assert.equal(nonPrincipalPublish.allowed, false);

  const principalPublish = evaluateApprovalTransition({
    currentStatus: 'APPROVED',
    action: 'PUBLISH',
    actorRole: 'PRINCIPAL',
    actorDepartmentId: null,
    targetDepartmentId: 1,
  });
  assert.equal(principalPublish.allowed, true);
  assert.equal(principalPublish.nextStatus, 'PUBLISHED');
});

test('Reject and Return for Correction require mandatory remarks and restart workflow on resubmission', () => {
  const missingRemarks = evaluateApprovalTransition({
    currentStatus: 'FORWARDED_TO_HOD',
    action: 'RETURN_FOR_CORRECTION',
    actorRole: 'HOD',
    actorDepartmentId: 1,
    targetDepartmentId: 1,
    remarks: '   ',
  });
  assert.equal(missingRemarks.allowed, false);
  assert.equal(missingRemarks.requiresRemarks, true);

  const validReturn = evaluateApprovalTransition({
    currentStatus: 'FORWARDED_TO_HOD',
    action: 'RETURN_FOR_CORRECTION',
    actorRole: 'HOD',
    actorDepartmentId: 1,
    targetDepartmentId: 1,
    remarks: 'Rebalance CS302 lab afternoon slots.',
  });
  assert.equal(validReturn.allowed, true);
  assert.equal(validReturn.nextStatus, 'RETURNED_FOR_CORRECTION');

  const resubmit = evaluateApprovalTransition({
    currentStatus: 'RETURNED_FOR_CORRECTION',
    action: 'SUBMIT',
    actorRole: 'DEPT_COORDINATOR',
    actorDepartmentId: 1,
    targetDepartmentId: 1,
    hardConstraintsPassed: true,
    conflictCount: 0,
  });
  assert.equal(resubmit.allowed, true);
  assert.equal(resubmit.restartsWorkflow, true);
  assert.equal(resubmit.nextStatus, 'SUBMITTED_TO_INSTITUTE');

  assert.deepEqual(
    getPermittedActions('APPROVED', 'PRINCIPAL', null, 1),
    ['PUBLISH'],
  );
});

test('Constraint-based AI solver generates conflict-free schedules and detects manual hard conflicts', () => {
  const ctx: SchedulerContext = {
    workingDays: ['MON', 'TUE', 'WED', 'THU', 'FRI'],
    timeSlots: [
      { slotNumber: 1, label: '09:00 - 10:00', startTime: '09:00', endTime: '10:00', isBreak: false, isUndesirable: false },
      { slotNumber: 2, label: '10:00 - 11:00', startTime: '10:00', endTime: '11:00', isBreak: false, isUndesirable: false },
      { slotNumber: 3, label: '11:00 - 12:00', startTime: '11:00', endTime: '12:00', isBreak: false, isUndesirable: false },
      { slotNumber: 4, label: '12:00 - 13:00', startTime: '12:00', endTime: '13:00', isBreak: true, breakName: 'Lunch Break', isUndesirable: false },
      { slotNumber: 5, label: '13:00 - 14:00', startTime: '13:00', endTime: '14:00', isBreak: false, isUndesirable: false },
      { slotNumber: 6, label: '14:00 - 15:00', startTime: '14:00', endTime: '15:00', isBreak: false, isUndesirable: true },
    ],
    sectionId: 1,
    sectionName: 'CSE-A',
    studentCount: 60,
    subjects: [
      { id: 10, code: 'CS301', name: 'Operating Systems', category: 'CORE', subjectType: 'THEORY', lectureHoursPerWeek: 3, practicalHoursPerWeek: 0, practicalBlockDuration: 2 },
      { id: 11, code: 'CS302', name: 'Database Systems', category: 'CORE', subjectType: 'THEORY', lectureHoursPerWeek: 3, practicalHoursPerWeek: 2, practicalBlockDuration: 2, requiredLabType: 'COMPUTING' },
    ],
    facultyAssignments: [
      {
        facultyId: 100,
        facultyName: 'Dr. Ananya Rao',
        subjectId: 10,
        maxWeeklyHours: 16,
        maxDailyHours: 3,
        unavailableSlots: [{ dayOfWeek: 'MON', slotNumber: 1 }],
        externalBusySlots: [],
      },
      {
        facultyId: 101,
        facultyName: 'Prof. Vikram Menon',
        subjectId: 11,
        maxWeeklyHours: 16,
        maxDailyHours: 4,
        unavailableSlots: [],
        externalBusySlots: [{ dayOfWeek: 'TUE', slotNumber: 2, source: 'CSE-B' }],
      },
    ],
    classrooms: [
      { id: 200, code: 'LH-201', name: 'Lecture Hall 201', capacity: 70, roomType: 'LECTURE_HALL', isLab: false, externalBusySlots: [] },
    ],
    laboratories: [
      { id: 300, code: 'CL-1', name: 'Computing Lab 1', capacity: 65, roomType: 'LAB', isLab: true, labType: 'COMPUTING', externalBusySlots: [] },
    ],
    fixedEvents: [{ dayOfWeek: 'FRI', slotNumber: 6, title: 'Department Seminar' }],
  };

  const alternatives = generateTimetableAlternatives(ctx);
  assert.equal(alternatives.length, 3);
  const best = alternatives[0];
  assert.equal(best.unscheduled.length, 0);
  assert.equal(best.validation.valid, true);
  assert.equal(best.validation.hardConflicts.length, 0);
  assert.ok(best.validation.qualityScore >= 70);

  // Introduce a manual faculty unavailable conflict + break overlap
  const corrupted = [
    ...best.entries,
    {
      dayOfWeek: 'MON' as const,
      slotNumber: 1,
      durationSlots: 1,
      subjectId: 10,
      subjectCode: 'CS301',
      facultyId: 100,
      facultyName: 'Dr. Ananya Rao',
      classroomId: 200,
      classroomCode: 'LH-201',
      laboratoryId: null,
      entryType: 'THEORY' as const,
    },
    {
      dayOfWeek: 'WED' as const,
      slotNumber: 4,
      durationSlots: 1,
      subjectId: 10,
      subjectCode: 'CS301',
      facultyId: 100,
      facultyName: 'Dr. Ananya Rao',
      classroomId: 200,
      classroomCode: 'LH-201',
      laboratoryId: null,
      entryType: 'THEORY' as const,
    },
  ];

  const badValidation = validateTimetable(corrupted, ctx);
  assert.equal(badValidation.valid, false);
  assert.ok(badValidation.hardConflicts.some((c) => c.code === 'FACULTY_UNAVAILABLE'));
  assert.ok(badValidation.hardConflicts.some((c) => c.code === 'BREAK_PERIOD_VIOLATION'));
});
