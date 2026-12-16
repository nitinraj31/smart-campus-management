import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  GitBranch,
  Globe,
  Layers,
  RotateCcw,
  Search,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { apiFetch } from '../services/api.ts';
import { getPermittedActions } from '../domain/approvalStateMachine.ts';
import {
  buildFiveLevelTracker,
  computePipelineOverview,
  type LevelNumber,
  type SignerAuditRecord,
  type StageAuthorityPerson,
} from '../domain/approvalTracker.ts';
import type { ApprovalAction, TimetableStatus, ValidationResult } from '../domain/types.ts';
import { ApprovalWorkflowTracker } from '../components/ApprovalWorkflowTracker.tsx';
import { StatusLabel } from '../components/StatusLabel.tsx';
import { TimetableGrid, type GridEntryItem, type GridSlotDef } from '../components/TimetableGrid.tsx';

interface TimetableSummary {
  id: number;
  title: string;
  departmentId: number;
  departmentCode: string;
  departmentName: string;
  sectionName: string;
  academicYearName: string;
  versionNumber: number;
  status: TimetableStatus;
  qualityScore: number;
  conflictCount: number;
  createdByName: string;
  updatedAt: string;
  signOffCount?: number;
}

interface ReviewDetail {
  version: TimetableSummary & { studentCount: number; signOffCount?: number };
  entries: GridEntryItem[];
  validation: ValidationResult;
  approvalRecords: SignerAuditRecord[];
  stageAuthorities?: Partial<Record<string, StageAuthorityPerson[]>>;
}

type WorkspaceTab = 'DOSSIER' | 'PIPELINE';
type PipelineStageFilter = 'ALL' | 'PUBLISHED' | LevelNumber;

export function ApprovalWorkspacePage() {
  const { session } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [list, setList] = useState<TimetableSummary[]>([]);
  const [slots, setSlots] = useState<GridSlotDef[]>([]);
  const [selectedId, setSelectedId] = useState<number>(0);
  const [detail, setDetail] = useState<ReviewDetail | null>(null);
  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceTab>('DOSSIER');
  const [filterMode, setFilterMode] = useState<'ALL' | 'ACTIONABLE'>('ALL');
  const [pipelineFilter, setPipelineFilter] = useState<PipelineStageFilter>('ALL');
  const [pipelineSearch, setPipelineSearch] = useState('');

  const [pendingAction, setPendingAction] = useState<ApprovalAction | null>(null);
  const [remarks, setRemarks] = useState('');
  const [processing, setProcessing] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadList = useCallback(async () => {
    const [tRes, rRes] = await Promise.all([
      apiFetch<{ timetables: TimetableSummary[] }>('/api/timetables'),
      apiFetch<{ timeSlots: GridSlotDef[] }>('/api/resources'),
    ]);
    setList(tRes.timetables);
    setSlots(rRes.timeSlots);

    const paramId = Number(searchParams.get('versionId') || 0);
    if (paramId && tRes.timetables.some((t) => t.id === paramId)) {
      setSelectedId(paramId);
    } else if (!selectedId && tRes.timetables[0]) {
      setSelectedId(tRes.timetables[0].id);
    }
  }, [searchParams, selectedId]);

  const loadDetail = useCallback(async (id: number) => {
    if (!id) return;
    const d = await apiFetch<ReviewDetail>(`/api/timetables/${id}`);
    setDetail(d);
  }, []);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  useEffect(() => {
    if (selectedId) void loadDetail(selectedId);
  }, [selectedId, loadDetail]);

  const user = session!.user;

  const filteredList = list.filter((item) => {
    if (filterMode === 'ALL') return true;
    const actions = getPermittedActions(
      item.status,
      user.roleCode,
      user.departmentId,
      item.departmentId,
    );
    return actions.length > 0;
  });

  const permittedActions = detail
    ? getPermittedActions(
        detail.version.status,
        user.roleCode,
        user.departmentId,
        detail.version.departmentId,
      ).filter((a) => a !== 'START_REVIEW')
    : [];

  const pipelineOverview = useMemo(() => computePipelineOverview(list), [list]);

  const pipelineRows = useMemo(() => {
    const q = pipelineSearch.trim().toLowerCase();
    return list
      .filter((item) => item.status !== 'SUPERSEDED')
      .map((item) => ({
        item,
        tracker: buildFiveLevelTracker(item.status, []),
      }))
      .filter(({ item, tracker }) => {
        if (q) {
          const matchesQuery =
            item.title.toLowerCase().includes(q) ||
            item.departmentName.toLowerCase().includes(q) ||
            item.departmentCode.toLowerCase().includes(q) ||
            item.sectionName.toLowerCase().includes(q);
          if (!matchesQuery) return false;
        }
        if (pipelineFilter === 'ALL') return true;
        if (pipelineFilter === 'PUBLISHED') {
          return item.status === 'PUBLISHED' || item.status === 'APPROVED';
        }
        return (
          item.status !== 'PUBLISHED' &&
          item.status !== 'APPROVED' &&
          tracker.activeLevel === pipelineFilter
        );
      });
  }, [list, pipelineFilter, pipelineSearch]);

  const activeDetailTracker = useMemo(
    () =>
      detail
        ? buildFiveLevelTracker(
            detail.version.status,
            detail.approvalRecords,
            detail.stageAuthorities,
          )
        : null,
    [detail],
  );

  const executeTransition = async () => {
    if (!detail || !pendingAction) return;
    setProcessing(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{ status: string }>(
        `/api/timetables/${detail.version.id}/transition`,
        {
          method: 'POST',
          body: JSON.stringify({ action: pendingAction, remarks }),
        },
      );
      setPendingAction(null);
      setRemarks('');
      await loadList();
      await loadDetail(detail.version.id);
      setFeedback({
        type: 'ok',
        text: `Workflow transitioned cleanly to ${res.status.replace(/_/g, ' ')}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Approval action failed',
      });
    } finally {
      setProcessing(false);
    }
  };

  const actionMeta: Record<
    string,
    { label: string; style: string; icon: typeof CheckCircle2; requiresRemarks: boolean }
  > = {
    SUBMIT: {
      label: 'Submit to Institute',
      style: 'bg-[#142B4A] text-white hover:bg-[#1E3D66]',
      icon: CheckCircle2,
      requiresRemarks: false,
    },
    APPROVE_FORWARD: {
      label: 'Approve & Forward',
      style: 'bg-[#168C88] text-white hover:bg-[#137975]',
      icon: CheckCircle2,
      requiresRemarks: false,
    },
    APPROVE_FINAL: {
      label: 'Authorize Final Approval',
      style: 'bg-[#027A48] text-white hover:bg-[#05603A]',
      icon: ShieldCheck,
      requiresRemarks: false,
    },
    PUBLISH: {
      label: 'Publish to Portals',
      style: 'bg-[#175CD3] text-white hover:bg-[#1849A9]',
      icon: Globe,
      requiresRemarks: false,
    },
    RETURN_FOR_CORRECTION: {
      label: 'Return for Correction',
      style: 'bg-[#FFFAEB] text-[#B54708] border border-[#FEDF89] hover:bg-[#FEF0C7]',
      icon: RotateCcw,
      requiresRemarks: true,
    },
    REJECT: {
      label: 'Reject with Remarks',
      style: 'bg-[#FEF3F2] text-[#B42318] border border-[#FECDCA] hover:bg-[#FEE4E2]',
      icon: XCircle,
      requiresRemarks: true,
    },
  };

  return (
    <div className="space-y-5">
      {/* Page Header & View Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-4 no-print">
        <div>
          <h1 className="text-xl font-bold text-[#142B4A]">
            Five-Level Institutional Approval Workspace
          </h1>
          <p className="text-xs text-[#667085] mt-0.5">
            Interactive 5-level milestone tracker, authority verification, and cryptographic signer audit trails.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-white border border-[#E4E7EC] rounded-md">
            <button
              type="button"
              onClick={() => setWorkspaceTab('DOSSIER')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors ${
                workspaceTab === 'DOSSIER'
                  ? 'bg-[#142B4A] text-white'
                  : 'text-[#667085] hover:text-[#142B4A]'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Dossier Tracker &amp; Review</span>
            </button>
            <button
              type="button"
              onClick={() => setWorkspaceTab('PIPELINE')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors ${
                workspaceTab === 'PIPELINE'
                  ? 'bg-[#142B4A] text-white'
                  : 'text-[#667085] hover:text-[#142B4A]'
              }`}
            >
              <GitBranch className="w-3.5 h-3.5" />
              <span>5-Level Institutional Pipeline ({pipelineOverview.totalActive})</span>
            </button>
          </div>

          {workspaceTab === 'DOSSIER' && (
            <div className="flex items-center gap-1 p-1 bg-white border border-[#E4E7EC] rounded-md">
              <button
                type="button"
                onClick={() => setFilterMode('ALL')}
                className={`px-3 py-1.5 text-xs font-medium rounded ${
                  filterMode === 'ALL' ? 'bg-[#355C7D] text-white' : 'text-[#667085]'
                }`}
              >
                All Submissions ({list.length})
              </button>
              <button
                type="button"
                onClick={() => setFilterMode('ACTIONABLE')}
                className={`px-3 py-1.5 text-xs font-medium rounded ${
                  filterMode === 'ACTIONABLE' ? 'bg-[#355C7D] text-white' : 'text-[#667085]'
                }`}
              >
                My Action Queue
              </button>
            </div>
          )}
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-md border text-xs flex items-center justify-between no-print ${
            feedback.type === 'ok'
              ? 'bg-[#ECFDF3] border-[#ABEFC6] text-[#027A48]'
              : 'bg-[#FEF3F2] border-[#FECDCA] text-[#B42318]'
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} aria-label="Close message">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {workspaceTab === 'PIPELINE' ? (
        <div className="space-y-5">
          {/* 5-Level Pipeline Summary Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {pipelineOverview.levelCounts.map((lvl) => {
              const isSelected = pipelineFilter === lvl.level;
              return (
                <button
                  key={lvl.level}
                  type="button"
                  onClick={() =>
                    setPipelineFilter((curr) => (curr === lvl.level ? 'ALL' : lvl.level))
                  }
                  className={`text-left p-3.5 rounded-lg border transition-colors ${
                    isSelected
                      ? 'bg-[#F0F9FF] border-[#175CD3] ring-1 ring-[#175CD3]'
                      : 'bg-white border-[#E4E7EC] hover:border-[#98A2B3]'
                  }`}
                >
                  <div className="text-[11px] font-mono font-bold text-[#355C7D] tabular-nums">
                    LEVEL 0{lvl.level}
                  </div>
                  <div className="text-xs font-semibold text-[#142B4A] mt-0.5 truncate">
                    {lvl.shortTitle}
                  </div>
                  <div className="text-xl font-bold font-mono text-[#142B4A] tabular-nums mt-2">
                    {lvl.count}
                  </div>
                  <div className="text-[11px] text-[#667085]">
                    {lvl.count === 1 ? 'dossier queued' : 'dossiers queued'}
                  </div>
                </button>
              );
            })}

            <button
              type="button"
              onClick={() =>
                setPipelineFilter((curr) => (curr === 'PUBLISHED' ? 'ALL' : 'PUBLISHED'))
              }
              className={`text-left p-3.5 rounded-lg border transition-colors ${
                pipelineFilter === 'PUBLISHED'
                  ? 'bg-[#ECFDF3] border-[#027A48] ring-1 ring-[#027A48]'
                  : 'bg-white border-[#E4E7EC] hover:border-[#98A2B3]'
              }`}
            >
              <div className="text-[11px] font-mono font-bold text-[#027A48]">AUTHORIZED</div>
              <div className="text-xs font-semibold text-[#142B4A] mt-0.5 truncate">
                Published / Final
              </div>
              <div className="text-xl font-bold font-mono text-[#027A48] tabular-nums mt-2">
                {pipelineOverview.publishedCount}
              </div>
              <div className="text-[11px] text-[#667085]">5 of 5 verified</div>
            </button>
          </div>

          {/* Pipeline Filter Toolbar & Table */}
          <div className="bg-white border border-[#E4E7EC] rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#E4E7EC] flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-[#142B4A]">
                  Institution-Wide 5-Level Approval Pipeline
                </h2>
                <p className="text-xs text-[#667085] mt-0.5">
                  Click any stage card above to filter or open an individual dossier tracker for full signer inspection.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {pipelineFilter !== 'ALL' && (
                  <button
                    type="button"
                    onClick={() => setPipelineFilter('ALL')}
                    className="px-2.5 py-1.5 text-xs font-medium border border-[#D0D5DD] rounded-md text-[#344054] hover:bg-[#F9FAFB]"
                  >
                    Show All Active
                  </button>
                )}
                <div className="relative w-full sm:w-64">
                  <Search className="w-3.5 h-3.5 text-[#98A2B3] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={pipelineSearch}
                    onChange={(e) => setPipelineSearch(e.target.value)}
                    placeholder="Filter by section or department..."
                    aria-label="Filter pipeline timetables"
                    className="w-full pl-8 pr-3 py-1.5 text-xs border border-[#D0D5DD] rounded-md focus:outline-none focus:border-[#142B4A]"
                  />
                </div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#F9FAFB] border-b border-[#E4E7EC] text-[11px] font-semibold text-[#475467] uppercase tracking-wider">
                    <th className="py-3 px-4">Timetable Dossier</th>
                    <th className="py-3 px-4">Current Stage</th>
                    <th className="py-3 px-4">5-Level Milestone Progress</th>
                    <th className="py-3 px-4 text-right">Completion</th>
                    <th className="py-3 px-4 text-right">Sign-Offs</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E7EC]">
                  {pipelineRows.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-xs text-[#667085]">
                        No timetable dossiers match the selected pipeline filter.
                      </td>
                    </tr>
                  ) : (
                    pipelineRows.map(({ item, tracker }) => (
                      <tr key={item.id} className="hover:bg-[#FCFCFD]">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-[#142B4A]">{item.title}</div>
                          <div className="text-[11px] text-[#667085]">
                            {item.departmentName} ({item.departmentCode}) · v{item.versionNumber}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <StatusLabel status={item.status} />
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-1.5">
                            {tracker.levels.map((lvl) => {
                              const badgeColor =
                                lvl.state === 'COMPLETED'
                                  ? 'bg-[#ECFDF3] text-[#027A48] border-[#ABEFC6]'
                                  : lvl.state === 'ACTIVE'
                                    ? 'bg-[#EFF8FF] text-[#175CD3] border-[#84CAFF]'
                                    : lvl.state === 'RETURNED'
                                      ? 'bg-[#FFFAEB] text-[#B54708] border-[#FEDF89]'
                                      : lvl.state === 'REJECTED'
                                        ? 'bg-[#FEF3F2] text-[#B42318] border-[#FECDCA]'
                                        : 'bg-[#F2F4F7] text-[#667085] border-[#E4E7EC]';
                              return (
                                <span
                                  key={lvl.level}
                                  title={`Level ${lvl.level}: ${lvl.title} (${lvl.state})`}
                                  className={`px-1.5 py-0.5 text-[10px] font-mono font-semibold rounded border tabular-nums ${badgeColor}`}
                                >
                                  L{lvl.level}
                                </span>
                              );
                            })}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex flex-col items-end gap-1">
                            <span className="font-mono font-bold text-[#142B4A] tabular-nums">
                              {tracker.completedCount}/5 ({tracker.progressPct}%)
                            </span>
                            <div className="w-24 h-1.5 bg-[#F2F4F7] rounded-full overflow-hidden">
                              <div
                                className={`h-full ${
                                  tracker.progressPct === 100 ? 'bg-[#027A48]' : 'bg-[#168C88]'
                                }`}
                                style={{ width: `${Math.max(tracker.progressPct, 6)}%` }}
                              />
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-[#355C7D] tabular-nums">
                          {item.signOffCount ?? 0}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedId(item.id);
                              setSearchParams({ versionId: String(item.id) });
                              setWorkspaceTab('DOSSIER');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#142B4A] border border-[#D0D5DD] rounded-md bg-white hover:bg-[#F9FAFB]"
                          >
                            <span>Open Tracker</span>
                            <ArrowRight className="w-3 h-3" />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Submission List */}
          <div className="lg:col-span-4 bg-white border border-[#E4E7EC] rounded-lg overflow-hidden no-print">
            <div className="px-4 py-3 border-b border-[#E4E7EC] text-xs font-semibold text-[#142B4A] uppercase tracking-wide">
              Timetable Dossiers
            </div>
            <div className="divide-y divide-[#E4E7EC] max-h-[760px] overflow-y-auto">
              {filteredList.length === 0 ? (
                <div className="p-6 text-center text-xs text-[#667085]">
                  No timetable submissions match the current filter.
                </div>
              ) : (
                filteredList.map((item) => {
                  const isSelected = item.id === selectedId;
                  const miniTracker = buildFiveLevelTracker(item.status, []);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setSelectedId(item.id);
                        setSearchParams({ versionId: String(item.id) });
                      }}
                      className={`w-full text-left p-4 transition-colors space-y-2 ${
                        isSelected ? 'bg-[#F0F9FF]' : 'hover:bg-[#F9FAFB]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="text-xs font-semibold text-[#142B4A]">
                          {item.title}
                        </div>
                        <StatusLabel status={item.status} />
                      </div>
                      <div className="text-[11px] text-[#667085]">
                        {item.departmentName} · v{item.versionNumber}
                      </div>
                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <div className="flex items-center gap-1">
                          {miniTracker.levels.map((lvl) => (
                            <span
                              key={lvl.level}
                              className={`w-4 h-1.5 rounded-sm ${
                                lvl.state === 'COMPLETED'
                                  ? 'bg-[#027A48]'
                                  : lvl.state === 'ACTIVE'
                                    ? 'bg-[#175CD3]'
                                    : lvl.state === 'RETURNED'
                                      ? 'bg-[#B54708]'
                                      : lvl.state === 'REJECTED'
                                        ? 'bg-[#B42318]'
                                        : 'bg-[#D0D5DD]'
                              }`}
                            />
                          ))}
                        </div>
                        <span className="text-[11px] font-mono font-semibold text-[#355C7D] tabular-nums">
                          {miniTracker.completedCount}/5 ({miniTracker.progressPct}%)
                        </span>
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-[#475467]">
                        Score {item.qualityScore}/100 · Conflicts: {item.conflictCount} · Sign-offs:{' '}
                        {item.signOffCount ?? 0}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Right Document Review Workspace */}
          <div className="lg:col-span-8 space-y-5">
            {detail ? (
              <>
                <div className="bg-white border border-[#E4E7EC] rounded-lg p-5 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <div className="flex flex-wrap items-center gap-2.5">
                        <h2 className="text-lg font-bold text-[#142B4A]">
                          {detail.version.title}
                        </h2>
                        <StatusLabel status={detail.version.status} />
                      </div>
                      <div className="text-xs text-[#667085] mt-1">
                        {detail.version.departmentName} · Academic Year {detail.version.academicYearName} · Version {detail.version.versionNumber} · Submitted by {detail.version.createdByName}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 no-print">
                      {permittedActions.map((act) => {
                        const cfg = actionMeta[act];
                        if (!cfg) return null;
                        const Icon = cfg.icon;
                        return (
                          <button
                            key={act}
                            type="button"
                            onClick={() => {
                              setPendingAction(act);
                              setRemarks('');
                            }}
                            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors ${cfg.style}`}
                          >
                            <Icon className="w-3.5 h-3.5" />
                            <span>{cfg.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="p-3 rounded-md bg-[#F9FAFB] border border-[#E4E7EC]">
                      <div className="text-[11px] text-[#667085]">Constraint Check</div>
                      <div className="text-sm font-semibold text-[#142B4A] mt-0.5">
                        {detail.validation.valid
                          ? 'Passed (0 Hard Conflicts)'
                          : `${detail.validation.hardConflicts.length} Conflicts`}
                      </div>
                    </div>
                    <div className="p-3 rounded-md bg-[#F9FAFB] border border-[#E4E7EC]">
                      <div className="text-[11px] text-[#667085]">Optimization Quality</div>
                      <div className="text-sm font-mono font-bold text-[#168C88] tabular-nums mt-0.5">
                        {detail.validation.qualityScore} / 100
                      </div>
                    </div>
                    <div className="p-3 rounded-md bg-[#F9FAFB] border border-[#E4E7EC]">
                      <div className="text-[11px] text-[#667085]">Workflow Progress</div>
                      <div className="text-sm font-mono font-semibold text-[#142B4A] tabular-nums mt-0.5">
                        {activeDetailTracker?.completedCount ?? 0}/5 Levels · {detail.approvalRecords.length} Sign-Offs
                      </div>
                    </div>
                  </div>
                </div>

                {/* Interactive 5-Level Academic Approval Workflow Tracker */}
                <ApprovalWorkflowTracker
                  versionId={detail.version.id}
                  status={detail.version.status}
                  approvalRecords={detail.approvalRecords}
                  stageAuthorities={detail.stageAuthorities}
                  permittedActions={permittedActions}
                  onTriggerAction={(act) => {
                    setPendingAction(act);
                    setRemarks('');
                  }}
                />

                <TimetableGrid
                  title={`Preview: ${detail.version.title}`}
                  subtitle={`${detail.version.sectionName} · ${detail.version.studentCount} Students`}
                  slots={slots}
                  entries={detail.entries}
                  conflicts={detail.validation.hardConflicts}
                />
              </>
            ) : (
              <div className="bg-white border border-[#E4E7EC] rounded-lg p-8 text-center text-sm text-[#667085]">
                Select a timetable dossier to inspect its 5-level approval workflow.
              </div>
            )}
          </div>
        </div>
      )}

      {/* Confirmation Dialog */}
      {pendingAction && detail && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4 no-print">
          <div className="bg-white border border-[#E4E7EC] rounded-lg w-full max-w-md shadow-xl">
            <div className="px-5 py-3.5 border-b border-[#E4E7EC] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#142B4A]">
                Confirm {actionMeta[pendingAction]?.label}
              </h3>
              <button
                type="button"
                onClick={() => setPendingAction(null)}
                aria-label="Cancel action"
                className="p-1 text-[#667085]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <p className="text-xs text-[#667085]">
                Timetable: <strong className="text-[#202A36]">{detail.version.title}</strong> (v{detail.version.versionNumber})
              </p>
              <div>
                <label className="block text-xs font-medium text-[#202A36] mb-1">
                  Review Remarks{' '}
                  {actionMeta[pendingAction]?.requiresRemarks ? '(Mandatory)' : '(Optional)'}
                </label>
                <textarea
                  rows={3}
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  placeholder="Enter academic verification notes, correction instructions, or authorization remarks..."
                  className="w-full px-3 py-2 text-xs border border-[#D0D5DD] rounded-md focus:outline-none focus:border-[#142B4A]"
                />
              </div>
            </div>
            <div className="px-5 py-3.5 border-t border-[#E4E7EC] flex justify-end gap-2 bg-[#FCFCFD]">
              <button
                type="button"
                onClick={() => setPendingAction(null)}
                className="px-4 py-2 text-xs font-medium border border-[#D0D5DD] rounded-md bg-white"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={
                  processing ||
                  (actionMeta[pendingAction]?.requiresRemarks && !remarks.trim())
                }
                onClick={() => void executeTransition()}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#142B4A] rounded-md hover:bg-[#1E3D66] disabled:opacity-50"
              >
                {processing ? 'Processing...' : 'Confirm Action'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
