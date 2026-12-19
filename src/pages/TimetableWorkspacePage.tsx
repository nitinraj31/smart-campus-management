import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  CopyPlus,
  History,
  Layers,
  Redo2,
  Save,
  Send,
  Sparkles,
  Undo2,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { apiFetch } from '../services/api.ts';
import { ConstraintSolverAssistant } from '../components/ConstraintSolverAssistant.tsx';
import { BatchAndWhatIfModal } from '../components/BatchAndWhatIfModal.tsx';
import {
  TimetableGrid,
  type CrossSectionOccupancyContext,
  type GridEditorOptions,
  type GridEntryItem,
  type GridSlotDef,
} from '../components/TimetableGrid.tsx';
import { ApprovalTimeline, StatusLabel } from '../components/StatusLabel.tsx';
import type {
  GeneratedAlternative,
  TimetableStatus,
  ValidationResult,
} from '../domain/types.ts';

interface VersionListItem {
  id: number;
  title: string;
  departmentId: number;
  departmentCode: string;
  sectionId: number;
  sectionName: string;
  versionNumber: number;
  status: TimetableStatus;
  qualityScore: number;
  conflictCount: number;
}

interface VersionDetailResponse {
  version: VersionListItem & {
    departmentName: string;
    studentCount: number;
    academicYearName: string;
    createdByName: string;
  };
  entries: GridEntryItem[];
  validation: ValidationResult;
  versionHistory: Array<{ id: number; versionNumber: number; status: string; qualityScore: number; createdAt: string }>;
  crossSectionOccupancy?: CrossSectionOccupancyContext;
}

interface ResourcesSubset {
  departments: Array<{ id: number; code: string; name: string }>;
  sections: Array<{ id: number; name: string; departmentId: number; studentCount?: number }>;
  subjects: Array<{ id: number; code: string; name: string; subjectType: string; departmentId: number }>;
  faculty: Array<{ id: number; fullName: string; departmentId: number; maxWeeklyHours?: number }>;
  allFaculty?: Array<{ id: number; fullName: string; departmentId: number; maxWeeklyHours?: number }>;
  classrooms: Array<{ id: number; roomNumber: string; capacity: number }>;
  laboratories: Array<{ id: number; labCode: string; name: string; capacity: number }>;
  timeSlots: GridSlotDef[];
}

export function TimetableWorkspacePage() {
  const { session } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const [versions, setVersions] = useState<VersionListItem[]>([]);
  const [resources, setResources] = useState<ResourcesSubset | null>(null);
  const [selectedId, setSelectedId] = useState<number>(0);
  const [detail, setDetail] = useState<VersionDetailResponse | null>(null);

  const [draftEntries, setDraftEntries] = useState<GridEntryItem[]>([]);
  const [undoStack, setUndoStack] = useState<GridEntryItem[][]>([]);
  const [redoStack, setRedoStack] = useState<GridEntryItem[][]>([]);
  const [dirty, setDirty] = useState(false);

  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // AI Generator modal
  const [aiOpen, setAiOpen] = useState(false);
  const [aiSectionId, setAiSectionId] = useState<number>(0);
  const [aiGenerating, setAiGenerating] = useState(false);
  const [alternatives, setAlternatives] = useState<GeneratedAlternative[]>([]);

  // AI Constraint Solver Assistant modal
  const [solverOpen, setSolverOpen] = useState(false);

  // Batch Solver & What-If Simulator modal
  const [batchWhatIfOpen, setBatchWhatIfOpen] = useState(false);

  const loadWorkspaceList = useCallback(async () => {
    const [tRes, rRes] = await Promise.all([
      apiFetch<{ timetables: VersionListItem[] }>('/api/timetables'),
      apiFetch<ResourcesSubset>('/api/resources'),
    ]);
    setVersions(tRes.timetables);
    setResources(rRes);
    const paramId = Number(searchParams.get('versionId') || 0);
    const initial =
      paramId && tRes.timetables.some((t) => t.id === paramId)
        ? paramId
        : tRes.timetables[0]?.id ?? 0;
    setSelectedId((prev) => (prev && tRes.timetables.some((t) => t.id === prev) ? prev : initial));
    if (rRes.sections[0]) {
      setAiSectionId((prev) => prev || rRes.sections[0].id);
    }
  }, [searchParams]);

  const loadDetail = useCallback(async (id: number) => {
    if (!id) return;
    const res = await apiFetch<VersionDetailResponse>(`/api/timetables/${id}`);
    setDetail(res);
    setDraftEntries(res.entries);
    setUndoStack([]);
    setRedoStack([]);
    setDirty(false);
  }, []);

  useEffect(() => {
    void loadWorkspaceList();
  }, [loadWorkspaceList]);

  useEffect(() => {
    if (selectedId) {
      void loadDetail(selectedId);
    }
  }, [selectedId, loadDetail]);

  const handleEntriesChange = (next: GridEntryItem[]) => {
    setUndoStack((u) => [...u.slice(-19), draftEntries]);
    setRedoStack([]);
    setDraftEntries(next);
    setDirty(true);
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    setUndoStack((u) => u.slice(0, -1));
    setRedoStack((r) => [...r, draftEntries]);
    setDraftEntries(prev);
    setDirty(true);
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((r) => r.slice(0, -1));
    setUndoStack((u) => [...u, draftEntries]);
    setDraftEntries(next);
    setDirty(true);
  };

  const handleSaveDraft = async () => {
    if (!detail) return;
    setSaving(true);
    setBanner(null);
    try {
      const res = await apiFetch<{ validation: ValidationResult }>(
        `/api/timetables/${detail.version.id}/entries`,
        {
          method: 'PUT',
          body: JSON.stringify({ entries: draftEntries }),
        },
      );
      await loadDetail(detail.version.id);
      await loadWorkspaceList();
      setBanner({
        type: res.validation.valid ? 'ok' : 'err',
        text: res.validation.valid
          ? `Draft saved and validated (${res.validation.qualityScore}/100, 0 hard conflicts).`
          : `Draft saved with ${res.validation.hardConflicts.length} hard conflict(s) flagged.`,
      });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Save failed' });
    } finally {
      setSaving(false);
    }
  };

  const handleSubmitWorkflow = async () => {
    if (!detail) return;
    if (dirty) {
      await handleSaveDraft();
    }
    setSubmitting(true);
    setBanner(null);
    try {
      await apiFetch(`/api/timetables/${detail.version.id}/transition`, {
        method: 'POST',
        body: JSON.stringify({
          action: 'SUBMIT',
          remarks: 'Constraint-validated schedule submitted for Institute Coordinator verification.',
        }),
      });
      await loadWorkspaceList();
      await loadDetail(detail.version.id);
      setBanner({
        type: 'ok',
        text: 'Timetable submitted to Institute Timetable Coordinator.',
      });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Submission failed' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateNewVersion = async () => {
    if (!detail) return;
    setSaving(true);
    try {
      const res = await apiFetch<{ version: VersionListItem }>(
        `/api/timetables/${detail.version.id}/new-version`,
        { method: 'POST' },
      );
      await loadWorkspaceList();
      setSelectedId(res.version.id);
      setSearchParams({ versionId: String(res.version.id) });
      setBanner({
        type: 'ok',
        text: `Created draft v${res.version.versionNumber}. You may now edit and resubmit.`,
      });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Version clone failed' });
    } finally {
      setSaving(false);
    }
  };

  const runAiGenerator = async () => {
    if (!aiSectionId) return;
    setAiGenerating(true);
    try {
      const res = await apiFetch<{ alternatives: GeneratedAlternative[] }>(
        '/api/timetables/generate',
        {
          method: 'POST',
          body: JSON.stringify({
            sectionId: aiSectionId,
            excludeVersionId:
              detail && detail.version.sectionId === aiSectionId ? detail.version.id : undefined,
          }),
        },
      );
      setAlternatives(res.alternatives);
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'AI generation failed' });
    } finally {
      setAiGenerating(false);
    }
  };

  const applyAlternative = async (alt: GeneratedAlternative) => {
    setSaving(true);
    try {
      const canOverwriteCurrent =
        detail &&
        detail.version.sectionId === aiSectionId &&
        ['DRAFT', 'RETURNED_FOR_CORRECTION', 'REJECTED'].includes(detail.version.status);

      const res = await apiFetch<{ versionId: number }>('/api/timetables/apply-generated', {
        method: 'POST',
        body: JSON.stringify({
          sectionId: aiSectionId,
          targetVersionId: canOverwriteCurrent ? detail!.version.id : undefined,
          entries: alt.entries,
        }),
      });
      setAiOpen(false);
      await loadWorkspaceList();
      setSelectedId(res.versionId);
      setSearchParams({ versionId: String(res.versionId) });
      setBanner({
        type: 'ok',
        text: `Applied "${alt.strategyName}" (${alt.validation.qualityScore}/100) to draft.`,
      });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Apply failed' });
    } finally {
      setSaving(false);
    }
  };

  const isEditable =
    detail !== null &&
    ['DRAFT', 'RETURNED_FOR_CORRECTION', 'REJECTED'].includes(detail.version.status) &&
    ['DEPT_COORDINATOR', 'INSTITUTE_COORDINATOR', 'PRINCIPAL'].includes(session!.user.roleCode);

  const canSubmit =
    detail !== null &&
    session!.user.roleCode === 'DEPT_COORDINATOR' &&
    ['DRAFT', 'RETURNED_FOR_CORRECTION', 'REJECTED'].includes(detail.version.status);

  const editorOptions: GridEditorOptions | undefined =
    resources && detail
      ? {
          subjects: resources.subjects.filter((s) => s.departmentId === detail.version.departmentId),
          faculty: resources.faculty.filter((f) => f.departmentId === detail.version.departmentId),
          classrooms: resources.classrooms,
          laboratories: resources.laboratories,
        }
      : undefined;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 no-print">
        <div>
          <h1 className="text-xl font-bold text-[#142B4A]">
            AI Timetable Generation & Editing Studio
          </h1>
          <p className="text-xs text-[#667085] mt-0.5">
            Drag and drop sessions, edit cells directly, run real-time constraint validation, and submit drafts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Select timetable version"
            value={selectedId}
            onChange={(e) => {
              const id = Number(e.target.value);
              setSelectedId(id);
              setSearchParams({ versionId: String(id) });
            }}
            className="px-3 py-2 text-xs font-medium bg-white border border-[#D0D5DD] rounded-md"
          >
            {versions.map((v) => (
              <option key={v.id} value={v.id}>
                {v.sectionName} (v{v.versionNumber} · {v.status})
              </option>
            ))}
          </select>

          <button
            type="button"
            disabled={!detail}
            onClick={() => setSolverOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border border-[#142B4A] bg-white text-[#142B4A] rounded-md hover:bg-[#F5F7FA] disabled:opacity-50"
          >
            <Bot className="w-3.5 h-3.5 text-[#168C88]" />
            <span>AI Solver Assistant</span>
            {detail &&
              detail.validation.hardConflicts.length + detail.validation.softWarnings.length > 0 && (
                <span className="ml-0.5 px-1.5 py-0.5 text-[10px] font-mono tabular-nums font-bold rounded bg-[#FEF3F2] text-[#B42318]">
                  {detail.validation.hardConflicts.length + detail.validation.softWarnings.length}
                </span>
              )}
          </button>

          <button
            type="button"
            onClick={() => setBatchWhatIfOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border border-[#D0D5DD] bg-white text-[#142B4A] rounded-md hover:bg-[#F5F7FA]"
          >
            <Layers className="w-3.5 h-3.5 text-[#355C7D]" />
            <span>Batch Solve & What-If</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setAiOpen(true);
              setAlternatives([]);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#168C88] text-white rounded-md hover:bg-[#137975]"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>AI Generate Timetable</span>
          </button>
        </div>
      </div>

      {banner && (
        <div
          className={`p-3 rounded-md border text-xs flex items-center justify-between no-print ${
            banner.type === 'ok'
              ? 'bg-[#ECFDF3] border-[#ABEFC6] text-[#027A48]'
              : 'bg-[#FEF3F2] border-[#FECDCA] text-[#B42318]'
          }`}
        >
          <span>{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)} aria-label="Dismiss banner">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {detail && resources && (
        <>
          {/* Status & Action Strip */}
          <div className="bg-white border border-[#E4E7EC] rounded-lg p-4 space-y-4 no-print">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-3">
                <StatusLabel status={detail.version.status} />
                <span className="text-xs font-mono tabular-nums text-[#475467]">
                  Version {detail.version.versionNumber}
                </span>
                <span className="text-[#D0D5DD]">·</span>
                <span className="text-xs font-mono tabular-nums font-semibold text-[#142B4A]">
                  Optimization Score: {detail.validation.qualityScore}/100
                </span>
                <span className="text-[#D0D5DD]">·</span>
                <span
                  className={`text-xs font-mono tabular-nums font-semibold ${
                    detail.validation.valid ? 'text-[#027A48]' : 'text-[#B42318]'
                  }`}
                >
                  Hard Conflicts: {detail.validation.hardConflicts.length}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {isEditable ? (
                  <>
                    <button
                      type="button"
                      disabled={undoStack.length === 0}
                      onClick={handleUndo}
                      aria-label="Undo edit"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs border border-[#D0D5DD] rounded-md bg-white disabled:opacity-40"
                    >
                      <Undo2 className="w-3.5 h-3.5" />
                      <span>Undo</span>
                    </button>
                    <button
                      type="button"
                      disabled={redoStack.length === 0}
                      onClick={handleRedo}
                      aria-label="Redo edit"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs border border-[#D0D5DD] rounded-md bg-white disabled:opacity-40"
                    >
                      <Redo2 className="w-3.5 h-3.5" />
                      <span>Redo</span>
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleSaveDraft()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold border border-[#142B4A] text-[#142B4A] bg-white rounded-md hover:bg-[#F5F7FA]"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>{saving ? 'Validating...' : dirty ? 'Save & Validate Draft*' : 'Save & Validate'}</span>
                    </button>
                    {canSubmit && (
                      <button
                        type="button"
                        disabled={submitting || !detail.validation.valid}
                        onClick={() => void handleSubmitWorkflow()}
                        className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold bg-[#142B4A] text-white rounded-md hover:bg-[#1E3D66] disabled:opacity-50"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>{submitting ? 'Submitting...' : 'Submit to Institute'}</span>
                      </button>
                    )}
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleCreateNewVersion()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-[#142B4A] text-white rounded-md hover:bg-[#1E3D66]"
                  >
                    <CopyPlus className="w-3.5 h-3.5" />
                    <span>Create Editable Revision (v{detail.version.versionNumber + 1})</span>
                  </button>
                )}
              </div>
            </div>

            <ApprovalTimeline status={detail.version.status} />
          </div>

          {/* Main Grid */}
          <TimetableGrid
            title={detail.version.title}
            subtitle={`${detail.version.departmentName} · ${detail.version.academicYearName} · ${detail.version.studentCount} Students`}
            slots={resources.timeSlots}
            entries={draftEntries}
            conflicts={detail.validation.hardConflicts}
            editable={isEditable}
            studentCount={detail.version.studentCount}
            crossSectionOccupancy={detail.crossSectionOccupancy}
            editorOptions={editorOptions}
            onChangeEntries={handleEntriesChange}
          />

          {/* Bottom Panels: Validation Diagnostics & Version History */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 no-print">
            <div className="bg-white border border-[#E4E7EC] rounded-lg p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-[#142B4A]">
                  Constraint Validation Report
                </h2>
                {(detail.validation.hardConflicts.length > 0 ||
                  detail.validation.softWarnings.length > 0) && (
                  <button
                    type="button"
                    onClick={() => setSolverOpen(true)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-[#168C88] border border-[#168C88]/30 bg-[#F0FDFB] rounded-md hover:bg-[#CCFBF1]"
                  >
                    <Bot className="w-3.5 h-3.5" />
                    <span>Auto-Resolve with AI Solver</span>
                  </button>
                )}
              </div>
              {detail.validation.hardConflicts.length === 0 ? (
                <div className="p-3 rounded-md bg-[#ECFDF3] border border-[#ABEFC6] flex items-center gap-2 text-xs text-[#027A48]">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>All 10 hard scheduling constraints satisfied with 0 collisions.</span>
                </div>
              ) : (
                <div className="space-y-2">
                  {detail.validation.hardConflicts.map((c, idx) => (
                    <div
                      key={idx}
                      className="p-2.5 rounded-md bg-[#FEF3F2] border border-[#FECDCA] flex items-start gap-2 text-xs text-[#B42318]"
                    >
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <div>
                        <span className="font-mono font-semibold">{c.code}:</span> {c.message}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {detail.validation.softWarnings.length > 0 && (
                <div className="space-y-1.5 pt-2 border-t border-[#E4E7EC]">
                  <div className="text-xs font-semibold text-[#667085]">
                    Soft Optimization Advisories ({detail.validation.softWarnings.length})
                  </div>
                  {detail.validation.softWarnings.slice(0, 4).map((w, idx) => (
                    <div key={idx} className="text-xs text-[#667085]">
                      · {w.message}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white border border-[#E4E7EC] rounded-lg p-4 space-y-3">
              <div className="flex items-center gap-2">
                <History className="w-4 h-4 text-[#355C7D]" />
                <h2 className="text-sm font-semibold text-[#142B4A]">
                  Section Version History ({detail.version.sectionName})
                </h2>
              </div>
              <div className="divide-y divide-[#E4E7EC]">
                {detail.versionHistory.map((vh) => (
                  <div key={vh.id} className="py-2.5 flex items-center justify-between text-xs">
                    <div>
                      <span className="font-mono font-semibold text-[#142B4A]">
                        v{vh.versionNumber}
                      </span>
                      <span className="text-[#667085] ml-2">
                        Score {vh.qualityScore}/100
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusLabel status={vh.status} />
                      {vh.id !== detail.version.id && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedId(vh.id);
                            setSearchParams({ versionId: String(vh.id) });
                          }}
                          className="text-xs font-medium text-[#175CD3] hover:underline"
                        >
                          View
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </>
      )}

      {/* AI Timetable Generator Modal */}
      {aiOpen && resources && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4 no-print">
          <div className="bg-white border border-[#E4E7EC] rounded-lg w-full max-w-3xl max-h-[90vh] flex flex-col shadow-xl">
            <div className="px-5 py-4 border-b border-[#E4E7EC] flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-[#142B4A]">
                  Constraint-Based AI Timetable Solver
                </h3>
                <p className="text-xs text-[#667085]">
                  Computes conflict-free alternatives using faculty availability, room capacities, and cross-section occupancy.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAiOpen(false)}
                aria-label="Close AI generator"
                className="p-1.5 rounded-md text-[#667085] hover:bg-[#F5F7FA]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5">
              <div className="flex flex-wrap items-end gap-3">
                <div className="flex-1 min-w-[220px]">
                  <label className="block text-xs font-medium text-[#202A36] mb-1">
                    Target Academic Section
                  </label>
                  <select
                    value={aiSectionId}
                    onChange={(e) => setAiSectionId(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm border border-[#D0D5DD] rounded-md bg-white"
                  >
                    {resources.sections.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  disabled={aiGenerating}
                  onClick={() => void runAiGenerator()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#142B4A] text-white rounded-md hover:bg-[#1E3D66] disabled:opacity-60"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{aiGenerating ? 'Solving Constraints...' : 'Run Optimization Solver'}</span>
                </button>
              </div>

              {alternatives.length > 0 && (
                <div className="space-y-3">
                  {alternatives.map((alt, idx) => (
                    <div
                      key={idx}
                      className="p-4 rounded-lg border border-[#E4E7EC] bg-[#FCFCFD] space-y-3"
                    >
                      <div className="flex items-start justify-between gap-4">
                        <div className="flex-1 min-w-0">
                          <div className="text-sm font-semibold text-[#142B4A]">
                            Option {idx + 1}: {alt.strategyName}
                          </div>
                          <div className="text-xs text-[#667085] mt-0.5">{alt.strategyDescription}</div>
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                          <div className="text-right">
                            <div className="text-sm font-mono font-bold text-[#168C88] tabular-nums">
                              {alt.validation.qualityScore}/100
                            </div>
                            <div className="text-[11px] text-[#667085]">
                              {alt.validation.hardConflicts.length} conflicts
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void applyAlternative(alt)}
                            className="px-3.5 py-2 text-xs font-semibold bg-[#168C88] text-white rounded-md hover:bg-[#137975]"
                          >
                            Apply to Draft
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-[11px]">
                        <div className="p-2 bg-white border border-[#E4E7EC] rounded">
                          <div className="text-[#667085]">Faculty Load</div>
                          <div className="font-mono font-semibold text-[#142B4A]">
                            {alt.validation.breakdown.facultyBalance}%
                          </div>
                        </div>
                        <div className="p-2 bg-white border border-[#E4E7EC] rounded">
                          <div className="text-[#667085]">Student Load</div>
                          <div className="font-mono font-semibold text-[#142B4A]">
                            {alt.validation.breakdown.studentLoadBalance}%
                          </div>
                        </div>
                        <div className="p-2 bg-white border border-[#E4E7EC] rounded">
                          <div className="text-[#667085]">Zero Gaps</div>
                          <div className="font-mono font-semibold text-[#142B4A]">
                            {alt.validation.breakdown.gapMinimization}%
                          </div>
                        </div>
                        <div className="p-2 bg-white border border-[#E4E7EC] rounded">
                          <div className="text-[#667085]">Week Spread</div>
                          <div className="font-mono font-semibold text-[#142B4A]">
                            {alt.validation.breakdown.weeklySpread}%
                          </div>
                        </div>
                        <div className="p-2 bg-white border border-[#E4E7EC] rounded">
                          <div className="text-[#667085]">Time Pref</div>
                          <div className="font-mono font-semibold text-[#142B4A]">
                            {alt.validation.breakdown.timePreference}%
                          </div>
                        </div>
                        <div className="p-2 bg-white border border-[#E4E7EC] rounded">
                          <div className="text-[#667085]">Room Fit</div>
                          <div className="font-mono font-semibold text-[#142B4A]">
                            {alt.validation.breakdown.roomFit}%
                          </div>
                        </div>
                      </div>

                      {alt.unscheduled.length > 0 && (
                        <div className="p-2.5 rounded bg-[#FEF3F2] border border-[#FECDCA] text-xs text-[#B42318]">
                          Unscheduled constraints:{' '}
                          {alt.unscheduled.map((u) => `${u.subjectCode} (${u.reason})`).join('; ')}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
      {/* AI Constraint Solver Assistant Modal */}
      {detail && (
        <ConstraintSolverAssistant
          open={solverOpen}
          onClose={() => setSolverOpen(false)}
          versionId={detail.version.id}
          versionTitle={detail.version.title}
          sectionName={detail.version.sectionName}
          studentCount={detail.version.studentCount}
          editable={isEditable}
          draftEntries={draftEntries}
          onApplyResolved={(nextEntries, summaryText) => {
            handleEntriesChange(nextEntries);
            setBanner({ type: 'ok', text: summaryText });
          }}
        />
      )}

      {/* Department Batch Solver & What-If Simulator Modal */}
      {resources && (
        <BatchAndWhatIfModal
          open={batchWhatIfOpen}
          onClose={() => setBatchWhatIfOpen(false)}
          userRoleCode={session!.user.roleCode}
          userDepartmentId={session!.user.departmentId}
          resources={resources}
          onBatchApplied={(firstVersionId, summaryText) => {
            void loadWorkspaceList().then(() => {
              if (firstVersionId) {
                setSelectedId(firstVersionId);
                setSearchParams({ versionId: String(firstVersionId) });
                void loadDetail(firstVersionId);
              }
            });
            setBanner({ type: 'ok', text: summaryText });
          }}
        />
      )}
    </div>
  );
}
