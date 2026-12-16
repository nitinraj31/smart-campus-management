import test from 'node:test';
import assert from 'node:assert/strict';
import { buildFiveLevelTracker, computePipelineOverview } from './approvalTracker.ts';

test('buildFiveLevelTracker maps intermediate Academic Dean stage with 3 completed levels (60%)', () => {
  const tracker = buildFiveLevelTracker(
    'FORWARDED_TO_DEAN',
    [
      {
        id: 1,
        stage: 'DEPARTMENT_COORDINATOR',
        stageLabel: 'Department Coordinator',
        actorName: 'Prof. Rajesh Nair',
        actorEmail: 'coord.cse@niet.edu',
        actorRoleCode: 'DEPT_COORDINATOR',
        action: 'SUBMIT',
        remarks: 'Ready for review',
        digitalSignatureHash: 'aaa111',
        createdAt: '2026-12-16T06:40:00Z',
      },
      {
        id: 2,
        stage: 'INSTITUTE_COORDINATOR',
        stageLabel: 'Institute Coordinator',
        actorName: 'Dr. Arvind Kulkarni',
        actorEmail: 'institute.coord@niet.edu',
        actorRoleCode: 'INSTITUTE_COORDINATOR',
        action: 'APPROVE_FORWARD',
        remarks: 'Shared rooms ok',
        digitalSignatureHash: 'bbb222',
        createdAt: '2026-12-16T06:41:00Z',
      },
      {
        id: 3,
        stage: 'HOD',
        stageLabel: 'Head of Department',
        actorName: 'Dr. Kavita Deshmukh',
        actorEmail: 'hod.cse@niet.edu',
        actorRoleCode: 'HOD',
        action: 'APPROVE_FORWARD',
        remarks: 'Workload verified',
        digitalSignatureHash: 'ccc333',
        createdAt: '2026-12-16T06:42:00Z',
      },
    ],
    {
      ACADEMIC_DEAN: [
        {
          fullName: 'Dr. S. Venkataraman',
          email: 'dean.academics@niet.edu',
          designation: 'Academic Dean',
          departmentCode: null,
        },
      ],
    },
  );

  assert.equal(tracker.completedCount, 3);
  assert.equal(tracker.progressPct, 60);
  assert.equal(tracker.activeLevel, 4);
  assert.equal(tracker.publicationState, 'PENDING');
  assert.equal(tracker.levels[0].state, 'COMPLETED');
  assert.equal(tracker.levels[1].state, 'COMPLETED');
  assert.equal(tracker.levels[2].state, 'COMPLETED');
  assert.equal(tracker.levels[3].state, 'ACTIVE');
  assert.equal(tracker.levels[3].assignedAuthorities[0].fullName, 'Dr. S. Venkataraman');
  assert.equal(tracker.levels[4].state, 'PENDING');
  assert.equal(tracker.levels[2].latestRecord?.digitalSignatureHash, 'ccc333');
});

test('buildFiveLevelTracker handles RETURNED_FOR_CORRECTION and PUBLISHED milestone states accurately', () => {
  const returned = buildFiveLevelTracker('RETURNED_FOR_CORRECTION', [
    {
      id: 10,
      stage: 'HOD',
      stageLabel: 'Head of Department',
      actorName: 'Dr. Kavita Deshmukh',
      actorEmail: 'hod.cse@niet.edu',
      actorRoleCode: 'HOD',
      action: 'RETURN_FOR_CORRECTION',
      remarks: 'Balance lab hours',
      digitalSignatureHash: 'ddd444',
      createdAt: '2026-12-16T06:45:00Z',
    },
  ]);

  assert.equal(returned.completedCount, 0);
  assert.equal(returned.progressPct, 0);
  assert.equal(returned.activeLevel, 1);
  assert.equal(returned.levels[0].state, 'RETURNED');
  assert.equal(returned.levels[2].latestRecord?.action, 'RETURN_FOR_CORRECTION');

  const published = buildFiveLevelTracker('PUBLISHED', [
    {
      id: 20,
      stage: 'PUBLISHED',
      stageLabel: 'Published',
      actorName: 'Dr. Harishankar Rao',
      actorEmail: 'principal@niet.edu',
      actorRoleCode: 'PRINCIPAL',
      action: 'PUBLISH',
      remarks: 'Live on portals',
      digitalSignatureHash: 'eee555',
      createdAt: '2026-12-16T06:50:00Z',
    },
  ]);
  assert.equal(published.completedCount, 5);
  assert.equal(published.progressPct, 100);
  assert.equal(published.publicationState, 'PUBLISHED');
  assert.ok(published.levels.every((l) => l.state === 'COMPLETED'));
  assert.equal(published.levels[4].latestRecord?.digitalSignatureHash, 'eee555');
});

test('computePipelineOverview counts active dossiers across the 5 levels and published stage', () => {
  const overview = computePipelineOverview([
    {
      id: 1,
      title: 'CSE-3A',
      departmentCode: 'CSE',
      departmentName: 'CSE',
      sectionName: 'CSE-3A',
      versionNumber: 1,
      status: 'PUBLISHED',
      qualityScore: 90,
      conflictCount: 0,
      updatedAt: '2026-12-16T00:00:00Z',
    },
    {
      id: 2,
      title: 'CSE-3B',
      departmentCode: 'CSE',
      departmentName: 'CSE',
      sectionName: 'CSE-3B',
      versionNumber: 1,
      status: 'FORWARDED_TO_HOD',
      qualityScore: 90,
      conflictCount: 0,
      updatedAt: '2026-12-16T00:00:00Z',
    },
    {
      id: 3,
      title: 'MECH-3A',
      departmentCode: 'MECH',
      departmentName: 'MECH',
      sectionName: 'MECH-3A',
      versionNumber: 1,
      status: 'FORWARDED_TO_DEAN',
      qualityScore: 88,
      conflictCount: 0,
      updatedAt: '2026-12-16T00:00:00Z',
    },
  ]);

  assert.equal(overview.totalActive, 3);
  assert.equal(overview.publishedCount, 1);
  assert.equal(overview.levelCounts.find((c) => c.level === 3)?.count, 1);
  assert.equal(overview.levelCounts.find((c) => c.level === 4)?.count, 1);
});
