import assert from 'node:assert/strict';
import test from 'node:test';
import { buildRolloverPlan, deriveTargetSectionName } from './semesterRollover.ts';

test('deriveTargetSectionName increments semester digit cleanly when advancing term', () => {
  assert.equal(deriveTargetSectionName('CSE-3A', 3, 4), 'CSE-4A');
  assert.equal(deriveTargetSectionName('ECE-5B', 5, 6), 'ECE-6B');
  assert.equal(deriveTargetSectionName('CSE-3A', 3, 3), 'CSE-3A');
});

test('buildRolloverPlan flags faculty overload, capacity warnings, and duty carry-over', () => {
  const plan = buildRolloverPlan({
    sourceAcademicYearLabel: '2026-27 Odd Semester',
    targetAcademicYearName: '2026-27',
    targetTerm: 'Even Semester',
    advanceSemesterNumber: true,
    carryOverDutyBalance: true,
    cloneEntries: true,
    sections: [
      {
        sectionId: 1,
        sectionName: 'CSE-3A',
        departmentId: 1,
        departmentCode: 'CSE',
        semesterNumber: 3,
        studentCount: 64,
        advisorName: 'Dr. Ananya Sharma',
        batchYear: '2024-28',
        latestVersionId: 10,
        latestVersionTitle: 'CSE-3A v1',
        latestVersionStatus: 'PUBLISHED',
        entryCount: 12,
        facultyHours: [{ facultyId: 1, hours: 18 }],
        capacityWarnings: ['Room A-202 capacity 60 < section 64'],
      },
      {
        sectionId: 2,
        sectionName: 'CSE-5A',
        departmentId: 1,
        departmentCode: 'CSE',
        semesterNumber: 5,
        studentCount: 55,
        advisorName: 'Prof. Rajesh Nair',
        batchYear: '2023-27',
        latestVersionId: null,
        latestVersionTitle: null,
        latestVersionStatus: null,
        entryCount: 0,
        facultyHours: [],
        capacityWarnings: [],
      },
    ],
    existingTargetSectionKeys: ['1::6::CSE-6A'],
    facultyDirectory: [
      {
        facultyId: 1,
        employeeCode: 'FAC-CSE-101',
        fullName: 'Dr. Ananya Sharma',
        departmentCode: 'CSE',
        maxWeeklyHours: 16,
        activeCoverDuties: 2,
      },
    ],
  });

  assert.equal(plan.summary.sectionsToClone, 2);
  assert.equal(plan.summary.newSectionsCount, 1);
  assert.equal(plan.summary.existingSectionsCount, 1);
  assert.equal(plan.summary.totalEntriesToClone, 12);
  assert.equal(plan.summary.overloadedFacultyCount, 1);
  assert.equal(plan.summary.capacityWarningCount, 1);
  assert.equal(plan.summary.totalActiveCoverDuties, 2);
  assert.equal(plan.facultyWorkloadAudit[0].isOverloaded, true);
  assert.ok(plan.facultyWorkloadAudit[0].dutyNote.includes('2 cover duty credits'));
  assert.equal(plan.plannedSections[0].targetSectionName, 'CSE-4A');
  assert.equal(plan.plannedSections[1].sectionAction, 'MATCH_EXISTING');
});
