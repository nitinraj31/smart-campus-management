import { relations } from 'drizzle-orm';
import {
  boolean,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull().unique(),
  fullName: text('full_name').notNull(),
  designation: text('designation').default('Academic Staff').notNull(),
  avatarUrl: text('avatar_url'),
  isDemo: boolean('is_demo').default(false).notNull(),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const roles = pgTable('roles', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  hierarchyLevel: integer('hierarchy_level').notNull(),
  description: text('description').notNull(),
});

export const institutions = pgTable('institutions', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  code: text('code').notNull().unique(),
  address: text('address').notNull(),
  workingDays: jsonb('working_days').$type<string[]>().notNull(),
  academicPolicyNotes: text('academic_policy_notes').default('').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const departments = pgTable('departments', {
  id: serial('id').primaryKey(),
  institutionId: integer('institution_id')
    .references(() => institutions.id)
    .notNull(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  building: text('building').notNull(),
  headName: text('head_name').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const userRoleAssignments = pgTable(
  'user_role_assignments',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    roleId: integer('role_id')
      .references(() => roles.id, { onDelete: 'cascade' })
      .notNull(),
    departmentId: integer('department_id').references(() => departments.id, {
      onDelete: 'set null',
    }),
    isPrimary: boolean('is_primary').default(true).notNull(),
    assignedAt: timestamp('assigned_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('user_role_dept_idx').on(table.userId, table.roleId, table.departmentId),
  ],
);

export const academicYears = pgTable('academic_years', {
  id: serial('id').primaryKey(),
  institutionId: integer('institution_id')
    .references(() => institutions.id)
    .notNull(),
  name: text('name').notNull(),
  term: text('term').notNull(),
  startDate: text('start_date').notNull(),
  endDate: text('end_date').notNull(),
  isActive: boolean('is_active').default(false).notNull(),
});

export const semesters = pgTable('semesters', {
  id: serial('id').primaryKey(),
  academicYearId: integer('academic_year_id')
    .references(() => academicYears.id, { onDelete: 'cascade' })
    .notNull(),
  departmentId: integer('department_id')
    .references(() => departments.id, { onDelete: 'cascade' })
    .notNull(),
  number: integer('number').notNull(),
  name: text('name').notNull(),
  isActive: boolean('is_active').default(true).notNull(),
});

export const sections = pgTable('sections', {
  id: serial('id').primaryKey(),
  semesterId: integer('semester_id')
    .references(() => semesters.id, { onDelete: 'cascade' })
    .notNull(),
  departmentId: integer('department_id')
    .references(() => departments.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  studentCount: integer('student_count').notNull(),
  advisorName: text('advisor_name').notNull(),
  batchYear: text('batch_year').notNull(),
});

export const students = pgTable('students', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  rollNumber: text('roll_number').notNull().unique(),
  fullName: text('full_name').notNull(),
  email: text('email').notNull().unique(),
  departmentId: integer('department_id')
    .references(() => departments.id, { onDelete: 'cascade' })
    .notNull(),
  sectionId: integer('section_id')
    .references(() => sections.id, { onDelete: 'cascade' })
    .notNull(),
  semesterNumber: integer('semester_number').notNull(),
});

export const faculty = pgTable('faculty', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  employeeCode: text('employee_code').notNull().unique(),
  fullName: text('full_name').notNull(),
  email: text('email').notNull().unique(),
  designation: text('designation').notNull(),
  departmentId: integer('department_id')
    .references(() => departments.id, { onDelete: 'cascade' })
    .notNull(),
  maxWeeklyHours: integer('max_weekly_hours').default(18).notNull(),
  maxDailyHours: integer('max_daily_hours').default(4).notNull(),
  specialization: text('specialization').default('').notNull(),
});

export const subjects = pgTable('subjects', {
  id: serial('id').primaryKey(),
  departmentId: integer('department_id')
    .references(() => departments.id, { onDelete: 'cascade' })
    .notNull(),
  semesterNumber: integer('semester_number').notNull(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  category: text('category').notNull(), // CORE | ELECTIVE | LAB | COMMON
  subjectType: text('subject_type').notNull(), // THEORY | PRACTICAL | TUTORIAL
  lectureHoursPerWeek: integer('lecture_hours_per_week').default(3).notNull(),
  practicalHoursPerWeek: integer('practical_hours_per_week').default(0).notNull(),
  practicalBlockDuration: integer('practical_block_duration').default(2).notNull(),
  credits: integer('credits').default(3).notNull(),
  requiredLabType: text('required_lab_type'),
});

export const facultySubjects = pgTable(
  'faculty_subjects',
  {
    id: serial('id').primaryKey(),
    facultyId: integer('faculty_id')
      .references(() => faculty.id, { onDelete: 'cascade' })
      .notNull(),
    subjectId: integer('subject_id')
      .references(() => subjects.id, { onDelete: 'cascade' })
      .notNull(),
    sectionId: integer('section_id').references(() => sections.id, {
      onDelete: 'cascade',
    }),
    isPrimary: boolean('is_primary').default(true).notNull(),
  },
  (table) => [
    uniqueIndex('faculty_subject_section_idx').on(
      table.facultyId,
      table.subjectId,
      table.sectionId,
    ),
  ],
);

export const facultyAvailability = pgTable(
  'faculty_availability',
  {
    id: serial('id').primaryKey(),
    facultyId: integer('faculty_id')
      .references(() => faculty.id, { onDelete: 'cascade' })
      .notNull(),
    dayOfWeek: text('day_of_week').notNull(),
    slotNumber: integer('slot_number').notNull(),
    isAvailable: boolean('is_available').default(true).notNull(),
    reason: text('reason').default('').notNull(),
  },
  (table) => [
    uniqueIndex('faculty_avail_slot_idx').on(table.facultyId, table.dayOfWeek, table.slotNumber),
  ],
);

export const classrooms = pgTable('classrooms', {
  id: serial('id').primaryKey(),
  institutionId: integer('institution_id')
    .references(() => institutions.id)
    .notNull(),
  departmentId: integer('department_id').references(() => departments.id, {
    onDelete: 'set null',
  }),
  roomNumber: text('room_number').notNull().unique(),
  building: text('building').notNull(),
  floor: integer('floor').default(1).notNull(),
  capacity: integer('capacity').notNull(),
  roomType: text('room_type').notNull(), // LECTURE_HALL | SEMINAR_ROOM | AUDITORIUM
  hasProjector: boolean('has_projector').default(true).notNull(),
  isShared: boolean('is_shared').default(false).notNull(),
});

export const laboratories = pgTable('laboratories', {
  id: serial('id').primaryKey(),
  institutionId: integer('institution_id')
    .references(() => institutions.id)
    .notNull(),
  departmentId: integer('department_id').references(() => departments.id, {
    onDelete: 'set null',
  }),
  labCode: text('lab_code').notNull().unique(),
  name: text('name').notNull(),
  building: text('building').notNull(),
  capacity: integer('capacity').notNull(),
  labType: text('lab_type').notNull(),
  equipmentSummary: text('equipment_summary').default('').notNull(),
  isShared: boolean('is_shared').default(false).notNull(),
});

export const timeSlots = pgTable(
  'time_slots',
  {
    id: serial('id').primaryKey(),
    institutionId: integer('institution_id')
      .references(() => institutions.id)
      .notNull(),
    slotNumber: integer('slot_number').notNull(),
    label: text('label').notNull(),
    startTime: text('start_time').notNull(),
    endTime: text('end_time').notNull(),
    isBreak: boolean('is_break').default(false).notNull(),
    breakName: text('break_name'),
    isUndesirable: boolean('is_undesirable').default(false).notNull(),
  },
  (table) => [uniqueIndex('inst_slot_num_idx').on(table.institutionId, table.slotNumber)],
);

export const academicCalendar = pgTable('academic_calendar', {
  id: serial('id').primaryKey(),
  academicYearId: integer('academic_year_id')
    .references(() => academicYears.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  eventType: text('event_type').notNull(), // HOLIDAY | EXAM | FIXED_ACTIVITY | CONVOCATION
  eventDate: text('event_date').notNull(),
  dayOfWeek: text('day_of_week'),
  slotNumber: integer('slot_number'),
  affectsAllDepartments: boolean('affects_all_departments').default(true).notNull(),
  departmentId: integer('department_id').references(() => departments.id, {
    onDelete: 'set null',
  }),
  description: text('description').default('').notNull(),
});

export const timetableVersions = pgTable('timetable_versions', {
  id: serial('id').primaryKey(),
  academicYearId: integer('academic_year_id')
    .references(() => academicYears.id)
    .notNull(),
  departmentId: integer('department_id')
    .references(() => departments.id)
    .notNull(),
  sectionId: integer('section_id')
    .references(() => sections.id)
    .notNull(),
  versionNumber: integer('version_number').default(1).notNull(),
  title: text('title').notNull(),
  status: text('status').default('DRAFT').notNull(),
  qualityScore: integer('quality_score').default(0).notNull(),
  conflictCount: integer('conflict_count').default(0).notNull(),
  hardConstraintsPassed: boolean('hard_constraints_passed').default(false).notNull(),
  softScoreBreakdown: jsonb('soft_score_breakdown').$type<Record<string, number>>(),
  unscheduledReport: jsonb('unscheduled_report').$type<Array<{ subjectCode: string; reason: string }>>(),
  parentVersionId: integer('parent_version_id'),
  createdById: integer('created_by_id')
    .references(() => users.id)
    .notNull(),
  publishedById: integer('published_by_id').references(() => users.id),
  publishedAt: timestamp('published_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const timetableEntries = pgTable('timetable_entries', {
  id: serial('id').primaryKey(),
  timetableVersionId: integer('timetable_version_id')
    .references(() => timetableVersions.id, { onDelete: 'cascade' })
    .notNull(),
  dayOfWeek: text('day_of_week').notNull(),
  slotNumber: integer('slot_number').notNull(),
  durationSlots: integer('duration_slots').default(1).notNull(),
  subjectId: integer('subject_id').references(() => subjects.id, {
    onDelete: 'cascade',
  }),
  facultyId: integer('faculty_id').references(() => faculty.id, {
    onDelete: 'set null',
  }),
  classroomId: integer('classroom_id').references(() => classrooms.id, {
    onDelete: 'set null',
  }),
  laboratoryId: integer('laboratory_id').references(() => laboratories.id, {
    onDelete: 'set null',
  }),
  entryType: text('entry_type').notNull(), // THEORY | PRACTICAL | TUTORIAL | FIXED_EVENT
  isLocked: boolean('is_locked').default(false).notNull(),
  notes: text('notes').default('').notNull(),
});

export const timetableSubmissions = pgTable('timetable_submissions', {
  id: serial('id').primaryKey(),
  timetableVersionId: integer('timetable_version_id')
    .references(() => timetableVersions.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  submittedById: integer('submitted_by_id')
    .references(() => users.id)
    .notNull(),
  currentStage: text('current_stage').notNull(),
  status: text('status').notNull(),
  summaryNotes: text('summary_notes').default('').notNull(),
  submittedAt: timestamp('submitted_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const approvalRecords = pgTable('approval_records', {
  id: serial('id').primaryKey(),
  submissionId: integer('submission_id')
    .references(() => timetableSubmissions.id, { onDelete: 'cascade' })
    .notNull(),
  timetableVersionId: integer('timetable_version_id')
    .references(() => timetableVersions.id, { onDelete: 'cascade' })
    .notNull(),
  stage: text('stage').notNull(),
  actorUserId: integer('actor_user_id')
    .references(() => users.id)
    .notNull(),
  actorRoleCode: text('actor_role_code').notNull(),
  action: text('action').notNull(),
  remarks: text('remarks').default('').notNull(),
  digitalSignatureHash: text('digital_signature_hash').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const notifications = pgTable('notifications', {
  id: serial('id').primaryKey(),
  recipientUserId: integer('recipient_user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  message: text('message').notNull(),
  category: text('category').notNull(),
  relatedVersionId: integer('related_version_id'),
  isRead: boolean('is_read').default(false).notNull(),
  emailDispatched: boolean('email_dispatched').default(true).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const auditLogs = pgTable('audit_logs', {
  id: serial('id').primaryKey(),
  actorUserId: integer('actor_user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  actorEmail: text('actor_email').notNull(),
  actorRole: text('actor_role').notNull(),
  action: text('action').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: text('entity_id').notNull(),
  details: jsonb('details').$type<Record<string, unknown>>(),
  ipAddress: text('ip_address').default('internal').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const scheduleAdjustments = pgTable('schedule_adjustments', {
  id: serial('id').primaryKey(),
  timetableVersionId: integer('timetable_version_id')
    .references(() => timetableVersions.id, { onDelete: 'cascade' })
    .notNull(),
  timetableEntryId: integer('timetable_entry_id').references(() => timetableEntries.id, {
    onDelete: 'set null',
  }),
  departmentId: integer('department_id')
    .references(() => departments.id, { onDelete: 'cascade' })
    .notNull(),
  sectionId: integer('section_id')
    .references(() => sections.id, { onDelete: 'cascade' })
    .notNull(),
  adjustmentType: text('adjustment_type').notNull(), // SUBSTITUTION | RESCHEDULE | ROOM_SWAP | CANCELLATION
  effectiveDate: text('effective_date').notNull(),
  originalDay: text('original_day').notNull(),
  originalSlot: integer('original_slot').notNull(),
  durationSlots: integer('duration_slots').default(1).notNull(),
  subjectId: integer('subject_id').references(() => subjects.id, {
    onDelete: 'set null',
  }),
  originalFacultyId: integer('original_faculty_id').references(() => faculty.id, {
    onDelete: 'set null',
  }),
  replacementFacultyId: integer('replacement_faculty_id').references(() => faculty.id, {
    onDelete: 'set null',
  }),
  targetDay: text('target_day'),
  targetSlot: integer('target_slot'),
  targetClassroomId: integer('target_classroom_id').references(() => classrooms.id, {
    onDelete: 'set null',
  }),
  targetLaboratoryId: integer('target_laboratory_id').references(() => laboratories.id, {
    onDelete: 'set null',
  }),
  reason: text('reason').notNull(),
  status: text('status').default('PENDING_APPROVAL').notNull(), // PENDING_APPROVAL | APPROVED | REJECTED | CANCELLED
  requestedById: integer('requested_by_id')
    .references(() => users.id)
    .notNull(),
  reviewedById: integer('reviewed_by_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  reviewRemarks: text('review_remarks').default('').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  reviewedAt: timestamp('reviewed_at'),
});

export const roomBookings = pgTable('room_bookings', {
  id: serial('id').primaryKey(),
  resourceKind: text('resource_kind').notNull(), // CLASSROOM | LABORATORY
  classroomId: integer('classroom_id').references(() => classrooms.id, {
    onDelete: 'cascade',
  }),
  laboratoryId: integer('laboratory_id').references(() => laboratories.id, {
    onDelete: 'cascade',
  }),
  departmentId: integer('department_id').references(() => departments.id, {
    onDelete: 'set null',
  }),
  bookingDate: text('booking_date').notNull(), // YYYY-MM-DD
  dayOfWeek: text('day_of_week').notNull(), // MON | TUE | WED | THU | FRI
  slotNumber: integer('slot_number').notNull(),
  durationSlots: integer('duration_slots').default(1).notNull(),
  purposeTitle: text('purpose_title').notNull(),
  bookingType: text('booking_type').default('EXTRA_LECTURE').notNull(), // EXTRA_LECTURE | VIVA_SEMINAR | DEPT_MEETING | MAKEUP_LAB | WORKSHOP
  expectedAttendees: integer('expected_attendees').default(30).notNull(),
  status: text('status').default('PENDING_APPROVAL').notNull(), // PENDING_APPROVAL | APPROVED | REJECTED | CANCELLED
  requestedById: integer('requested_by_id')
    .references(() => users.id)
    .notNull(),
  reviewedById: integer('reviewed_by_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  notes: text('notes').default('').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  reviewedAt: timestamp('reviewed_at'),
});

export const facultyLeaveRequests = pgTable('faculty_leave_requests', {
  id: serial('id').primaryKey(),
  facultyId: integer('faculty_id')
    .references(() => faculty.id, { onDelete: 'cascade' })
    .notNull(),
  departmentId: integer('department_id')
    .references(() => departments.id, { onDelete: 'cascade' })
    .notNull(),
  leaveType: text('leave_type').default('CASUAL').notNull(), // CASUAL | MEDICAL | ACADEMIC_DUTY | CONFERENCE | PERSONAL
  startDate: text('start_date').notNull(), // YYYY-MM-DD
  endDate: text('end_date').notNull(), // YYYY-MM-DD
  reason: text('reason').notNull(),
  affectedSessionsCount: integer('affected_sessions_count').default(0).notNull(),
  proposedCoverage: jsonb('proposed_coverage').$type<
    Array<{
      effectiveDate: string;
      dayOfWeek: string;
      slotNumber: number;
      timetableVersionId: number;
      timetableEntryId: number;
      sectionId: number;
      sectionName: string;
      subjectCode: string;
      subjectName: string;
      replacementFacultyId: number | null;
      replacementFacultyName: string | null;
      action: 'SUBSTITUTE' | 'CANCEL';
    }>
  >(),
  status: text('status').default('PENDING_APPROVAL').notNull(), // PENDING_APPROVAL | APPROVED | REJECTED | CANCELLED
  requestedById: integer('requested_by_id')
    .references(() => users.id)
    .notNull(),
  reviewedById: integer('reviewed_by_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  reviewRemarks: text('review_remarks').default('').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  reviewedAt: timestamp('reviewed_at'),
});

export const usersRelations = relations(users, ({ many }) => ({
  roleAssignments: many(userRoleAssignments),
}));

export const departmentsRelations = relations(departments, ({ many }) => ({
  semesters: many(semesters),
  sections: many(sections),
  facultyMembers: many(faculty),
  subjects: many(subjects),
}));

export const timetableVersionsRelations = relations(timetableVersions, ({ many, one }) => ({
  entries: many(timetableEntries),
  department: one(departments, {
    fields: [timetableVersions.departmentId],
    references: [departments.id],
  }),
  section: one(sections, {
    fields: [timetableVersions.sectionId],
    references: [sections.id],
  }),
}));
