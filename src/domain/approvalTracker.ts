import { STATUS_TO_STAGE } from './approvalStateMachine.ts';
import type { ApprovalStage, RoleCode, TimetableStatus } from './types.ts';

export type LevelNumber = 1 | 2 | 3 | 4 | 5;

export type MilestoneState =
  | 'COMPLETED'
  | 'ACTIVE'
  | 'RETURNED'
  | 'REJECTED'
  | 'PENDING';

export interface SignerAuditRecord {
  id: number;
  stage: string;
  stageLabel: string;
  actorName: string;
  actorEmail: string;
  actorRoleCode: string;
  action: string;
  remarks: string;
  digitalSignatureHash: string;
  createdAt: string;
}

export interface StageAuthorityPerson {
  fullName: string;
  email: string;
  designation: string;
  departmentCode: string | null;
}

export interface ApprovalLevelDefinition {
  level: LevelNumber;
  stage: Exclude<ApprovalStage, 'PUBLISHED'>;
  roleCode: RoleCode;
  title: string;
  shortTitle: string;
  scopeDescription: string;
}

export const FIVE_APPROVAL_LEVELS: ApprovalLevelDefinition[] = [
  {
    level: 1,
    stage: 'DEPARTMENT_COORDINATOR',
    roleCode: 'DEPT_COORDINATOR',
    title: 'Department Coordinator',
    shortTitle: 'Dept Coord',
    scopeDescription:
      'Generates schedules, resolves hard section conflicts, and submits verified department drafts.',
  },
  {
    level: 2,
    stage: 'INSTITUTE_COORDINATOR',
    roleCode: 'INSTITUTE_COORDINATOR',
    title: 'Institute Coordinator',
    shortTitle: 'Institute Coord',
    scopeDescription:
      'Coordinates shared lecture halls, central laboratories, and cross-department faculty allocations.',
  },
  {
    level: 3,
    stage: 'HOD',
    roleCode: 'HOD',
    title: 'Head of Department (HOD)',
    shortTitle: 'HOD',
    scopeDescription:
      'Audits department subject hour requirements, practical blocks, and faculty workload ceilings.',
  },
  {
    level: 4,
    stage: 'ACADEMIC_DEAN',
    roleCode: 'ACADEMIC_DEAN',
    title: 'Academic Dean',
    shortTitle: 'Academic Dean',
    scopeDescription:
      'Verifies institutional academic calendar compliance and cross-departmental quality balance.',
  },
  {
    level: 5,
    stage: 'PRINCIPAL',
    roleCode: 'PRINCIPAL',
    title: 'Principal',
    shortTitle: 'Principal',
    scopeDescription:
      'Grants final executive digital authorization and publishes schedules to student and faculty portals.',
  },
];

export interface LevelMilestoneNode {
  level: LevelNumber;
  stage: Exclude<ApprovalStage, 'PUBLISHED'>;
  roleCode: RoleCode;
  title: string;
  shortTitle: string;
  scopeDescription: string;
  state: MilestoneState;
  latestRecord: SignerAuditRecord | null;
  stageRecords: SignerAuditRecord[];
  assignedAuthorities: StageAuthorityPerson[];
}

export interface FiveLevelTrackerModel {
  levels: LevelMilestoneNode[];
  completedCount: number;
  progressPct: number;
  activeLevel: LevelNumber;
  publicationState: 'PENDING' | 'READY' | 'PUBLISHED' | 'SUPERSEDED';
  summaryLabel: string;
}

function getStageLevel(status: TimetableStatus): LevelNumber {
  const stage = STATUS_TO_STAGE[status] ?? 'DEPARTMENT_COORDINATOR';
  if (stage === 'DEPARTMENT_COORDINATOR') return 1;
  if (stage === 'INSTITUTE_COORDINATOR') return 2;
  if (stage === 'HOD') return 3;
  if (stage === 'ACADEMIC_DEAN') return 4;
  return 5; // PRINCIPAL or PUBLISHED
}

export function buildFiveLevelTracker(
  status: TimetableStatus,
  records: SignerAuditRecord[],
  stageAuthorities: Partial<Record<string, StageAuthorityPerson[]>> = {},
): FiveLevelTrackerModel {
  const activeLevel = getStageLevel(status);
  const isReturned = status === 'RETURNED_FOR_CORRECTION';
  const isRejected = status === 'REJECTED';
  const isApprovedOrPublished = status === 'APPROVED' || status === 'PUBLISHED' || status === 'SUPERSEDED';

  let completedCount = 0;
  if (status === 'PUBLISHED' || status === 'APPROVED' || status === 'SUPERSEDED') {
    completedCount = 5;
  } else if (isReturned || isRejected || status === 'DRAFT') {
    completedCount = 0;
  } else {
    completedCount = activeLevel - 1;
  }

  const levels: LevelMilestoneNode[] = FIVE_APPROVAL_LEVELS.map((def) => {
    const stageRecords = records.filter((r) =>
      def.stage === 'PRINCIPAL'
        ? r.stage === 'PRINCIPAL' || r.stage === 'PUBLISHED'
        : r.stage === def.stage,
    );
    const latestRecord = stageRecords.length > 0 ? stageRecords[stageRecords.length - 1] : null;

    let state: MilestoneState = 'PENDING';
    if (isApprovedOrPublished || def.level <= completedCount) {
      state = 'COMPLETED';
    } else if (def.level === activeLevel) {
      if (isReturned) state = 'RETURNED';
      else if (isRejected) state = 'REJECTED';
      else state = 'ACTIVE';
    }

    return {
      ...def,
      state,
      latestRecord,
      stageRecords,
      assignedAuthorities: stageAuthorities[def.stage] ?? [],
    };
  });

  const progressPct = Math.round((completedCount / 5) * 100);

  let publicationState: FiveLevelTrackerModel['publicationState'] = 'PENDING';
  if (status === 'PUBLISHED') publicationState = 'PUBLISHED';
  else if (status === 'SUPERSEDED') publicationState = 'SUPERSEDED';
  else if (status === 'APPROVED') publicationState = 'READY';

  let summaryLabel = `Level ${activeLevel} of 5 · Awaiting ${FIVE_APPROVAL_LEVELS[activeLevel - 1].title}`;
  if (status === 'PUBLISHED') {
    summaryLabel = '5 of 5 Levels Authorized · Live on Portals';
  } else if (status === 'APPROVED') {
    summaryLabel = '5 of 5 Levels Authorized · Ready for Portal Publication';
  } else if (status === 'SUPERSEDED') {
    summaryLabel = 'Superseded by Newer Authorized Version';
  } else if (isReturned) {
    summaryLabel = 'Returned to Level 1 · Revision Required Before Resubmission';
  } else if (isRejected) {
    summaryLabel = 'Rejected · Returned to Level 1 Department Coordinator';
  } else if (status === 'DRAFT') {
    summaryLabel = 'Level 1 of 5 · Draft Preparation at Department Coordinator';
  }

  return {
    levels,
    completedCount,
    progressPct,
    activeLevel,
    publicationState,
    summaryLabel,
  };
}

export interface PipelineDossierInput {
  id: number;
  title: string;
  departmentCode: string;
  departmentName: string;
  sectionName: string;
  versionNumber: number;
  status: TimetableStatus;
  qualityScore: number;
  conflictCount: number;
  updatedAt: string;
  signOffCount?: number;
}

export interface PipelineLevelBreakdown {
  level: LevelNumber;
  title: string;
  shortTitle: string;
  count: number;
}

export function computePipelineOverview(dossiers: PipelineDossierInput[]) {
  const activeDossiers = dossiers.filter((d) => d.status !== 'SUPERSEDED');
  const levelCounts: PipelineLevelBreakdown[] = FIVE_APPROVAL_LEVELS.map((def) => ({
    level: def.level,
    title: def.title,
    shortTitle: def.shortTitle,
    count: activeDossiers.filter(
      (d) =>
        d.status !== 'PUBLISHED' &&
        d.status !== 'APPROVED' &&
        getStageLevel(d.status) === def.level,
    ).length,
  }));

  const publishedCount = activeDossiers.filter(
    (d) => d.status === 'PUBLISHED' || d.status === 'APPROVED',
  ).length;

  return {
    totalActive: activeDossiers.length,
    publishedCount,
    levelCounts,
  };
}
