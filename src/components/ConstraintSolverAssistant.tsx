import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  Building2,
  CheckCircle2,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import type {
  HeuristicSolverResult,
  SolverIssueCategory,
} from '../domain/solverAssistant.ts';
import type { SolverAiAdvisoryResponse } from '../server/geminiSolverService.ts';
import { apiFetch } from '../services/api.ts';
import type { GridEntryItem } from './TimetableGrid.tsx';

interface SolverAssistResponse extends HeuristicSolverResult {
  resolvedEntries: GridEntryItem[];
  aiAdvisory: SolverAiAdvisoryResponse | null;
}

interface ConstraintSolverAssistantProps {
  open: boolean;
  onClose: () => void;
  versionId: number;
  versionTitle: string;
  sectionName: string;
  studentCount: number;
  editable: boolean;
  draftEntries: GridEntryItem[];
  onApplyResolved: (nextEntries: GridEntryItem[], summaryText: string) => void;
}

type FilterTab = 'ALL' | SolverIssueCategory;

const ACTION_LABELS: Record<string, string> = {
  ROOM_REASSIGN: 'Room Reassignment',
  SLOT_RELOCATION: 'Slot Relocation',
  SWAP_OPTIMIZATION: '2-Opt Swap',
  MISSING_HOURS_ADDED: 'Hours Added',
  LOAD_REBALANCE: 'Load Rebalance',
};

const CATEGORY_LABELS: Record<SolverIssueCategory, string> = {
  FACULTY_BOTTLENECK: 'Faculty Bottleneck',
  ROOM_CAPACITY_CLASH: 'Room Capacity Clash',
  SCHEDULE_CONFLICT: 'Schedule Conflict',
};

export function ConstraintSolverAssistant({
  open,
  onClose,
  versionId,
  versionTitle,
  sectionName,
  studentCount,
  editable,
  draftEntries,
  onApplyResolved,
}: ConstraintSolverAssistantProps) {
  const [loading, setLoading] = useState(false);
  const [advisoryLoading, setAdvisoryLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SolverAssistResponse | null>(null);
  const [advisory, setAdvisory] = useState<SolverAiAdvisoryResponse | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<FilterTab>('ALL');

  const runSolverAssist = useCallback(async () => {
    if (!versionId) return;
    setLoading(true);
    setAdvisoryLoading(true);
    setError(null);
    setAdvisory(null);
    try {
      const data = await apiFetch<SolverAssistResponse>(
        `/api/timetables/${versionId}/solver-assist`,
        {
          method: 'POST',
          body: JSON.stringify({ entries: draftEntries, mode: 'heuristic' }),
        },
      );
      setResult(data);
      setLoading(false);

      try {
        const advData = await apiFetch<{ aiAdvisory: SolverAiAdvisoryResponse }>(
          `/api/timetables/${versionId}/solver-assist`,
          {
            method: 'POST',
            body: JSON.stringify({ entries: draftEntries, mode: 'advisory' }),
          },
        );
        setAdvisory(advData.aiAdvisory);
      } catch (advErr) {
        setAdvisory({
          available: false,
          model: 'gemini-3.5-flash-lite',
          advisory: null,
          error: advErr instanceof Error ? advErr.message : 'Unable to retrieve AI advisory.',
        });
      } finally {
        setAdvisoryLoading(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to run constraint solver assistant.');
      setLoading(false);
      setAdvisoryLoading(false);
    }
  }, [versionId, draftEntries]);

  useEffect(() => {
    if (open) {
      setCategoryFilter('ALL');
      void runSolverAssist();
    }
  }, [open, runSolverAssist]);

  if (!open) return null;

  const filteredIssues =
    result?.issues.filter((i) => categoryFilter === 'ALL' || i.category === categoryFilter) ?? [];

  const scoreDelta = result ? result.stats.afterScore - result.stats.beforeScore : 0;

  const handleApply = () => {
    if (!result || result.repairActions.length === 0) return;
    const summaryText = `Applied ${result.repairActions.length} heuristic optimization repair(s) to draft (Hard conflicts: ${result.stats.beforeHardConflicts} → ${result.stats.afterHardConflicts}, Score: ${result.stats.beforeScore} → ${result.stats.afterScore}/100). Review and click Save & Validate Draft.`;
    onApplyResolved(result.resolvedEntries, summaryText);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-3 sm:p-5 no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby="solver-assistant-title"
    >
      <div className="bg-white border border-[#E4E7EC] rounded-lg w-full max-w-4xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 bg-[#142B4A] text-white flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-md bg-[#168C88] flex items-center justify-center shrink-0 mt-0.5">
              <Bot className="w-5 h-5 text-white" />
            </div>
            <div>
              <h2 id="solver-assistant-title" className="text-base font-semibold tracking-tight">
                AI Constraint Solver Assistant
              </h2>
              <p className="text-xs text-[#D0D5DD] mt-0.5">
                {versionTitle} · {sectionName} ({studentCount} students) · Heuristic Optimization & Gemini Advisory
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={loading || advisoryLoading}
              onClick={() => void runSolverAssist()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white/10 hover:bg-white/20 text-white rounded-md border border-white/20 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Re-Run Solver</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close constraint solver assistant"
              className="p-1.5 rounded-md text-white/80 hover:text-white hover:bg-white/10"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-5 flex-1 bg-[#F5F7FA]">
          {loading && !result && (
            <div className="bg-white border border-[#E4E7EC] rounded-lg p-10 flex flex-col items-center justify-center text-center gap-3">
              <Loader2 className="w-7 h-7 text-[#168C88] animate-spin" />
              <div className="text-sm font-semibold text-[#142B4A]">
                Running Multi-Pass Heuristic Optimization
              </div>
              <p className="text-xs text-[#667085] max-w-md">
                Scanning room capacities, cross-section faculty allocations, consecutive teaching hours, and 2-opt slot swaps...
              </p>
            </div>
          )}

          {error && (
            <div className="p-3.5 rounded-md bg-[#FEF3F2] border border-[#FECDCA] text-xs text-[#B42318] flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {result && (
            <>
              {/* Impact KPI Strip */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="bg-white border border-[#E4E7EC] rounded-lg p-3.5">
                  <div className="text-[11px] font-medium text-[#667085] uppercase tracking-wider">
                    Optimization Score
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                    <span className="text-lg font-bold font-mono tabular-nums text-[#142B4A] whitespace-nowrap">
                      {result.stats.beforeScore} → {result.stats.afterScore}
                    </span>
                    <span className="text-xs text-[#667085] font-mono whitespace-nowrap">/100</span>
                    {scoreDelta !== 0 && (
                      <span
                        className={`text-xs font-mono font-semibold tabular-nums whitespace-nowrap ${
                          scoreDelta > 0 ? 'text-[#027A48]' : 'text-[#B54708]'
                        }`}
                      >
                        ({scoreDelta > 0 ? `+${scoreDelta}` : scoreDelta})
                      </span>
                    )}
                  </div>
                </div>

                <div className="bg-white border border-[#E4E7EC] rounded-lg p-3.5">
                  <div className="text-[11px] font-medium text-[#667085] uppercase tracking-wider">
                    Hard Conflicts
                  </div>
                  <div className="mt-1.5 flex items-center gap-2">
                    <span
                      className={`text-lg font-bold font-mono tabular-nums ${
                        result.stats.afterHardConflicts === 0 ? 'text-[#027A48]' : 'text-[#B42318]'
                      }`}
                    >
                      {result.stats.beforeHardConflicts} → {result.stats.afterHardConflicts}
                    </span>
                    {result.stats.afterHardConflicts === 0 ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#027A48]">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Clean
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#B42318]">
                        <ShieldAlert className="w-3.5 h-3.5" /> Active
                      </span>
                    )}
                  </div>
                </div>

                <div className="bg-white border border-[#E4E7EC] rounded-lg p-3.5">
                  <div className="text-[11px] font-medium text-[#667085] uppercase tracking-wider flex items-center gap-1">
                    <Users className="w-3.5 h-3.5 text-[#355C7D]" /> Faculty Bottlenecks
                  </div>
                  <div className="mt-1.5 flex items-baseline gap-2">
                    <span className="text-lg font-bold font-mono tabular-nums text-[#142B4A]">
                      {result.stats.facultyBottlenecksResolved}/{result.stats.facultyBottlenecksDetected}
                    </span>
                    <span className="text-xs text-[#667085]">resolved</span>
                  </div>
                </div>

                <div className="bg-white border border-[#E4E7EC] rounded-lg p-3.5">
                  <div className="text-[11px] font-medium text-[#667085] uppercase tracking-wider flex items-center gap-1">
                    <Building2 className="w-3.5 h-3.5 text-[#168C88]" /> Room Capacity Clashes
                  </div>
                  <div className="mt-1.5 flex items-baseline gap-2">
                    <span className="text-lg font-bold font-mono tabular-nums text-[#142B4A]">
                      {result.stats.roomClashesResolved}/{result.stats.roomClashesDetected}
                    </span>
                    <span className="text-xs text-[#667085]">resolved</span>
                  </div>
                </div>
              </div>

              {/* Gemini AI Optimization Advisory */}
              <div className="bg-white border border-[#E4E7EC] rounded-lg p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-[#168C88]" />
                    <h3 className="text-sm font-semibold text-[#142B4A]">
                      AI Heuristic Reasoning & Recommendations
                    </h3>
                  </div>
                  <span className="text-[11px] font-mono text-[#667085]">
                    Model: {advisory?.model ?? 'gemini-3.5-flash-lite'}
                  </span>
                </div>

                {advisoryLoading ? (
                  <div className="p-3 rounded-md bg-[#F8FAFC] border border-[#E4E7EC] flex items-center gap-2.5 text-xs text-[#475467]">
                    <Loader2 className="w-4 h-4 text-[#168C88] animate-spin shrink-0" />
                    <span>Generating AI bottleneck synthesis and coordinator recommendations...</span>
                  </div>
                ) : advisory?.available && advisory.advisory ? (
                  <div className="space-y-3 text-xs text-[#344054]">
                    <div className="p-3 rounded-md bg-[#F8FAFC] border border-[#E4E7EC] text-[#142B4A] font-medium leading-relaxed">
                      {advisory.advisory.executiveSummary}
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div className="p-3 rounded-md border border-[#E4E7EC] bg-white space-y-1">
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-[#355C7D]">
                          Faculty Bottleneck Assessment
                        </div>
                        <p className="leading-relaxed text-[#475467]">
                          {advisory.advisory.bottleneckAnalysis}
                        </p>
                      </div>
                      <div className="p-3 rounded-md border border-[#E4E7EC] bg-white space-y-1">
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-[#168C88]">
                          Room & Lab Capacity Fit
                        </div>
                        <p className="leading-relaxed text-[#475467]">
                          {advisory.advisory.capacityNotes}
                        </p>
                      </div>
                    </div>
                    {advisory.advisory.priorityRecommendations.length > 0 && (
                      <div className="space-y-1.5 pt-1">
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-[#475467]">
                          Coordinator Next Actions
                        </div>
                        <ul className="space-y-1">
                          {advisory.advisory.priorityRecommendations.map((rec, i) => (
                            <li key={i} className="flex items-start gap-2 text-xs text-[#344054]">
                              <span className="font-mono font-semibold text-[#168C88]">
                                {i + 1}.
                              </span>
                              <span>{rec}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="p-3 rounded-md bg-[#FFFAEB] border border-[#FEDF89] text-xs text-[#B54708] flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      {advisory?.error ||
                        'AI commentary unavailable; deterministic heuristic solver repairs are ready below.'}
                    </span>
                  </div>
                )}
              </div>

              {/* Heuristic Repair Actions Proposed */}
              <div className="bg-white border border-[#E4E7EC] rounded-lg p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Wrench className="w-4 h-4 text-[#142B4A]" />
                    <h3 className="text-sm font-semibold text-[#142B4A]">
                      Heuristic Optimization Repairs ({result.repairActions.length})
                    </h3>
                  </div>
                </div>

                {result.repairActions.length === 0 ? (
                  <div className="p-3 rounded-md bg-[#ECFDF3] border border-[#ABEFC6] text-xs text-[#027A48] flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>
                      No automated moves required — current schedule has zero repairable hard conflicts or faculty consecutive bottlenecks.
                    </span>
                  </div>
                ) : (
                  <div className="divide-y divide-[#E4E7EC] border border-[#E4E7EC] rounded-md">
                    {result.repairActions.map((act) => (
                      <div
                        key={act.id}
                        className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs bg-white"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-semibold text-[#142B4A]">
                              {act.subjectCode}
                            </span>
                            <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-[#F2F4F7] text-[#344054]">
                              {ACTION_LABELS[act.actionType] ?? act.actionType}
                            </span>
                          </div>
                          <div className="text-[#475467]">{act.summary}</div>
                        </div>
                        <div className="flex items-center gap-1.5 text-[11px] font-mono shrink-0 bg-[#F8FAFC] border border-[#E4E7EC] px-2.5 py-1.5 rounded">
                          <span className="text-[#B42318]">{act.fromLabel}</span>
                          <ArrowRight className="w-3 h-3 text-[#667085]" />
                          <span className="text-[#027A48] font-semibold">{act.toLabel}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Detected Issues & Resolution Status */}
              <div className="bg-white border border-[#E4E7EC] rounded-lg p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-[#142B4A]">
                    Detected Bottlenecks & Constraint Audit ({result.issues.length})
                  </h3>
                  <div className="flex flex-wrap items-center gap-1">
                    {(
                      [
                        { key: 'ALL', label: `All (${result.issues.length})` },
                        {
                          key: 'FACULTY_BOTTLENECK',
                          label: `Faculty (${result.stats.facultyBottlenecksDetected})`,
                        },
                        {
                          key: 'ROOM_CAPACITY_CLASH',
                          label: `Room Capacity (${result.stats.roomClashesDetected})`,
                        },
                        {
                          key: 'SCHEDULE_CONFLICT',
                          label: 'Other',
                        },
                      ] as Array<{ key: FilterTab; label: string }>
                    ).map((tab) => (
                      <button
                        key={tab.key}
                        type="button"
                        onClick={() => setCategoryFilter(tab.key)}
                        className={`px-2.5 py-1 text-[11px] font-medium rounded border ${
                          categoryFilter === tab.key
                            ? 'bg-[#142B4A] text-white border-[#142B4A]'
                            : 'bg-white text-[#475467] border-[#D0D5DD] hover:bg-[#F5F7FA]'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>

                {filteredIssues.length === 0 ? (
                  <div className="text-xs text-[#667085] py-2">
                    No issues in this category.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {filteredIssues.map((issue) => (
                      <div
                        key={issue.id}
                        className={`p-2.5 rounded-md border flex items-start justify-between gap-3 text-xs ${
                          issue.resolved
                            ? 'bg-[#ECFDF3] border-[#ABEFC6] text-[#027A48]'
                            : issue.severity === 'HARD'
                              ? 'bg-[#FEF3F2] border-[#FECDCA] text-[#B42318]'
                              : 'bg-[#FFFAEB] border-[#FEDF89] text-[#B54708]'
                        }`}
                      >
                        <div className="flex items-start gap-2 min-w-0">
                          {issue.resolved ? (
                            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                          ) : (
                            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                          )}
                          <div className="space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono font-semibold">{issue.code}</span>
                              <span className="text-[11px] opacity-80">
                                · {CATEGORY_LABELS[issue.category]}
                              </span>
                            </div>
                            <div>{issue.message}</div>
                          </div>
                        </div>
                        <span className="text-[11px] font-semibold shrink-0">
                          {issue.resolved ? 'Resolved' : 'Unresolved'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-white border-t border-[#E4E7EC] flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-[#667085]">
            {editable
              ? 'Applying repairs updates your workspace draft cleanly with full Undo/Redo support.'
              : 'This version is locked; create an editable revision to apply solver repairs.'}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-medium text-[#344054] bg-white border border-[#D0D5DD] rounded-md hover:bg-[#F5F7FA]"
            >
              Close
            </button>
            <button
              type="button"
              disabled={loading || !editable || !result || result.repairActions.length === 0}
              onClick={handleApply}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#168C88] text-white rounded-md hover:bg-[#137975] disabled:opacity-45 whitespace-nowrap"
            >
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>
                Apply Repairs to Draft
                {result && result.repairActions.length > 0
                  ? ` (${result.repairActions.length})`
                  : ''}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
