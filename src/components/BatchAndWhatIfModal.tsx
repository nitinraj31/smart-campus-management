import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FlaskConical,
  Layers,
  Play,
  Sparkles,
  X,
} from 'lucide-react';
import { apiFetch } from '../services/api.ts';
import type { WhatIfScenarioType, WhatIfSimulationResult } from '../domain/whatIfSimulator.ts';

export interface BatchSolverResources {
  departments: Array<{ id: number; code: string; name: string }>;
  allDepartments?: Array<{ id: number; code: string; name: string }>;
  sections: Array<{ id: number; name: string; departmentId: number; studentCount?: number }>;
  faculty: Array<{ id: number; fullName: string; departmentId: number; maxWeeklyHours?: number }>;
  allFaculty?: Array<{ id: number; fullName: string; departmentId: number; maxWeeklyHours?: number }>;
  classrooms: Array<{ id: number; roomNumber: string; capacity: number }>;
  laboratories: Array<{ id: number; labCode: string; name: string; capacity: number }>;
}

interface BatchSectionResult {
  sectionId: number;
  sectionName: string;
  studentCount: number;
  currentVersionId: number | null;
  currentStatus: string;
  currentScore: number;
  currentConflicts: number;
  generatedScore: number;
  hardConflictsCount: number;
  unscheduledCount: number;
  strategyName: string;
  appliedVersionId: number | null;
  appliedAction: string;
}

interface BatchGenerateResponse {
  departmentCode: string;
  departmentName: string;
  sectionsProcessed: number;
  applied: boolean;
  results: BatchSectionResult[];
}

interface BatchAndWhatIfModalProps {
  open: boolean;
  onClose: () => void;
  userRoleCode: string;
  userDepartmentId: number | null;
  resources: BatchSolverResources;
  onBatchApplied: (firstVersionId: number | null, summaryText: string) => void;
}

export function BatchAndWhatIfModal({
  open,
  onClose,
  userRoleCode,
  userDepartmentId,
  resources,
  onBatchApplied,
}: BatchAndWhatIfModalProps) {
  const [activeTab, setActiveTab] = useState<'BATCH' | 'WHATIF'>('BATCH');

  const departmentOptions = useMemo(() => {
    const list = resources.departments;
    if (userRoleCode === 'DEPT_COORDINATOR' && userDepartmentId) {
      return list.filter((d) => d.id === userDepartmentId);
    }
    return list;
  }, [resources.departments, userDepartmentId, userRoleCode]);

  const [batchDeptId, setBatchDeptId] = useState<number>(
    () => userDepartmentId ?? departmentOptions[0]?.id ?? 0,
  );
  const [selectedSectionIds, setSelectedSectionIds] = useState<number[]>([]);
  const [batchRunning, setBatchRunning] = useState(false);
  const [batchApplying, setBatchApplying] = useState(false);
  const [batchError, setBatchError] = useState<string | null>(null);
  const [batchResult, setBatchResult] = useState<BatchGenerateResponse | null>(null);

  // What-If Simulator State
  const [scenarioType, setScenarioType] = useState<WhatIfScenarioType>('ROOM_OFFLINE');
  const [offlineKind, setOfflineKind] = useState<'LAB' | 'CLASSROOM'>('LAB');
  const [offlineClassroomId, setOfflineClassroomId] = useState<number>(
    () => resources.classrooms[0]?.id ?? 0,
  );
  const [offlineLaboratoryId, setOfflineLaboratoryId] = useState<number>(
    () => resources.laboratories[0]?.id ?? 0,
  );
  const facultyPool = resources.allFaculty ?? resources.faculty;
  const [targetFacultyId, setTargetFacultyId] = useState<number>(() => facultyPool[0]?.id ?? 0);
  const [newMaxWeeklyHours, setNewMaxWeeklyHours] = useState<number>(10);
  const [targetSectionId, setTargetSectionId] = useState<number>(
    () => resources.sections[0]?.id ?? 0,
  );
  const [newStudentCount, setNewStudentCount] = useState<number>(75);
  const [simRunning, setSimRunning] = useState(false);
  const [simError, setSimError] = useState<string | null>(null);
  const [simResult, setSimResult] = useState<WhatIfSimulationResult | null>(null);

  if (!open) return null;

  const deptSections = resources.sections.filter((s) => s.departmentId === batchDeptId);

  const toggleSectionSelection = (secId: number) => {
    setSelectedSectionIds((prev) =>
      prev.includes(secId) ? prev.filter((id) => id !== secId) : [...prev, secId],
    );
  };

  const runBatchSolve = async (applyImmediately: boolean) => {
    if (applyImmediately) {
      setBatchApplying(true);
    } else {
      setBatchRunning(true);
    }
    setBatchError(null);

    try {
      const payload = {
        departmentId: batchDeptId || undefined,
        sectionIds: selectedSectionIds.length > 0 ? selectedSectionIds : undefined,
        applyImmediately,
      };
      const res = await apiFetch<BatchGenerateResponse>('/api/timetables/batch-generate', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setBatchResult(res);

      if (applyImmediately) {
        const firstId = res.results.find((r) => r.appliedVersionId)?.appliedVersionId ?? null;
        onBatchApplied(
          firstId,
          `Batch solver updated ${res.sectionsProcessed} section(s) in ${res.departmentCode} with cross-section de-confliction.`,
        );
        onClose();
      }
    } catch (err) {
      setBatchError(err instanceof Error ? err.message : 'Batch solver failed.');
    } finally {
      setBatchRunning(false);
      setBatchApplying(false);
    }
  };

  const runWhatIfSimulation = async () => {
    setSimRunning(true);
    setSimError(null);
    try {
      const res = await apiFetch<WhatIfSimulationResult>('/api/timetables/what-if', {
        method: 'POST',
        body: JSON.stringify({
          scenarioType,
          offlineClassroomId:
            scenarioType === 'ROOM_OFFLINE' && offlineKind === 'CLASSROOM'
              ? offlineClassroomId
              : undefined,
          offlineLaboratoryId:
            scenarioType === 'ROOM_OFFLINE' && offlineKind === 'LAB'
              ? offlineLaboratoryId
              : undefined,
          targetFacultyId: scenarioType === 'FACULTY_CAP_REDUCTION' ? targetFacultyId : undefined,
          newMaxWeeklyHours:
            scenarioType === 'FACULTY_CAP_REDUCTION' ? newMaxWeeklyHours : undefined,
          targetSectionId: scenarioType === 'SECTION_GROWTH' ? targetSectionId : undefined,
          newStudentCount: scenarioType === 'SECTION_GROWTH' ? newStudentCount : undefined,
        }),
      });
      setSimResult(res);
    } catch (err) {
      setSimError(err instanceof Error ? err.message : 'What-If simulation failed.');
    } finally {
      setSimRunning(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4 no-print"
      role="dialog"
      aria-modal="true"
      aria-label="Department Batch Solver and What-If Impact Simulator"
    >
      <div className="bg-white border border-[#E4E7EC] rounded-lg w-full max-w-4xl max-h-[90vh] flex flex-col shadow-xl">
        <div className="px-5 py-4 border-b border-[#E4E7EC] flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-[#142B4A]">
              Department Batch Solver & What-If Impact Studio
            </h2>
            <p className="text-xs text-[#667085] mt-0.5">
              Optimize multiple sections together without faculty/room collisions, or stress-test campus changes before applying.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Batch and What-If studio"
            className="p-1.5 rounded-md text-[#667085] hover:bg-[#F5F7FA]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Switcher Tabs */}
        <div className="px-5 pt-3 border-b border-[#E4E7EC] flex items-center gap-2 bg-[#FCFCFD]">
          <button
            type="button"
            onClick={() => setActiveTab('BATCH')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border-b-2 transition-colors ${
              activeTab === 'BATCH'
                ? 'border-[#168C88] text-[#142B4A] bg-white'
                : 'border-transparent text-[#667085] hover:text-[#202A36]'
            }`}
          >
            <Layers className="w-3.5 h-3.5 text-[#168C88]" />
            <span>Department Batch Solver</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('WHATIF')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border-b-2 transition-colors ${
              activeTab === 'WHATIF'
                ? 'border-[#142B4A] text-[#142B4A] bg-white'
                : 'border-transparent text-[#667085] hover:text-[#202A36]'
            }`}
          >
            <FlaskConical className="w-3.5 h-3.5 text-[#355C7D]" />
            <span>What-If Impact Simulator</span>
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {activeTab === 'BATCH' ? (
            <>
              <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end bg-[#F9FAFB] border border-[#E4E7EC] rounded-lg p-4">
                <div className="md:col-span-4">
                  <label className="block text-xs font-medium text-[#202A36] mb-1">
                    Department Scope
                  </label>
                  <select
                    aria-label="Batch solver department"
                    value={batchDeptId}
                    onChange={(e) => {
                      setBatchDeptId(Number(e.target.value));
                      setSelectedSectionIds([]);
                      setBatchResult(null);
                    }}
                    className="w-full px-3 py-2 text-xs border border-[#D0D5DD] rounded-md bg-white"
                  >
                    {departmentOptions.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.code} — {d.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="md:col-span-5">
                  <div className="text-xs font-medium text-[#202A36] mb-1">
                    Sections Included ({selectedSectionIds.length === 0 ? `All ${deptSections.length}` : selectedSectionIds.length})
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {deptSections.map((s) => {
                      const active = selectedSectionIds.includes(s.id);
                      return (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => toggleSectionSelection(s.id)}
                          className={`px-2.5 py-1 text-[11px] font-medium rounded border transition-colors ${
                            active
                              ? 'bg-[#142B4A] text-white border-[#142B4A]'
                              : 'bg-white text-[#475467] border-[#D0D5DD] hover:border-[#142B4A]'
                          }`}
                        >
                          {s.name}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="md:col-span-3 flex justify-end gap-2">
                  <button
                    type="button"
                    disabled={batchRunning || batchApplying || deptSections.length === 0}
                    onClick={() => void runBatchSolve(false)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#142B4A] text-white rounded-md hover:bg-[#1E3D66] disabled:opacity-50"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{batchRunning ? 'Solving...' : 'Preview Batch Optimization'}</span>
                  </button>
                </div>
              </div>

              {batchError && (
                <div className="p-3 rounded-md bg-[#FEF3F2] border border-[#FECDCA] text-xs text-[#B42318]">
                  {batchError}
                </div>
              )}

              {batchResult && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3 bg-[#F0FDFB] border border-[#99F6E4] rounded-lg px-4 py-3">
                    <div>
                      <div className="text-xs font-semibold text-[#142B4A]">
                        Batch Preview Ready — {batchResult.departmentCode} ({batchResult.sectionsProcessed} sections solved sequentially)
                      </div>
                      <p className="text-[11px] text-[#475467] mt-0.5">
                        Each section carries forward newly allocated faculty, classroom, and lab busy slots so the batch stays de-conflicted. Published schedules remain untouched until cloned as drafts.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={batchApplying}
                      onClick={() => void runBatchSolve(true)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#168C88] text-white rounded-md hover:bg-[#137975] disabled:opacity-50 shrink-0"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>{batchApplying ? 'Saving Drafts...' : 'Apply Batch Drafts'}</span>
                    </button>
                  </div>

                  <div className="border border-[#E4E7EC] rounded-lg overflow-hidden">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-[#F9FAFB] border-b border-[#E4E7EC] text-[11px] font-semibold text-[#667085] uppercase">
                          <th className="px-3.5 py-2.5">Section</th>
                          <th className="px-3.5 py-2.5">Current Version</th>
                          <th className="px-3.5 py-2.5">Optimized Score</th>
                          <th className="px-3.5 py-2.5">Hard Conflicts</th>
                          <th className="px-3.5 py-2.5">Strategy</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E4E7EC]">
                        {batchResult.results.map((r) => (
                          <tr key={r.sectionId} className="hover:bg-[#FCFCFD]">
                            <td className="px-3.5 py-2.5">
                              <div className="font-semibold text-[#142B4A]">{r.sectionName}</div>
                              <div className="text-[11px] text-[#667085] font-mono tabular-nums">
                                {r.studentCount} students
                              </div>
                            </td>
                            <td className="px-3.5 py-2.5 font-mono tabular-nums text-[#475467]">
                              {r.currentStatus} ({r.currentScore}/100 · {r.currentConflicts} conflicts)
                            </td>
                            <td className="px-3.5 py-2.5 font-mono tabular-nums font-bold text-[#168C88]">
                              {r.generatedScore}/100
                            </td>
                            <td className="px-3.5 py-2.5 font-mono tabular-nums">
                              <span
                                className={
                                  r.hardConflictsCount === 0
                                    ? 'text-[#027A48] font-semibold'
                                    : 'text-[#B42318] font-semibold'
                                }
                              >
                                {r.hardConflictsCount} collisions
                              </span>
                            </td>
                            <td className="px-3.5 py-2.5 text-[#355C7D]">{r.strategyName}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          ) : (
            <>
              <div className="bg-[#F9FAFB] border border-[#E4E7EC] rounded-lg p-4 space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#202A36] mb-1">
                      What-If Disruption Scenario
                    </label>
                    <select
                      aria-label="What-If scenario type"
                      value={scenarioType}
                      onChange={(e) => {
                        setScenarioType(e.target.value as WhatIfScenarioType);
                        setSimResult(null);
                      }}
                      className="w-full px-3 py-2 text-xs border border-[#D0D5DD] rounded-md bg-white"
                    >
                      <option value="ROOM_OFFLINE">Take Room / Lab Offline for Maintenance</option>
                      <option value="FACULTY_CAP_REDUCTION">Reduce Faculty Weekly Hour Cap</option>
                      <option value="SECTION_GROWTH">Increase Section Enrollment Count</option>
                    </select>
                  </div>

                  {scenarioType === 'ROOM_OFFLINE' && (
                    <>
                      <div>
                        <label className="block text-xs font-medium text-[#202A36] mb-1">
                          Resource Type
                        </label>
                        <select
                          aria-label="Offline resource type"
                          value={offlineKind}
                          onChange={(e) => setOfflineKind(e.target.value as 'LAB' | 'CLASSROOM')}
                          className="w-full px-3 py-2 text-xs border border-[#D0D5DD] rounded-md bg-white"
                        >
                          <option value="LAB">Laboratory</option>
                          <option value="CLASSROOM">Classroom</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-[#202A36] mb-1">
                          Target {offlineKind === 'LAB' ? 'Laboratory' : 'Classroom'}
                        </label>
                        {offlineKind === 'LAB' ? (
                          <select
                            aria-label="Target offline laboratory"
                            value={offlineLaboratoryId}
                            onChange={(e) => setOfflineLaboratoryId(Number(e.target.value))}
                            className="w-full px-3 py-2 text-xs border border-[#D0D5DD] rounded-md bg-white"
                          >
                            {resources.laboratories.map((l) => (
                              <option key={l.id} value={l.id}>
                                {l.labCode} — {l.name} ({l.capacity} cap)
                              </option>
                            ))}
                          </select>
                        ) : (
                          <select
                            aria-label="Target offline classroom"
                            value={offlineClassroomId}
                            onChange={(e) => setOfflineClassroomId(Number(e.target.value))}
                            className="w-full px-3 py-2 text-xs border border-[#D0D5DD] rounded-md bg-white"
                          >
                            {resources.classrooms.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.roomNumber} ({c.capacity} seats)
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                    </>
                  )}

                  {scenarioType === 'FACULTY_CAP_REDUCTION' && (
                    <>
                      <div>
                        <label className="block text-xs font-medium text-[#202A36] mb-1">
                          Faculty Member
                        </label>
                        <select
                          aria-label="Target faculty member"
                          value={targetFacultyId}
                          onChange={(e) => setTargetFacultyId(Number(e.target.value))}
                          className="w-full px-3 py-2 text-xs border border-[#D0D5DD] rounded-md bg-white"
                        >
                          {facultyPool.map((f) => (
                            <option key={f.id} value={f.id}>
                              {f.fullName}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-[#202A36] mb-1">
                          Simulated Weekly Cap (hrs)
                        </label>
                        <input
                          type="number"
                          min={2}
                          max={24}
                          aria-label="New weekly hour cap"
                          value={newMaxWeeklyHours}
                          onChange={(e) => setNewMaxWeeklyHours(Number(e.target.value) || 2)}
                          className="w-full px-3 py-2 text-xs border border-[#D0D5DD] rounded-md bg-white font-mono tabular-nums"
                        />
                      </div>
                    </>
                  )}

                  {scenarioType === 'SECTION_GROWTH' && (
                    <>
                      <div>
                        <label className="block text-xs font-medium text-[#202A36] mb-1">
                          Target Section
                        </label>
                        <select
                          aria-label="Target section"
                          value={targetSectionId}
                          onChange={(e) => setTargetSectionId(Number(e.target.value))}
                          className="w-full px-3 py-2 text-xs border border-[#D0D5DD] rounded-md bg-white"
                        >
                          {resources.sections.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name} ({s.studentCount ?? 60} current)
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-[#202A36] mb-1">
                          Simulated Enrollment
                        </label>
                        <input
                          type="number"
                          min={20}
                          max={160}
                          aria-label="Simulated student count"
                          value={newStudentCount}
                          onChange={(e) => setNewStudentCount(Number(e.target.value) || 30)}
                          className="w-full px-3 py-2 text-xs border border-[#D0D5DD] rounded-md bg-white font-mono tabular-nums"
                        />
                      </div>
                    </>
                  )}
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={simRunning}
                    onClick={() => void runWhatIfSimulation()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#142B4A] text-white rounded-md hover:bg-[#1E3D66] disabled:opacity-50"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>{simRunning ? 'Simulating Impact...' : 'Simulate Impact'}</span>
                  </button>
                </div>
              </div>

              {simError && (
                <div className="p-3 rounded-md bg-[#FEF3F2] border border-[#FECDCA] text-xs text-[#B42318]">
                  {simError}
                </div>
              )}

              {simResult && (
                <div className="space-y-4">
                  <div
                    className={`p-4 rounded-lg border flex flex-wrap items-center justify-between gap-4 ${
                      simResult.severity === 'HIGH'
                        ? 'bg-[#FEF3F2] border-[#FECDCA]'
                        : simResult.severity === 'MEDIUM'
                          ? 'bg-[#FFFAEB] border-[#FEDF89]'
                          : 'bg-[#ECFDF3] border-[#ABEFC6]'
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      {simResult.impactedCount === 0 ? (
                        <CheckCircle2 className="w-4 h-4 text-[#027A48] shrink-0 mt-0.5" />
                      ) : (
                        <AlertTriangle
                          className={`w-4 h-4 shrink-0 mt-0.5 ${
                            simResult.severity === 'HIGH' ? 'text-[#B42318]' : 'text-[#B54708]'
                          }`}
                        />
                      )}
                      <div>
                        <div className="text-xs font-bold text-[#142B4A]">
                          {simResult.headline}
                        </div>
                        <div className="text-[11px] text-[#475467] mt-0.5">
                          Scanned {simResult.totalSessionsScanned} active institutional sessions across published & working versions. Read-only simulation — no live timetables were modified.
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-4 text-xs font-mono tabular-nums">
                      <div>
                        <span className="text-[#667085]">Impacted:</span>{' '}
                        <strong className="text-[#142B4A]">{simResult.impactedCount}</strong>
                      </div>
                      <div>
                        <span className="text-[#667085]">Auto-Resolvable:</span>{' '}
                        <strong className="text-[#027A48]">{simResult.autoResolvableCount}</strong>
                      </div>
                      <div>
                        <span className="text-[#667085]">Critical:</span>{' '}
                        <strong className="text-[#B42318]">{simResult.criticalUnresolvedCount}</strong>
                      </div>
                    </div>
                  </div>

                  {simResult.impactedItems.length > 0 && (
                    <div className="border border-[#E4E7EC] rounded-lg overflow-hidden">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-[#F9FAFB] border-b border-[#E4E7EC] text-[11px] font-semibold text-[#667085] uppercase">
                            <th className="px-3.5 py-2.5">Section & Slot</th>
                            <th className="px-3.5 py-2.5">Session</th>
                            <th className="px-3.5 py-2.5">Resource</th>
                            <th className="px-3.5 py-2.5">Detected Issue</th>
                            <th className="px-3.5 py-2.5">Suggested Mitigation</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E4E7EC]">
                          {simResult.impactedItems.map((item, idx) => (
                            <tr key={idx} className="hover:bg-[#FCFCFD]">
                              <td className="px-3.5 py-2.5">
                                <div className="font-semibold text-[#142B4A]">
                                  {item.sectionName}
                                </div>
                                <div className="text-[11px] font-mono tabular-nums text-[#667085]">
                                  {item.dayOfWeek} Slot {item.slotNumber}
                                </div>
                              </td>
                              <td className="px-3.5 py-2.5">
                                <div className="font-mono font-semibold text-[#142B4A]">
                                  {item.subjectCode}
                                </div>
                                <div className="text-[11px] text-[#667085]">{item.facultyName}</div>
                              </td>
                              <td className="px-3.5 py-2.5 font-mono text-[#355C7D]">
                                {item.currentResource}
                              </td>
                              <td className="px-3.5 py-2.5 text-[#B42318]">{item.issue}</td>
                              <td className="px-3.5 py-2.5">
                                <span
                                  className={
                                    item.resolvableLocally
                                      ? 'text-[#027A48] font-medium'
                                      : 'text-[#B42318] font-medium'
                                  }
                                >
                                  {item.suggestedAction}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
