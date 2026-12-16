import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  FileCheck2,
  Globe,
  KeyRound,
  RotateCcw,
  Search,
  ShieldCheck,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import {
  buildFiveLevelTracker,
  type LevelMilestoneNode,
  type LevelNumber,
  type MilestoneState,
  type SignerAuditRecord,
  type StageAuthorityPerson,
} from '../domain/approvalTracker.ts';
import type { ApprovalAction, TimetableStatus } from '../domain/types.ts';

interface ApprovalWorkflowTrackerProps {
  versionId: number;
  status: TimetableStatus;
  approvalRecords: SignerAuditRecord[];
  stageAuthorities?: Partial<Record<string, StageAuthorityPerson[]>>;
  permittedActions?: ApprovalAction[];
  onTriggerAction?: (action: ApprovalAction) => void;
}

const STATE_CONFIG: Record<
  MilestoneState,
  {
    label: string;
    cardStyle: string;
    badgeStyle: string;
    icon: typeof CheckCircle2;
  }
> = {
  COMPLETED: {
    label: 'Verified',
    cardStyle: 'bg-[#F6FEF9] border-[#ABEFC6] hover:border-[#027A48]',
    badgeStyle: 'bg-[#ECFDF3] text-[#027A48] border-[#ABEFC6]',
    icon: CheckCircle2,
  },
  ACTIVE: {
    label: 'In Review',
    cardStyle: 'bg-[#F0F9FF] border-[#84CAFF] hover:border-[#175CD3]',
    badgeStyle: 'bg-[#EFF8FF] text-[#175CD3] border-[#B2DDFF]',
    icon: Clock,
  },
  RETURNED: {
    label: 'Returned',
    cardStyle: 'bg-[#FFFAEB] border-[#FEDF89] hover:border-[#B54708]',
    badgeStyle: 'bg-[#FFFAEB] text-[#B54708] border-[#FEDF89]',
    icon: RotateCcw,
  },
  REJECTED: {
    label: 'Rejected',
    cardStyle: 'bg-[#FEF3F2] border-[#FECDCA] hover:border-[#B42318]',
    badgeStyle: 'bg-[#FEF3F2] text-[#B42318] border-[#FECDCA]',
    icon: XCircle,
  },
  PENDING: {
    label: 'Queued',
    cardStyle: 'bg-[#FCFCFD] border-[#E4E7EC] hover:border-[#98A2B3]',
    badgeStyle: 'bg-[#F2F4F7] text-[#475467] border-[#D0D5DD]',
    icon: Clock,
  },
};

const ACTION_BUTTON_META: Record<
  string,
  { label: string; style: string; icon: typeof CheckCircle2 }
> = {
  SUBMIT: {
    label: 'Submit to Institute',
    style: 'bg-[#142B4A] text-white hover:bg-[#1E3D66]',
    icon: CheckCircle2,
  },
  APPROVE_FORWARD: {
    label: 'Approve & Forward',
    style: 'bg-[#168C88] text-white hover:bg-[#137975]',
    icon: CheckCircle2,
  },
  APPROVE_FINAL: {
    label: 'Authorize Final Approval',
    style: 'bg-[#027A48] text-white hover:bg-[#05603A]',
    icon: ShieldCheck,
  },
  PUBLISH: {
    label: 'Publish to Portals',
    style: 'bg-[#175CD3] text-white hover:bg-[#1849A9]',
    icon: Globe,
  },
  RETURN_FOR_CORRECTION: {
    label: 'Return for Correction',
    style: 'bg-[#FFFAEB] text-[#B54708] border border-[#FEDF89] hover:bg-[#FEF0C7]',
    icon: RotateCcw,
  },
  REJECT: {
    label: 'Reject with Remarks',
    style: 'bg-[#FEF3F2] text-[#B42318] border border-[#FECDCA] hover:bg-[#FEE4E2]',
    icon: XCircle,
  },
};

function getActionBadgeStyle(action: string): string {
  if (action === 'APPROVE_FINAL' || action === 'PUBLISH' || action === 'APPROVE_FORWARD') {
    return 'bg-[#ECFDF3] text-[#027A48] border-[#ABEFC6]';
  }
  if (action === 'SUBMIT') {
    return 'bg-[#EFF8FF] text-[#175CD3] border-[#B2DDFF]';
  }
  if (action === 'RETURN_FOR_CORRECTION') {
    return 'bg-[#FFFAEB] text-[#B54708] border-[#FEDF89]';
  }
  if (action === 'REJECT') {
    return 'bg-[#FEF3F2] text-[#B42318] border-[#FECDCA]';
  }
  return 'bg-[#F2F4F7] text-[#344054] border-[#D0D5DD]';
}

function stageToLevelNumber(stage: string): LevelNumber {
  if (stage === 'DEPARTMENT_COORDINATOR') return 1;
  if (stage === 'INSTITUTE_COORDINATOR') return 2;
  if (stage === 'HOD') return 3;
  if (stage === 'ACADEMIC_DEAN') return 4;
  return 5;
}

export function ApprovalWorkflowTracker({
  versionId,
  status,
  approvalRecords,
  stageAuthorities,
  permittedActions = [],
  onTriggerAction,
}: ApprovalWorkflowTrackerProps) {
  const tracker = useMemo(
    () => buildFiveLevelTracker(status, approvalRecords, stageAuthorities),
    [status, approvalRecords, stageAuthorities],
  );

  const [selectedLevel, setSelectedLevel] = useState<LevelNumber>(tracker.activeLevel);
  const [trailScope, setTrailScope] = useState<'ALL' | 'SELECTED'>('ALL');
  const [trailSearch, setTrailSearch] = useState('');
  const [copiedId, setCopiedId] = useState<number | null>(null);

  useEffect(() => {
    setSelectedLevel(tracker.activeLevel);
    setTrailScope('ALL');
    setTrailSearch('');
  }, [versionId, tracker.activeLevel]);

  const selectedNode: LevelMilestoneNode =
    tracker.levels.find((lvl) => lvl.level === selectedLevel) ?? tracker.levels[0];

  const handleCopySignature = async (recordId: number, hash: string) => {
    try {
      await navigator.clipboard.writeText(hash);
      setCopiedId(recordId);
      setTimeout(() => {
        setCopiedId((curr) => (curr === recordId ? null : curr));
      }, 2000);
    } catch {
      setCopiedId(recordId);
      setTimeout(() => {
        setCopiedId((curr) => (curr === recordId ? null : curr));
      }, 2000);
    }
  };

  const filteredRecords = useMemo(() => {
    const query = trailSearch.trim().toLowerCase();
    const base =
      trailScope === 'SELECTED'
        ? selectedNode.stageRecords
        : approvalRecords;

    const matching = query
      ? base.filter(
          (r) =>
            r.actorName.toLowerCase().includes(query) ||
            r.actorEmail.toLowerCase().includes(query) ||
            r.stageLabel.toLowerCase().includes(query) ||
            r.action.toLowerCase().includes(query) ||
            r.remarks.toLowerCase().includes(query) ||
            r.digitalSignatureHash.toLowerCase().includes(query),
        )
      : base;

    return [...matching].reverse();
  }, [approvalRecords, selectedNode.stageRecords, trailScope, trailSearch]);

  const progressBarColor =
    status === 'PUBLISHED' || status === 'APPROVED'
      ? 'bg-[#027A48]'
      : status === 'RETURNED_FOR_CORRECTION'
        ? 'bg-[#B54708]'
        : status === 'REJECTED'
          ? 'bg-[#B42318]'
          : 'bg-[#168C88]';

  const publicationStatusMeta = {
    PUBLISHED: {
      label: 'Published Live',
      style: 'bg-[#ECFDF3] text-[#027A48] border-[#ABEFC6]',
      icon: Globe,
    },
    READY: {
      label: 'Ready for Publication',
      style: 'bg-[#EFF8FF] text-[#175CD3] border-[#B2DDFF]',
      icon: ShieldCheck,
    },
    SUPERSEDED: {
      label: 'Superseded Version',
      style: 'bg-[#F2F4F7] text-[#475467] border-[#D0D5DD]',
      icon: FileCheck2,
    },
    PENDING: {
      label: 'In Approval Pipeline',
      style: 'bg-[#F9FAFB] text-[#344054] border-[#E4E7EC]',
      icon: Clock,
    },
  }[tracker.publicationState];

  const PubIcon = publicationStatusMeta.icon;

  return (
    <div className="space-y-4">
      {/* 1. Milestone Progress Header & Segmented Bar */}
      <div className="bg-white border border-[#E4E7EC] rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-[#142B4A]">
                5-Level Academic Approval Workflow Tracker
              </h3>
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded border ${publicationStatusMeta.style}`}
              >
                <PubIcon className="w-3 h-3" />
                <span>{publicationStatusMeta.label}</span>
              </span>
            </div>
            <p className="text-xs text-[#667085] mt-1">{tracker.summaryLabel}</p>
          </div>

          <div className="flex items-baseline gap-3">
            <div className="text-right">
              <div className="text-[11px] text-[#667085] uppercase tracking-wide font-medium">
                Milestone Completion
              </div>
              <div className="text-sm font-mono font-bold text-[#142B4A] tabular-nums">
                {tracker.completedCount} / 5 Levels Verified ({tracker.progressPct}%)
              </div>
            </div>
          </div>
        </div>

        {/* Progress Bar */}
        <div className="space-y-1.5">
          <div
            role="progressbar"
            aria-label="Five-level institutional approval progress"
            aria-valuenow={tracker.progressPct}
            aria-valuemin={0}
            aria-valuemax={100}
            className="w-full h-2.5 bg-[#F2F4F7] rounded-full overflow-hidden border border-[#E4E7EC]"
          >
            <div
              className={`h-full transition-all duration-300 ${progressBarColor}`}
              style={{ width: `${Math.max(tracker.progressPct, status === 'DRAFT' ? 4 : 6)}%` }}
            />
          </div>
          <div className="flex justify-between text-[10px] font-mono text-[#667085] tabular-nums">
            <span>L1 Dept</span>
            <span>L2 Institute</span>
            <span>L3 HOD</span>
            <span>L4 Dean</span>
            <span>L5 Principal</span>
          </div>
        </div>

        {/* 2. Interactive 5-Level Milestone Nodes */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-2.5">
          {tracker.levels.map((node) => {
            const cfg = STATE_CONFIG[node.state];
            const StateIcon = cfg.icon;
            const isSelected = node.level === selectedLevel;
            const primaryAuthority = node.assignedAuthorities[0];

            return (
              <button
                key={node.level}
                type="button"
                onClick={() => setSelectedLevel(node.level)}
                aria-pressed={isSelected}
                className={`text-left p-3 rounded-lg border transition-all flex flex-col justify-between gap-2.5 ${
                  cfg.cardStyle
                } ${
                  isSelected
                    ? 'ring-2 ring-[#142B4A] ring-offset-1 shadow-xs'
                    : 'opacity-95 hover:opacity-100'
                }`}
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-[11px] font-mono font-bold text-[#355C7D] tabular-nums">
                      LEVEL 0{node.level}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-semibold rounded border ${cfg.badgeStyle}`}
                    >
                      <StateIcon className="w-2.5 h-2.5 shrink-0" />
                      <span>{cfg.label}</span>
                    </span>
                  </div>
                  <div className="text-xs font-semibold text-[#142B4A] leading-snug">
                    {node.title}
                  </div>
                </div>

                <div className="pt-2 border-t border-black/5 text-[11px] leading-tight">
                  {node.latestRecord ? (
                    <div className="space-y-0.5">
                      <div className="font-medium text-[#202A36] truncate">
                        {node.latestRecord.actorName}
                      </div>
                      <div className="font-mono text-[10px] text-[#667085] tabular-nums">
                        {new Date(node.latestRecord.createdAt).toLocaleDateString()}
                      </div>
                    </div>
                  ) : primaryAuthority ? (
                    <div className="space-y-0.5">
                      <div className="text-[#475467] truncate">
                        {primaryAuthority.fullName}
                      </div>
                      <div className="text-[10px] text-[#667085] truncate">
                        {node.state === 'ACTIVE' ? 'Current Reviewer' : 'Assigned Authority'}
                      </div>
                    </div>
                  ) : (
                    <div className="text-[10px] text-[#667085]">
                      {node.stageRecords.length} sign-offs
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>

        {/* 3. Selected Milestone Authority & Signer Detail Inspector */}
        <div className="p-4 rounded-lg bg-[#F9FAFB] border border-[#E4E7EC] space-y-3.5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#355C7D]">
                  Milestone 0{selectedNode.level} Inspector
                </span>
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded border ${STATE_CONFIG[selectedNode.state].badgeStyle}`}
                >
                  {STATE_CONFIG[selectedNode.state].label}
                </span>
              </div>
              <h4 className="text-sm font-bold text-[#142B4A]">{selectedNode.title}</h4>
              <p className="text-xs text-[#667085]">{selectedNode.scopeDescription}</p>
            </div>

            {/* Direct actions when viewing the active stage */}
            {selectedNode.level === tracker.activeLevel &&
              permittedActions.length > 0 &&
              onTriggerAction && (
                <div className="flex flex-wrap items-center gap-2 no-print">
                  {permittedActions.map((act) => {
                    const meta = ACTION_BUTTON_META[act];
                    if (!meta) return null;
                    const Icon = meta.icon;
                    return (
                      <button
                        key={act}
                        type="button"
                        onClick={() => onTriggerAction(act)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${meta.style}`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span>{meta.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {/* Assigned Authorities Card */}
            <div className="bg-white border border-[#E4E7EC] rounded-md p-3 space-y-2">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#355C7D]">
                <UserCheck className="w-3.5 h-3.5" />
                <span>Assigned Institutional Authority</span>
              </div>
              {selectedNode.assignedAuthorities.length === 0 ? (
                <p className="text-xs text-[#667085]">
                  No specific authority assigned for this level yet.
                </p>
              ) : (
                <div className="space-y-2">
                  {selectedNode.assignedAuthorities.map((person) => (
                    <div
                      key={person.email}
                      className="flex items-start justify-between gap-2 text-xs"
                    >
                      <div>
                        <div className="font-semibold text-[#142B4A]">{person.fullName}</div>
                        <div className="text-[#667085]">
                          {person.designation} · {person.email}
                        </div>
                      </div>
                      {person.departmentCode && (
                        <span className="px-1.5 py-0.5 text-[10px] font-mono font-semibold bg-[#F2F4F7] text-[#344054] rounded border border-[#E4E7EC]">
                          {person.departmentCode}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Latest Stage Signer Card */}
            <div className="bg-white border border-[#E4E7EC] rounded-md p-3 space-y-2">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#355C7D]">
                <KeyRound className="w-3.5 h-3.5" />
                <span>Latest Stage Sign-Off & Signature</span>
              </div>
              {selectedNode.latestRecord ? (
                <div className="space-y-1.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-[#142B4A]">
                      {selectedNode.latestRecord.actorName}
                    </span>
                    <span
                      className={`px-1.5 py-0.5 text-[10px] font-semibold rounded border ${getActionBadgeStyle(selectedNode.latestRecord.action)}`}
                    >
                      {selectedNode.latestRecord.action.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#667085]">
                    {selectedNode.latestRecord.actorEmail} ·{' '}
                    <span className="font-mono tabular-nums">
                      {new Date(selectedNode.latestRecord.createdAt).toLocaleString()}
                    </span>
                  </div>
                  {selectedNode.latestRecord.remarks && (
                    <div className="p-2 rounded bg-[#F9FAFB] border border-[#E4E7EC] text-[11px] text-[#344054]">
                      &ldquo;{selectedNode.latestRecord.remarks}&rdquo;
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <span className="font-mono text-[11px] text-[#355C7D] truncate">
                      Sig: {selectedNode.latestRecord.digitalSignatureHash}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopySignature(
                          selectedNode.latestRecord!.id,
                          selectedNode.latestRecord!.digitalSignatureHash,
                        )
                      }
                      className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium border border-[#D0D5DD] rounded bg-white text-[#344054] hover:bg-[#F9FAFB] shrink-0"
                    >
                      {copiedId === selectedNode.latestRecord.id ? (
                        <>
                          <Check className="w-3 h-3 text-[#027A48]" />
                          <span className="text-[#027A48]">Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>Copy Sig</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="text-xs text-[#667085] flex items-start gap-2 pt-0.5">
                  {selectedNode.state === 'RETURNED' || selectedNode.state === 'REJECTED' ? (
                    <AlertTriangle className="w-4 h-4 text-[#B54708] shrink-0 mt-0.5" />
                  ) : (
                    <Clock className="w-4 h-4 text-[#98A2B3] shrink-0 mt-0.5" />
                  )}
                  <span>
                    {selectedNode.state === 'ACTIVE'
                      ? `Currently queued at ${selectedNode.title}. No sign-off recorded for this active cycle yet.`
                      : `No cryptographic sign-off recorded at Level 0${selectedNode.level} yet.`}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 4. Filterable Signer Audit Trail */}
      <div className="bg-white border border-[#E4E7EC] rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-[#142B4A]">
              Signer Audit Trail & Digital Verification Log
            </h3>
            <p className="text-xs text-[#667085] mt-0.5">
              Immutable sequence of institutional transitions, reviewer remarks, and SHA-256 signature digests.
            </p>
          </div>
          <div className="text-xs font-mono font-semibold text-[#355C7D] tabular-nums">
            Showing {filteredRecords.length} of {approvalRecords.length} records
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 no-print">
          <div className="flex items-center gap-1 p-1 bg-[#F9FAFB] border border-[#E4E7EC] rounded-md">
            <button
              type="button"
              onClick={() => setTrailScope('ALL')}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                trailScope === 'ALL'
                  ? 'bg-[#142B4A] text-white'
                  : 'text-[#667085] hover:text-[#142B4A]'
              }`}
            >
              All 5 Levels ({approvalRecords.length})
            </button>
            <button
              type="button"
              onClick={() => setTrailScope('SELECTED')}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                trailScope === 'SELECTED'
                  ? 'bg-[#142B4A] text-white'
                  : 'text-[#667085] hover:text-[#142B4A]'
              }`}
            >
              Level 0{selectedLevel} Only ({selectedNode.stageRecords.length})
            </button>
          </div>

          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="w-3.5 h-3.5 text-[#98A2B3] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={trailSearch}
              onChange={(e) => setTrailSearch(e.target.value)}
              placeholder="Search signer, action, remarks, or signature..."
              aria-label="Search signer audit trail"
              className="w-full pl-8 pr-7 py-1.5 text-xs border border-[#D0D5DD] rounded-md focus:outline-none focus:border-[#142B4A]"
            />
            {trailSearch && (
              <button
                type="button"
                onClick={() => setTrailSearch('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[#667085] hover:text-[#142B4A]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {filteredRecords.length === 0 ? (
          <div className="p-5 rounded-md bg-[#F9FAFB] border border-[#E4E7EC] text-center text-xs text-[#667085]">
            {approvalRecords.length === 0
              ? 'This timetable draft has not entered the 5-level approval workflow yet.'
              : trailScope === 'SELECTED'
                ? `No audit records recorded specifically at Level 0${selectedLevel} (${selectedNode.title}) yet.`
                : 'No signer audit records match your search query.'}
          </div>
        ) : (
          <div className="divide-y divide-[#E4E7EC] border border-[#E4E7EC] rounded-md overflow-hidden">
            {filteredRecords.map((rec) => {
              const lvlNum = stageToLevelNumber(rec.stage);
              return (
                <div
                  key={rec.id}
                  className="p-3.5 bg-white hover:bg-[#FCFCFD] flex flex-wrap items-start justify-between gap-3 text-xs"
                >
                  <div className="space-y-1 min-w-[240px] flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-1.5 py-0.5 text-[10px] font-mono font-bold bg-[#F2F4F7] text-[#142B4A] rounded border border-[#D0D5DD] tabular-nums">
                        L0{lvlNum}
                      </span>
                      <span className="font-semibold text-[#142B4A]">{rec.stageLabel}</span>
                      <span
                        className={`px-1.5 py-0.5 text-[10px] font-semibold rounded border ${getActionBadgeStyle(rec.action)}`}
                      >
                        {rec.action.replace(/_/g, ' ')}
                      </span>
                    </div>
                    <div className="text-[#344054]">
                      Signed by <strong className="text-[#142B4A]">{rec.actorName}</strong>{' '}
                      <span className="text-[#667085]">({rec.actorEmail})</span>
                    </div>
                    {rec.remarks && (
                      <div className="text-[#475467] bg-[#F9FAFB] border border-[#E4E7EC] rounded px-2.5 py-1.5 mt-1">
                        Remarks: &ldquo;{rec.remarks}&rdquo;
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col items-end gap-1.5 font-mono text-[11px] text-[#667085] tabular-nums shrink-0">
                    <div>{new Date(rec.createdAt).toLocaleString()}</div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[#355C7D]">Sig: {rec.digitalSignatureHash}</span>
                      <button
                        type="button"
                        onClick={() => void handleCopySignature(rec.id, rec.digitalSignatureHash)}
                        aria-label={`Copy signature ${rec.digitalSignatureHash}`}
                        className="p-1 border border-[#E4E7EC] rounded hover:bg-[#F2F4F7] text-[#475467]"
                      >
                        {copiedId === rec.id ? (
                          <Check className="w-3 h-3 text-[#027A48]" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
