import test from 'node:test';
import assert from 'node:assert/strict';
import { simulateWhatIfImpact, type SimSessionItem } from './whatIfSimulator';

const SESSIONS: SimSessionItem[] = [
  {
    versionId: 1,
    sectionId: 1,
    sectionName: 'CSE-3A',
    departmentCode: 'CSE',
    studentCount: 60,
    dayOfWeek: 'MON',
    slotNumber: 2,
    durationSlots: 1,
    subjectCode: 'CS301',
    subjectName: 'DSA',
    entryType: 'THEORY',
    facultyId: 10,
    facultyName: 'Prof. Nair',
    classroomId: 100,
    classroomCode: 'A-201',
    laboratoryId: null,
    laboratoryCode: '',
  },
  {
    versionId: 1,
    sectionId: 1,
    sectionName: 'CSE-3A',
    departmentCode: 'CSE',
    studentCount: 60,
    dayOfWeek: 'TUE',
    slotNumber: 4,
    durationSlots: 1,
    subjectCode: 'CS302',
    subjectName: 'OS',
    entryType: 'THEORY',
    facultyId: 10,
    facultyName: 'Prof. Nair',
    classroomId: 100,
    classroomCode: 'A-201',
    laboratoryId: null,
    laboratoryCode: '',
  },
];

const ROOMS = [
  { id: 100, code: 'A-201', name: 'Block A 201', capacity: 64, isLab: false },
  { id: 101, code: 'A-202', name: 'Block A 202', capacity: 72, isLab: false },
];

test('simulateWhatIfImpact detects ROOM_OFFLINE impact and recommends spare room', () => {
  const res = simulateWhatIfImpact({
    scenarioType: 'ROOM_OFFLINE',
    sessions: SESSIONS,
    classrooms: ROOMS,
    laboratories: [],
    facultyList: [{ id: 10, fullName: 'Prof. Nair', maxWeeklyHours: 16, departmentId: 1 }],
    offlineClassroomId: 100,
  });

  assert.equal(res.impactedCount, 2);
  assert.equal(res.autoResolvableCount, 2);
  assert.match(res.impactedItems[0].suggestedAction, /A-202/);
});

test('simulateWhatIfImpact handles FACULTY_CAP_REDUCTION and SECTION_GROWTH scenarios', () => {
  const capRes = simulateWhatIfImpact({
    scenarioType: 'FACULTY_CAP_REDUCTION',
    sessions: SESSIONS,
    classrooms: ROOMS,
    laboratories: [],
    facultyList: [{ id: 10, fullName: 'Prof. Nair', maxWeeklyHours: 16, departmentId: 1 }],
    targetFacultyId: 10,
    newMaxWeeklyHours: 1,
  });
  assert.equal(capRes.impactedCount, 1);

  const growthRes = simulateWhatIfImpact({
    scenarioType: 'SECTION_GROWTH',
    sessions: SESSIONS,
    classrooms: ROOMS,
    laboratories: [],
    facultyList: [],
    targetSectionId: 1,
    newStudentCount: 70,
  });
  assert.equal(growthRes.impactedCount, 2);
  assert.equal(growthRes.autoResolvableCount, 2);
  assert.match(growthRes.impactedItems[0].suggestedAction, /A-202/);
});
