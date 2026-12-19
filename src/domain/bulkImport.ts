export type ImportEntityType =
  | 'FACULTY'
  | 'CLASSROOMS'
  | 'LABORATORIES'
  | 'SUBJECTS'
  | 'SECTIONS';

export type ImportRowAction = 'CREATE' | 'UPDATE' | 'ERROR';

export interface ImportSchemaDefinition {
  entityType: ImportEntityType;
  label: string;
  description: string;
  uniqueKeyLabel: string;
  columns: string[];
  requiredColumns: string[];
  sampleRows: Array<Record<string, string | number | boolean>>;
}

export const IMPORT_SCHEMAS: Record<ImportEntityType, ImportSchemaDefinition> = {
  FACULTY: {
    entityType: 'FACULTY',
    label: 'Faculty Members',
    description: 'Bulk onboard or update faculty profiles, workload ceilings, and specializations.',
    uniqueKeyLabel: 'employee_code / email',
    columns: [
      'employee_code',
      'full_name',
      'email',
      'department_code',
      'designation',
      'max_weekly_hours',
      'max_daily_hours',
      'specialization',
    ],
    requiredColumns: ['employee_code', 'full_name', 'email', 'department_code', 'designation'],
    sampleRows: [
      {
        employee_code: 'FAC-CSE-201',
        full_name: 'Dr. Meera Krishnan',
        email: 'meera.krishnan@niet.edu',
        department_code: 'CSE',
        designation: 'Associate Professor',
        max_weekly_hours: 16,
        max_daily_hours: 4,
        specialization: 'Distributed Systems, Cloud Computing',
      },
      {
        employee_code: 'FAC-ECE-202',
        full_name: 'Prof. Arvind Joshi',
        email: 'arvind.joshi@niet.edu',
        department_code: 'ECE',
        designation: 'Assistant Professor',
        max_weekly_hours: 18,
        max_daily_hours: 4,
        specialization: 'VLSI Design, Signal Processing',
      },
    ],
  },
  CLASSROOMS: {
    entityType: 'CLASSROOMS',
    label: 'Classrooms & Halls',
    description: 'Import lecture halls, seminar rooms, and auditoriums with seating capacities.',
    uniqueKeyLabel: 'room_number',
    columns: [
      'room_number',
      'building',
      'floor',
      'capacity',
      'room_type',
      'department_code',
      'has_projector',
      'is_shared',
    ],
    requiredColumns: ['room_number', 'building', 'capacity', 'room_type'],
    sampleRows: [
      {
        room_number: 'A-405',
        building: 'Academic Block A',
        floor: 4,
        capacity: 72,
        room_type: 'LECTURE_HALL',
        department_code: 'CSE',
        has_projector: true,
        is_shared: false,
      },
      {
        room_number: 'SH-502',
        building: 'Central Academic Wing',
        floor: 5,
        capacity: 110,
        room_type: 'SEMINAR_ROOM',
        department_code: '',
        has_projector: true,
        is_shared: true,
      },
    ],
  },
  LABORATORIES: {
    entityType: 'LABORATORIES',
    label: 'Laboratories',
    description: 'Add or update specialized labs, capacities, and equipment summaries.',
    uniqueKeyLabel: 'lab_code',
    columns: [
      'lab_code',
      'name',
      'building',
      'capacity',
      'lab_type',
      'department_code',
      'equipment_summary',
      'is_shared',
    ],
    requiredColumns: ['lab_code', 'name', 'building', 'capacity', 'lab_type'],
    sampleRows: [
      {
        lab_code: 'CSE-CL4',
        name: 'AI & Robotics Compute Lab',
        building: 'Academic Block A',
        capacity: 60,
        lab_type: 'COMPUTING',
        department_code: 'CSE',
        equipment_summary: '60 GPU workstations, IoT kits',
        is_shared: false,
      },
      {
        lab_code: 'ME-CAD2',
        name: 'Advanced CAD/CAM Studio',
        building: 'Academic Block C',
        capacity: 45,
        lab_type: 'MECHANICAL',
        department_code: 'MECH',
        equipment_summary: '45 SolidWorks & CNC stations',
        is_shared: true,
      },
    ],
  },
  SUBJECTS: {
    entityType: 'SUBJECTS',
    label: 'Curriculum Subjects',
    description: 'Import theory courses, tutorials, and practical labs with weekly hour loads.',
    uniqueKeyLabel: 'code',
    columns: [
      'code',
      'name',
      'department_code',
      'semester_number',
      'category',
      'subject_type',
      'lecture_hours_per_week',
      'practical_hours_per_week',
      'practical_block_duration',
      'credits',
      'required_lab_type',
    ],
    requiredColumns: ['code', 'name', 'department_code', 'semester_number', 'subject_type'],
    sampleRows: [
      {
        code: 'CS402',
        name: 'Software Architecture & Design',
        department_code: 'CSE',
        semester_number: 4,
        category: 'CORE',
        subject_type: 'THEORY',
        lecture_hours_per_week: 3,
        practical_hours_per_week: 0,
        practical_block_duration: 2,
        credits: 3,
        required_lab_type: '',
      },
      {
        code: 'CS406L',
        name: 'Cloud Engineering Lab',
        department_code: 'CSE',
        semester_number: 4,
        category: 'LAB',
        subject_type: 'PRACTICAL',
        lecture_hours_per_week: 0,
        practical_hours_per_week: 2,
        practical_block_duration: 2,
        credits: 2,
        required_lab_type: 'COMPUTING',
      },
    ],
  },
  SECTIONS: {
    entityType: 'SECTIONS',
    label: 'Student Sections',
    description: 'Create or update student batches/sections inside an active semester.',
    uniqueKeyLabel: 'name + semester_number',
    columns: [
      'name',
      'department_code',
      'semester_number',
      'student_count',
      'advisor_name',
      'batch_year',
    ],
    requiredColumns: ['name', 'department_code', 'semester_number', 'student_count'],
    sampleRows: [
      {
        name: 'CSE-4A',
        department_code: 'CSE',
        semester_number: 4,
        student_count: 60,
        advisor_name: 'Dr. Ananya Sharma',
        batch_year: '2024-28',
      },
      {
        name: 'ECE-4A',
        department_code: 'ECE',
        semester_number: 4,
        student_count: 58,
        advisor_name: 'Prof. Arvind Joshi',
        batch_year: '2024-28',
      },
    ],
  },
};

export interface ExistingImportContext {
  departmentCodes: string[];
  existingFacultyCodes: string[];
  existingFacultyEmails: string[];
  existingRoomNumbers: string[];
  existingLabCodes: string[];
  existingSubjectCodes: string[];
  existingSectionKeys: string[]; // `${departmentCode}::${semesterNumber}::${name.toUpperCase()}`
}

export interface ValidatedImportRow {
  rowNumber: number;
  action: ImportRowAction;
  key: string;
  normalized: Record<string, string | number | boolean | null>;
  errors: string[];
}

export interface ImportValidationResult {
  entityType: ImportEntityType;
  missingColumns: string[];
  rows: ValidatedImportRow[];
  summary: {
    total: number;
    createCount: number;
    updateCount: number;
    errorCount: number;
  };
}

function normalizeHeader(header: string): string {
  return header
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
}

function parseBooleanCell(raw: string, fallback: boolean): boolean {
  const val = raw.trim().toLowerCase();
  if (!val) return fallback;
  return ['true', 'yes', '1', 'y'].includes(val);
}

export function parseCsvRows(csvText: string): Array<Record<string, string>> {
  const clean = csvText.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\n') {
      row.push(field.trim());
      if (row.some((c) => c.length > 0)) {
        lines.push(row);
      }
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  row.push(field.trim());
  if (row.some((c) => c.length > 0)) {
    lines.push(row);
  }

  if (lines.length === 0) return [];
  const headers = lines[0].map(normalizeHeader);
  return lines.slice(1).map((cols) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      if (!h) return;
      obj[h] = (cols[idx] ?? '').trim();
    });
    return obj;
  });
}

export function normalizeUploadedObjectRows(
  rows: Array<Record<string, unknown>>,
): Array<Record<string, string>> {
  return rows
    .map((r) => {
      const normalized: Record<string, string> = {};
      for (const [k, v] of Object.entries(r)) {
        const key = normalizeHeader(k);
        if (!key) continue;
        normalized[key] = v === null || v === undefined ? '' : String(v).trim();
      }
      return normalized;
    })
    .filter((r) => Object.values(r).some((v) => v.length > 0));
}

export function validateImportRows(
  entityType: ImportEntityType,
  rawRows: Array<Record<string, string>>,
  context: ExistingImportContext,
): ImportValidationResult {
  const schema = IMPORT_SCHEMAS[entityType];
  const presentCols = new Set<string>();
  for (const r of rawRows) {
    Object.keys(r).forEach((k) => presentCols.add(normalizeHeader(k)));
  }

  const missingColumns =
    rawRows.length > 0
      ? schema.requiredColumns.filter((col) => !presentCols.has(col))
      : [];

  const deptSet = new Set(context.departmentCodes.map((c) => c.toUpperCase()));
  const existingFacCodes = new Set(context.existingFacultyCodes.map((c) => c.toUpperCase()));
  const existingFacEmails = new Set(context.existingFacultyEmails.map((c) => c.toLowerCase()));
  const existingRooms = new Set(context.existingRoomNumbers.map((c) => c.toUpperCase()));
  const existingLabs = new Set(context.existingLabCodes.map((c) => c.toUpperCase()));
  const existingSubjects = new Set(context.existingSubjectCodes.map((c) => c.toUpperCase()));
  const existingSections = new Set(context.existingSectionKeys.map((c) => c.toUpperCase()));

  const seenKeys = new Set<string>();
  const validated: ValidatedImportRow[] = [];

  rawRows.forEach((raw, idx) => {
    const rowNumber = idx + 2; // 1-indexed header + row
    const errors: string[] = [];
    const get = (k: string) => (raw[k] ?? '').trim();

    for (const req of schema.requiredColumns) {
      if (!get(req)) {
        errors.push(`Missing required column "${req}".`);
      }
    }

    let key = '';
    let action: ImportRowAction = 'CREATE';
    let normalized: Record<string, string | number | boolean | null> = {};

    if (entityType === 'FACULTY') {
      const employeeCode = get('employee_code').toUpperCase();
      const fullName = get('full_name');
      const email = get('email').toLowerCase();
      const deptCode = get('department_code').toUpperCase();
      const designation = get('designation');
      const maxWeeklyRaw = get('max_weekly_hours');
      const maxDailyRaw = get('max_daily_hours');
      const maxWeeklyHours = maxWeeklyRaw ? Number(maxWeeklyRaw) : 18;
      const maxDailyHours = maxDailyRaw ? Number(maxDailyRaw) : 4;
      const specialization = get('specialization');

      if (deptCode && !deptSet.has(deptCode)) {
        errors.push(`Unknown department_code "${deptCode}".`);
      }
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        errors.push(`Invalid email "${email}".`);
      }
      if (!Number.isFinite(maxWeeklyHours) || maxWeeklyHours < 1 || maxWeeklyHours > 40) {
        errors.push('max_weekly_hours must be between 1 and 40.');
      }
      if (!Number.isFinite(maxDailyHours) || maxDailyHours < 1 || maxDailyHours > 10) {
        errors.push('max_daily_hours must be between 1 and 10.');
      }

      key = employeeCode || email;
      if (key && seenKeys.has(key)) {
        errors.push(`Duplicate employee_code "${key}" inside uploaded file.`);
      } else if (key) {
        seenKeys.add(key);
      }

      if (existingFacCodes.has(employeeCode) || existingFacEmails.has(email)) {
        action = 'UPDATE';
      }

      normalized = {
        employeeCode,
        fullName,
        email,
        departmentCode: deptCode,
        designation,
        maxWeeklyHours: Math.round(maxWeeklyHours),
        maxDailyHours: Math.round(maxDailyHours),
        specialization,
      };
    } else if (entityType === 'CLASSROOMS') {
      const roomNumber = get('room_number').toUpperCase();
      const building = get('building');
      const floor = get('floor') ? Number(get('floor')) : 1;
      const capacity = Number(get('capacity'));
      const roomType = get('room_type').toUpperCase();
      const deptCode = get('department_code').toUpperCase();
      const hasProjector = parseBooleanCell(get('has_projector'), true);
      const isShared = parseBooleanCell(get('is_shared'), !deptCode);

      if (deptCode && !deptSet.has(deptCode)) {
        errors.push(`Unknown department_code "${deptCode}".`);
      }
      if (!Number.isFinite(capacity) || capacity < 5 || capacity > 1000) {
        errors.push('capacity must be between 5 and 1000.');
      }
      if (!Number.isFinite(floor) || floor < 0 || floor > 30) {
        errors.push('floor must be between 0 and 30.');
      }
      if (roomType && !['LECTURE_HALL', 'SEMINAR_ROOM', 'AUDITORIUM'].includes(roomType)) {
        errors.push('room_type must be LECTURE_HALL, SEMINAR_ROOM, or AUDITORIUM.');
      }

      key = roomNumber;
      if (key && seenKeys.has(key)) {
        errors.push(`Duplicate room_number "${key}" inside uploaded file.`);
      } else if (key) {
        seenKeys.add(key);
      }
      if (existingRooms.has(roomNumber)) action = 'UPDATE';

      normalized = {
        roomNumber,
        building,
        floor: Math.round(floor),
        capacity: Math.round(capacity),
        roomType,
        departmentCode: deptCode || null,
        hasProjector,
        isShared,
      };
    } else if (entityType === 'LABORATORIES') {
      const labCode = get('lab_code').toUpperCase();
      const name = get('name');
      const building = get('building');
      const capacity = Number(get('capacity'));
      const labType = get('lab_type').toUpperCase();
      const deptCode = get('department_code').toUpperCase();
      const equipmentSummary = get('equipment_summary');
      const isShared = parseBooleanCell(get('is_shared'), !deptCode);

      if (deptCode && !deptSet.has(deptCode)) {
        errors.push(`Unknown department_code "${deptCode}".`);
      }
      if (!Number.isFinite(capacity) || capacity < 5 || capacity > 400) {
        errors.push('capacity must be between 5 and 400.');
      }

      key = labCode;
      if (key && seenKeys.has(key)) {
        errors.push(`Duplicate lab_code "${key}" inside uploaded file.`);
      } else if (key) {
        seenKeys.add(key);
      }
      if (existingLabs.has(labCode)) action = 'UPDATE';

      normalized = {
        labCode,
        name,
        building,
        capacity: Math.round(capacity),
        labType,
        departmentCode: deptCode || null,
        equipmentSummary,
        isShared,
      };
    } else if (entityType === 'SUBJECTS') {
      const code = get('code').toUpperCase();
      const name = get('name');
      const deptCode = get('department_code').toUpperCase();
      const semesterNumber = Number(get('semester_number'));
      const category = (get('category') || 'CORE').toUpperCase();
      const subjectType = get('subject_type').toUpperCase();
      const lectureHours = get('lecture_hours_per_week')
        ? Number(get('lecture_hours_per_week'))
        : subjectType === 'PRACTICAL'
          ? 0
          : 3;
      const practicalHours = get('practical_hours_per_week')
        ? Number(get('practical_hours_per_week'))
        : subjectType === 'PRACTICAL'
          ? 2
          : 0;
      const practicalBlockDuration = get('practical_block_duration')
        ? Number(get('practical_block_duration'))
        : 2;
      const credits = get('credits') ? Number(get('credits')) : 3;
      const requiredLabType = get('required_lab_type').toUpperCase() || null;

      if (deptCode && !deptSet.has(deptCode)) {
        errors.push(`Unknown department_code "${deptCode}".`);
      }
      if (!Number.isFinite(semesterNumber) || semesterNumber < 1 || semesterNumber > 8) {
        errors.push('semester_number must be between 1 and 8.');
      }
      if (!['CORE', 'ELECTIVE', 'LAB', 'COMMON'].includes(category)) {
        errors.push('category must be CORE, ELECTIVE, LAB, or COMMON.');
      }
      if (subjectType && !['THEORY', 'PRACTICAL', 'TUTORIAL'].includes(subjectType)) {
        errors.push('subject_type must be THEORY, PRACTICAL, or TUTORIAL.');
      }
      if (!Number.isFinite(lectureHours) || lectureHours < 0 || lectureHours > 12) {
        errors.push('lecture_hours_per_week must be between 0 and 12.');
      }
      if (!Number.isFinite(practicalHours) || practicalHours < 0 || practicalHours > 12) {
        errors.push('practical_hours_per_week must be between 0 and 12.');
      }

      key = code;
      if (key && seenKeys.has(key)) {
        errors.push(`Duplicate subject code "${key}" inside uploaded file.`);
      } else if (key) {
        seenKeys.add(key);
      }
      if (existingSubjects.has(code)) action = 'UPDATE';

      normalized = {
        code,
        name,
        departmentCode: deptCode,
        semesterNumber: Math.round(semesterNumber),
        category,
        subjectType,
        lectureHoursPerWeek: Math.round(lectureHours),
        practicalHoursPerWeek: Math.round(practicalHours),
        practicalBlockDuration: Math.max(1, Math.min(4, Math.round(practicalBlockDuration || 2))),
        credits: Math.max(1, Math.min(10, Math.round(credits || 3))),
        requiredLabType,
      };
    } else if (entityType === 'SECTIONS') {
      const name = get('name').toUpperCase();
      const deptCode = get('department_code').toUpperCase();
      const semesterNumber = Number(get('semester_number'));
      const studentCount = Number(get('student_count'));
      const advisorName = get('advisor_name') || 'TBD Faculty Advisor';
      const batchYear = get('batch_year') || '2026-30';

      if (deptCode && !deptSet.has(deptCode)) {
        errors.push(`Unknown department_code "${deptCode}".`);
      }
      if (!Number.isFinite(semesterNumber) || semesterNumber < 1 || semesterNumber > 8) {
        errors.push('semester_number must be between 1 and 8.');
      }
      if (!Number.isFinite(studentCount) || studentCount < 1 || studentCount > 500) {
        errors.push('student_count must be between 1 and 500.');
      }

      key = `${deptCode}::${semesterNumber}::${name}`;
      if (key && seenKeys.has(key)) {
        errors.push(`Duplicate section "${name}" for ${deptCode} Sem ${semesterNumber} inside file.`);
      } else if (key) {
        seenKeys.add(key);
      }
      if (existingSections.has(key)) action = 'UPDATE';

      normalized = {
        name,
        departmentCode: deptCode,
        semesterNumber: Math.round(semesterNumber),
        studentCount: Math.round(studentCount),
        advisorName,
        batchYear,
      };
    }

    if (errors.length > 0) {
      action = 'ERROR';
    }

    validated.push({
      rowNumber,
      action,
      key: key || `ROW-${rowNumber}`,
      normalized,
      errors,
    });
  });

  return {
    entityType,
    missingColumns,
    rows: validated,
    summary: {
      total: validated.length,
      createCount: validated.filter((r) => r.action === 'CREATE').length,
      updateCount: validated.filter((r) => r.action === 'UPDATE').length,
      errorCount: validated.filter((r) => r.action === 'ERROR').length,
    },
  };
}

export function buildTemplateCsv(entityType: ImportEntityType): string {
  const schema = IMPORT_SCHEMAS[entityType];
  const escape = (val: unknown) => {
    const str = String(val ?? '');
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const headerLine = schema.columns.join(',');
  const dataLines = schema.sampleRows.map((row) =>
    schema.columns.map((c) => escape(row[c] ?? '')).join(','),
  );
  return `\uFEFF${[headerLine, ...dataLines].join('\n')}`;
}
