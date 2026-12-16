import type {
  ApprovalAction,
  ApprovalStage,
  RoleCode,
  TimetableStatus,
} from './types.ts';

export interface TransitionInput {
  currentStatus: TimetableStatus;
  action: ApprovalAction;
  actorRole: RoleCode;
  actorDepartmentId: number | null;
  targetDepartmentId: number;
  remarks?: string;
  hardConstraintsPassed?: boolean;
  conflictCount?: number;
}

export interface TransitionResult {
  allowed: boolean;
  nextStatus?: TimetableStatus;
  nextStage?: ApprovalStage;
  requiresRemarks?: boolean;
  restartsWorkflow?: boolean;
  reason?: string;
}

export const APPROVAL_STAGE_ORDER: ApprovalStage[] = [
  'DEPARTMENT_COORDINATOR',
  'INSTITUTE_COORDINATOR',
  'HOD',
  'ACADEMIC_DEAN',
  'PRINCIPAL',
  'PUBLISHED',
];

export const STAGE_LABELS: Record<ApprovalStage, string> = {
  DEPARTMENT_COORDINATOR: 'Department Coordinator',
  INSTITUTE_COORDINATOR: 'Institute Coordinator',
  HOD: 'Head of Department',
  ACADEMIC_DEAN: 'Academic Dean',
  PRINCIPAL: 'Principal',
  PUBLISHED: 'Published',
};

export const STATUS_TO_STAGE: Record<TimetableStatus, ApprovalStage> = {
  DRAFT: 'DEPARTMENT_COORDINATOR',
  RETURNED_FOR_CORRECTION: 'DEPARTMENT_COORDINATOR',
  REJECTED: 'DEPARTMENT_COORDINATOR',
  SUBMITTED_TO_INSTITUTE: 'INSTITUTE_COORDINATOR',
  INSTITUTE_REVIEW: 'INSTITUTE_COORDINATOR',
  FORWARDED_TO_HOD: 'HOD',
  HOD_REVIEW: 'HOD',
  FORWARDED_TO_DEAN: 'ACADEMIC_DEAN',
  DEAN_REVIEW: 'ACADEMIC_DEAN',
  FORWARDED_TO_PRINCIPAL: 'PRINCIPAL',
  PRINCIPAL_REVIEW: 'PRINCIPAL',
  APPROVED: 'PRINCIPAL',
  PUBLISHED: 'PUBLISHED',
  SUPERSEDED: 'PUBLISHED',
};

function isDepartmentScopedRole(role: RoleCode): boolean {
  return role === 'DEPT_COORDINATOR' || role === 'HOD';
}

export function evaluateApprovalTransition(input: TransitionInput): TransitionResult {
  const {
    currentStatus,
    action,
    actorRole,
    actorDepartmentId,
    targetDepartmentId,
    remarks = '',
    hardConstraintsPassed = true,
    conflictCount = 0,
  } = input;

  if (currentStatus === 'SUPERSEDED') {
    return { allowed: false, reason: 'Superseded timetable versions are immutable.' };
  }

  if (actorRole === 'FACULTY' || actorRole === 'STUDENT') {
    return { allowed: false, reason: 'Faculty and students cannot execute approval actions.' };
  }

  if (isDepartmentScopedRole(actorRole) && actorDepartmentId !== targetDepartmentId) {
    return {
      allowed: false,
      reason: 'Department-level authority is restricted to the assigned department.',
    };
  }

  const trimmedRemarks = remarks.trim();

  if (action === 'SUBMIT') {
    if (actorRole !== 'DEPT_COORDINATOR') {
      return { allowed: false, reason: 'Only the Department Coordinator can submit timetables.' };
    }
    if (
      currentStatus !== 'DRAFT' &&
      currentStatus !== 'RETURNED_FOR_CORRECTION' &&
      currentStatus !== 'REJECTED'
    ) {
      return {
        allowed: false,
        reason: `Cannot submit from status ${currentStatus}.`,
      };
    }
    if (!hardConstraintsPassed || conflictCount > 0) {
      return {
        allowed: false,
        reason: 'Timetable must pass all hard constraints with 0 conflicts before submission.',
      };
    }
    const restartsWorkflow =
      currentStatus === 'RETURNED_FOR_CORRECTION' || currentStatus === 'REJECTED';
    return {
      allowed: true,
      nextStatus: 'SUBMITTED_TO_INSTITUTE',
      nextStage: 'INSTITUTE_COORDINATOR',
      restartsWorkflow,
    };
  }

  if (action === 'RETURN_FOR_CORRECTION' || action === 'REJECT') {
    if (!trimmedRemarks) {
      return {
        allowed: false,
        requiresRemarks: true,
        reason: `Remarks are mandatory when executing ${action.toLowerCase().replace(/_/g, ' ')}.`,
      };
    }
    const nextStatus: TimetableStatus =
      action === 'RETURN_FOR_CORRECTION' ? 'RETURNED_FOR_CORRECTION' : 'REJECTED';

    if (
      actorRole === 'INSTITUTE_COORDINATOR' &&
      (currentStatus === 'SUBMITTED_TO_INSTITUTE' || currentStatus === 'INSTITUTE_REVIEW')
    ) {
      return { allowed: true, nextStatus, nextStage: 'DEPARTMENT_COORDINATOR' };
    }
    if (
      actorRole === 'HOD' &&
      (currentStatus === 'FORWARDED_TO_HOD' || currentStatus === 'HOD_REVIEW')
    ) {
      return { allowed: true, nextStatus, nextStage: 'DEPARTMENT_COORDINATOR' };
    }
    if (
      actorRole === 'ACADEMIC_DEAN' &&
      (currentStatus === 'FORWARDED_TO_DEAN' || currentStatus === 'DEAN_REVIEW')
    ) {
      return { allowed: true, nextStatus, nextStage: 'DEPARTMENT_COORDINATOR' };
    }
    if (
      actorRole === 'PRINCIPAL' &&
      (currentStatus === 'FORWARDED_TO_PRINCIPAL' || currentStatus === 'PRINCIPAL_REVIEW')
    ) {
      return { allowed: true, nextStatus, nextStage: 'DEPARTMENT_COORDINATOR' };
    }
    return {
      allowed: false,
      reason: `Role ${actorRole} cannot return or reject at stage ${currentStatus}.`,
    };
  }

  if (action === 'START_REVIEW') {
    if (actorRole === 'INSTITUTE_COORDINATOR' && currentStatus === 'SUBMITTED_TO_INSTITUTE') {
      return { allowed: true, nextStatus: 'INSTITUTE_REVIEW', nextStage: 'INSTITUTE_COORDINATOR' };
    }
    if (actorRole === 'HOD' && currentStatus === 'FORWARDED_TO_HOD') {
      return { allowed: true, nextStatus: 'HOD_REVIEW', nextStage: 'HOD' };
    }
    if (actorRole === 'ACADEMIC_DEAN' && currentStatus === 'FORWARDED_TO_DEAN') {
      return { allowed: true, nextStatus: 'DEAN_REVIEW', nextStage: 'ACADEMIC_DEAN' };
    }
    if (actorRole === 'PRINCIPAL' && currentStatus === 'FORWARDED_TO_PRINCIPAL') {
      return { allowed: true, nextStatus: 'PRINCIPAL_REVIEW', nextStage: 'PRINCIPAL' };
    }
    return { allowed: false, reason: `Cannot begin review for ${currentStatus} as ${actorRole}.` };
  }

  if (action === 'APPROVE_FORWARD') {
    if (
      actorRole === 'INSTITUTE_COORDINATOR' &&
      (currentStatus === 'SUBMITTED_TO_INSTITUTE' || currentStatus === 'INSTITUTE_REVIEW')
    ) {
      return { allowed: true, nextStatus: 'FORWARDED_TO_HOD', nextStage: 'HOD' };
    }
    if (
      actorRole === 'HOD' &&
      (currentStatus === 'FORWARDED_TO_HOD' || currentStatus === 'HOD_REVIEW')
    ) {
      return { allowed: true, nextStatus: 'FORWARDED_TO_DEAN', nextStage: 'ACADEMIC_DEAN' };
    }
    if (
      actorRole === 'ACADEMIC_DEAN' &&
      (currentStatus === 'FORWARDED_TO_DEAN' || currentStatus === 'DEAN_REVIEW')
    ) {
      return { allowed: true, nextStatus: 'FORWARDED_TO_PRINCIPAL', nextStage: 'PRINCIPAL' };
    }
    return {
      allowed: false,
      reason: `Sequential approval violation: ${actorRole} cannot forward from ${currentStatus}.`,
    };
  }

  if (action === 'APPROVE_FINAL') {
    if (actorRole !== 'PRINCIPAL') {
      return { allowed: false, reason: 'Only the Principal can authorize final timetable approval.' };
    }
    if (currentStatus !== 'FORWARDED_TO_PRINCIPAL' && currentStatus !== 'PRINCIPAL_REVIEW') {
      return {
        allowed: false,
        reason: 'Timetable must be forwarded by Academic Dean before Principal authorization.',
      };
    }
    return { allowed: true, nextStatus: 'APPROVED', nextStage: 'PRINCIPAL' };
  }

  if (action === 'PUBLISH') {
    if (actorRole !== 'PRINCIPAL') {
      return { allowed: false, reason: 'Only the Principal is authorized to publish timetables.' };
    }
    if (currentStatus !== 'APPROVED') {
      return {
        allowed: false,
        reason: 'Timetable must receive final Principal approval before publication.',
      };
    }
    return { allowed: true, nextStatus: 'PUBLISHED', nextStage: 'PUBLISHED' };
  }

  return { allowed: false, reason: 'Unsupported approval action.' };
}

export function getPermittedActions(
  currentStatus: TimetableStatus,
  actorRole: RoleCode,
  actorDepartmentId: number | null,
  targetDepartmentId: number,
): ApprovalAction[] {
  const candidates: ApprovalAction[] = [
    'SUBMIT',
    'START_REVIEW',
    'APPROVE_FORWARD',
    'APPROVE_FINAL',
    'PUBLISH',
    'RETURN_FOR_CORRECTION',
    'REJECT',
  ];

  return candidates.filter((action) => {
    const check = evaluateApprovalTransition({
      currentStatus,
      action,
      actorRole,
      actorDepartmentId,
      targetDepartmentId,
      remarks: 'validation-check',
      hardConstraintsPassed: true,
      conflictCount: 0,
    });
    return check.allowed;
  });
}
