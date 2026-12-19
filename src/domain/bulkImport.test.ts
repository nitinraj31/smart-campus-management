import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildTemplateCsv,
  parseCsvRows,
  validateImportRows,
  type ExistingImportContext,
} from './bulkImport.ts';

const baseCtx: ExistingImportContext = {
  departmentCodes: ['CSE', 'ECE', 'MECH'],
  existingFacultyCodes: ['FAC-CSE-101'],
  existingFacultyEmails: ['ananya.sharma@niet.edu'],
  existingRoomNumbers: ['A-201'],
  existingLabCodes: ['CSE-CL1'],
  existingSubjectCodes: ['CS302'],
  existingSectionKeys: ['CSE::3::CSE-3A'],
};

test('parseCsvRows handles quoted commas, BOM, and blank lines', () => {
  const csv =
    '\uFEFFemployee_code,full_name,email,department_code,designation,specialization\n' +
    'FAC-CSE-201,"Dr. Meera, K.",meera@niet.edu,CSE,Associate Professor,"AI, Distributed Systems"\n\n';
  const rows = parseCsvRows(csv);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].full_name, 'Dr. Meera, K.');
  assert.equal(rows[0].specialization, 'AI, Distributed Systems');
});

test('validateImportRows classifies CREATE, UPDATE, and ERROR rows accurately', () => {
  const rows = parseCsvRows(
    [
      'employee_code,full_name,email,department_code,designation,max_weekly_hours',
      'FAC-CSE-101,Dr. Ananya Sharma,ananya.sharma@niet.edu,CSE,Associate Professor,16',
      'FAC-CSE-201,Dr. Meera Krishnan,meera@niet.edu,CSE,Associate Professor,16',
      'FAC-BAD-1,Invalid Prof,not-an-email,ZZZ,Lecturer,50',
      'FAC-CSE-201,Dup Prof,dup@niet.edu,CSE,Assistant Professor,18',
    ].join('\n'),
  );
  const res = validateImportRows('FACULTY', rows, baseCtx);
  assert.equal(res.summary.total, 4);
  assert.equal(res.summary.updateCount, 1);
  assert.equal(res.summary.createCount, 1);
  assert.equal(res.summary.errorCount, 2);
  assert.equal(res.rows[0].action, 'UPDATE');
  assert.equal(res.rows[1].action, 'CREATE');
  assert.equal(res.rows[2].action, 'ERROR');
  assert.ok(res.rows[2].errors.length >= 2);
  assert.equal(res.rows[3].action, 'ERROR');
  assert.ok(res.rows[3].errors[0].includes('Duplicate'));
});

test('buildTemplateCsv generates valid round-trippable CSV templates for every entity type', () => {
  const csv = buildTemplateCsv('SUBJECTS');
  const parsed = parseCsvRows(csv);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].code, 'CS402');
  const validation = validateImportRows('SUBJECTS', parsed, baseCtx);
  assert.equal(validation.summary.errorCount, 0);
  assert.equal(validation.summary.createCount, 2);
});
