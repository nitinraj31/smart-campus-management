export type RoleCode =
  | 'DEPT_COORDINATOR'
  | 'INSTITUTE_COORDINATOR'
  | 'HOD'
  | 'ACADEMIC_DEAN'
  | 'PRINCIPAL'
  | 'FACULTY'
  | 'STUDENT';

export type TimetableStatus =
  | 'DRAFT'
  | 'SUBMITTED_TO_INSTITUTE'
  | 'INSTITUTE_REVIEW'
  | 'FORWARDED_TO_HOD'
  | 'HOD_REVIEW'
  | 'FORWARDED_TO_DEAN'
  | 'DEAN_REVIEW'
  | 'FORWARDED_TO_PRINCIPAL'
  | 'PRINCIPAL_REVIEW'
  | 'APPROVED'
  | 'PUBLISHED'
  | 'RETURNED_FOR_CORRECTION'
  | 'REJECTED'
  | 'SUPERSEDED';

export type ApprovalStage =
  | 'DEPARTMENT_COORDINATOR'
  | 'INSTITUTE_COORDINATOR'
  | 'HOD'
  | 'ACADEMIC_DEAN'
  | 'PRINCIPAL'
  | 'PUBLISHED';

export type ApprovalAction =
  | 'SUBMIT'
  | 'START_REVIEW'
  | 'APPROVE_FORWARD'
  | 'RETURN_FOR_CORRECTION'
  | 'REJECT'
  | 'APPROVE_FINAL'
  | 'PUBLISH';

export type DayOfWeek = 'MON' | 'TUE' | 'WED' | 'THU' | 'FRI' | 'SAT';

export interface SchedulerTimeSlot {
  slotNumber: number;
  label: string;
  startTime: string;
  endTime: string;
  isBreak: boolean;
  breakName?: string | null;
  isUndesirable: boolean;
}

export interface SchedulerSubjectInput {
  id: number;
  code: string;
  name: string;
  category: string;
  subjectType: string;
  lectureHoursPerWeek: number;
  practicalHoursPerWeek: number;
  practicalBlockDuration: number;
  requiredLabType?: string | null;
}

export interface SchedulerFacultyInput {
  facultyId: number;
  facultyName: string;
  subjectId: number;
  maxWeeklyHours: number;
  maxDailyHours: number;
  unavailableSlots: Array<{ dayOfWeek: DayOfWeek; slotNumber: number }>;
  externalBusySlots: Array<{ dayOfWeek: DayOfWeek; slotNumber: number; source: string }>;
}

export interface SchedulerRoomInput {
  id: number;
  code: string;
  name: string;
  capacity: number;
  roomType: string;
  isLab: boolean;
  labType?: string | null;
  externalBusySlots: Array<{ dayOfWeek: DayOfWeek; slotNumber: number; source: string }>;
}

export interface SchedulerFixedEvent {
  dayOfWeek: DayOfWeek;
  slotNumber: number;
  title: string;
}

export interface ScheduleEntryCandidate {
  dayOfWeek: DayOfWeek;
  slotNumber: number;
  durationSlots: number;
  subjectId: number | null;
  subjectCode?: string;
  subjectName?: string;
  facultyId: number | null;
  facultyName?: string;
  classroomId: number | null;
  classroomCode?: string;
  laboratoryId: number | null;
  laboratoryCode?: string;
  entryType: 'THEORY' | 'PRACTICAL' | 'TUTORIAL' | 'FIXED_EVENT';
  isLocked?: boolean;
  notes?: string;
}

export interface ConflictItem {
  severity: 'HARD' | 'SOFT';
  code: string;
  message: string;
  dayOfWeek?: DayOfWeek;
  slotNumber?: number;
  entryIndex?: number;
}

export interface SoftScoreBreakdown {
  facultyBalance: number;
  studentLoadBalance: number;
  gapMinimization: number;
  weeklySpread: number;
  timePreference: number;
  roomFit: number;
}

export interface ValidationResult {
  valid: boolean;
  hardConflicts: ConflictItem[];
  softWarnings: ConflictItem[];
  qualityScore: number;
  breakdown: SoftScoreBreakdown;
}

export interface GeneratedAlternative {
  strategyName: string;
  strategyDescription: string;
  entries: ScheduleEntryCandidate[];
  validation: ValidationResult;
  unscheduled: Array<{ subjectCode: string; subjectName: string; hoursMissing: number; reason: string }>;
}

export interface SchedulerContext {
  workingDays: DayOfWeek[];
  timeSlots: SchedulerTimeSlot[];
  sectionId: number;
  sectionName: string;
  studentCount: number;
  subjects: SchedulerSubjectInput[];
  facultyAssignments: SchedulerFacultyInput[];
  classrooms: SchedulerRoomInput[];
  laboratories: SchedulerRoomInput[];
  fixedEvents: SchedulerFixedEvent[];
}
