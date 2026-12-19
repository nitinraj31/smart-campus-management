import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Building2,
  CalendarClock,
  CheckCircle2,
  Clock,
  Plus,
  Printer,
  Send,
  Sparkles,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { apiFetch } from '../services/api.ts';
import type {
  AdjustmentStatus,
  AdjustmentType,
  RankedSubstituteCandidate,
  RescheduleSlotOption,
} from '../domain/substitutionEngine.ts';
import { SubstitutionTimelineGantt } from '../components/SubstitutionTimelineGantt.tsx';
import { DutySlipModal } from '../components/DutySlipModal.tsx';
import {
  FacultyLeavePanel,
  type FacultyDutyBalanceRow,
} from '../components/FacultyLeavePanel.tsx';
import { ExportToolbar } from '../components/ExportToolbar.tsx';
import {
  exportSubstitutionsCsv,
  exportSubstitutionsPdf,
  type DutySlipPdfInput,
} from '../services/exportService.ts';

interface SchedulableEntry {
  id: number;
  timetableVersionId: number;
  dayOfWeek: string;
  slotNumber: number;
  durationSlots: number;
  entryType: 'THEORY' | 'PRACTICAL' | 'TUTORIAL';
  subjectId: number | null;
  subjectCode: string;
  subjectName: string;
  facultyId: number | null;
  facultyName: string;
  classroomId: number | null;
  classroomCode: string;
  laboratoryId: number | null;
  laboratoryCode: string;
}

interface SchedulableVersion {
  versionId: number;
  title: string;
  status: string;
  departmentId: number;
  departmentCode: string;
  sectionId: number;
  sectionName: string;
  studentCount: number;
  entries: SchedulableEntry[];
}

interface TimeSlotDef {
  slotNumber: number;
  label: string;
  startTime: string;
  endTime: string;
  isBreak: boolean;
}

interface AdjustmentRow {
  id: number;
  timetableVersionId: number;
  timetableEntryId: number;
  versionTitle: string;
  departmentId: number;
  departmentCode: string;
  sectionId: number;
  sectionName: string;
  adjustmentType: AdjustmentType;
  effectiveDate: string;
  originalDay: string;
  originalSlot: number;
  durationSlots: number;
  subjectCode: string;
  subjectName: string;
  originalFacultyName: string;
  replacementFacultyName: string | null;
  targetDay: string | null;
  targetSlot: number | null;
  targetRoomLabel: string;
  reason: string;
  status: AdjustmentStatus;
  requestedByName: string;
  reviewedByName: string | null;
  reviewRemarks: string;
  createdAt: string;
  reviewedAt: string | null;
}

interface CompatibleRoom {
  id: number;
  code: string;
  name: string;
  capacity: number;
  isLab: boolean;
  isFree: boolean;
}

interface SubstitutionsResponse {
  adjustments: AdjustmentRow[];
  schedulableVersions: SchedulableVersion[];
  timeSlots: TimeSlotDef[];
}

interface CandidatesResponse {
  rankedFaculty: RankedSubstituteCandidate[];
  rescheduleSlots: RescheduleSlotOption[];
  compatibleRooms: CompatibleRoom[];
}

function getDefaultEffectiveDate(): string {
  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
  return tomorrow.toISOString().slice(0, 10);
}

const TYPE_META: Record<AdjustmentType, { label: string; badge: string }> = {
  SUBSTITUTION: {
    label: 'Faculty Substitution',
    badge: 'bg-[#EFF8FF] text-[#175CD3] border-[#B2DDFF]',
  },
  RESCHEDULE: {
    label: 'Slot Reschedule',
    badge: 'bg-[#F0FDF9] text-[#168C88] border-[#CCFBEF]',
  },
  ROOM_SWAP: {
    label: 'Room / Lab Swap',
    badge: 'bg-[#FFFAEB] text-[#B54708] border-[#FEDF89]',
  },
  CANCELLATION: {
    label: 'Session Cancellation',
    badge: 'bg-[#FEF3F2] text-[#B42318] border-[#FECDCA]',
  },
};

const STATUS_META: Record<
  AdjustmentStatus,
  { label: string; badge: string; icon: typeof CheckCircle2 }
> = {
  PENDING_APPROVAL: {
    label: 'Pending Approval',
    badge: 'bg-[#FFFAEB] text-[#B54708] border-[#FEDF89]',
    icon: Clock,
  },
  APPROVED: {
    label: 'Approved & Live',
    badge: 'bg-[#ECFDF3] text-[#027A48] border-[#ABEFC6]',
    icon: CheckCircle2,
  },
  REJECTED: {
    label: 'Rejected',
    badge: 'bg-[#FEF3F2] text-[#B42318] border-[#FECDCA]',
    icon: XCircle,
  },
  CANCELLED: {
    label: 'Cancelled',
    badge: 'bg-[#F2F4F7] text-[#344054] border-[#D0D5DD]',
    icon: XCircle,
  },
};

export function SubstitutionsPage() {
  const { session, refreshSession } = useAuth();
  const user = session!.user;
  const canApprove = ['DEPT_COORDINATOR', 'INSTITUTE_COORDINATOR', 'HOD', 'PRINCIPAL'].includes(
    user.roleCode,
  );
  const canCreate = ['FACULTY', 'DEPT_COORDINATOR', 'INSTITUTE_COORDINATOR', 'HOD', 'PRINCIPAL'].includes(
    user.roleCode,
  );

  const [data, setData] = useState<SubstitutionsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Builder & view state
  const [builderOpen, setBuilderOpen] = useState(false);
  const [displayMode, setDisplayMode] = useState<'BOTH' | 'TIMELINE' | 'QUEUE' | 'LEAVE'>('BOTH');
  const [activeDutySlip, setActiveDutySlip] = useState<DutySlipPdfInput | null>(null);
  const [dutyBalanceRows, setDutyBalanceRows] = useState<FacultyDutyBalanceRow[]>([]);
  const [facultyOptions, setFacultyOptions] = useState<Array<{ id: number; fullName: string }>>([]);
  const [selectedVersionId, setSelectedVersionId] = useState<number>(0);
  const [selectedEntryId, setSelectedEntryId] = useState<number>(0);
  const [effectiveDate, setEffectiveDate] = useState<string>(getDefaultEffectiveDate);
  const [adjustmentType, setAdjustmentType] = useState<AdjustmentType>('SUBSTITUTION');
  const [reason, setReason] = useState<string>(
    'Faculty unavailable due to academic duty — arranging conflict-free coverage.',
  );

  const [candidates, setCandidates] = useState<CandidatesResponse | null>(null);
  const [candidatesLoading, setCandidatesLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Queue filter & rejection remarks state
  const [statusFilter, setStatusFilter] = useState<'ALL' | AdjustmentStatus>('ALL');
  const [rejectingId, setRejectingId] = useState<number | null>(null);
  const [rejectRemarks, setRejectRemarks] = useState('');
  const [decisionBusyId, setDecisionBusyId] = useState<number | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<SubstitutionsResponse>('/api/substitutions');
      setData(res);
      setErrorMsg(null);
      if (res.schedulableVersions.length > 0) {
        setSelectedVersionId((prev) => {
          const valid = res.schedulableVersions.some((v) => v.versionId === prev);
          return valid ? prev : res.schedulableVersions[0].versionId;
        });
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load substitutions.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
    apiFetch<{ faculty: Array<{ id: number; fullName: string }> }>('/api/resources')
      .then((r) => setFacultyOptions(r.faculty))
      .catch(() => {});
  }, [loadData]);

  const activeVersion = useMemo(
    () => data?.schedulableVersions.find((v) => v.versionId === selectedVersionId) ?? null,
    [data, selectedVersionId],
  );

  useEffect(() => {
    if (!activeVersion) {
      setSelectedEntryId(0);
      return;
    }
    setSelectedEntryId((prev) => {
      const valid = activeVersion.entries.some((e) => e.id === prev);
      return valid ? prev : activeVersion.entries[0]?.id ?? 0;
    });
  }, [activeVersion]);

  const activeEntry = useMemo(
    () => activeVersion?.entries.find((e) => e.id === selectedEntryId) ?? null,
    [activeVersion, selectedEntryId],
  );

  const slotLabelMap = useMemo(() => {
    const map = new Map<number, string>();
    for (const s of data?.timeSlots ?? []) {
      map.set(s.slotNumber, s.label);
    }
    return map;
  }, [data]);

  const loadCandidates = useCallback(async () => {
    if (!selectedVersionId || !selectedEntryId || !effectiveDate) {
      setCandidates(null);
      return;
    }
    setCandidatesLoading(true);
    try {
      const res = await apiFetch<CandidatesResponse>('/api/substitutions/candidates', {
        method: 'POST',
        body: JSON.stringify({
          versionId: selectedVersionId,
          entryId: selectedEntryId,
          effectiveDate,
        }),
      });
      setCandidates(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to compute ranked candidates.');
    } finally {
      setCandidatesLoading(false);
    }
  }, [selectedVersionId, selectedEntryId, effectiveDate]);

  useEffect(() => {
    void loadCandidates();
  }, [loadCandidates]);

  const handleSubmitAdjustment = async (opts: {
    replacementFacultyId?: number | null;
    targetDay?: string;
    targetSlot?: number;
    targetClassroomId?: number | null;
    targetLaboratoryId?: number | null;
    approveImmediately: boolean;
  }) => {
    if (!selectedVersionId || !selectedEntryId) return;
    if (!reason.trim()) {
      setErrorMsg('Please provide a reason for this schedule adjustment.');
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await apiFetch('/api/substitutions', {
        method: 'POST',
        body: JSON.stringify({
          versionId: selectedVersionId,
          entryId: selectedEntryId,
          adjustmentType,
          effectiveDate,
          replacementFacultyId: opts.replacementFacultyId ?? null,
          targetDay: opts.targetDay,
          targetSlot: opts.targetSlot,
          targetClassroomId: opts.targetClassroomId ?? null,
          targetLaboratoryId: opts.targetLaboratoryId ?? null,
          reason: reason.trim(),
          approveImmediately: opts.approveImmediately,
        }),
      });
      setSuccessMsg(
        opts.approveImmediately
          ? 'Schedule adjustment approved and live alerts dispatched to section students and faculty.'
          : 'Schedule adjustment request submitted for Coordinator/HOD review.',
      );
      await loadData();
      await loadCandidates();
      await refreshSession();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save schedule adjustment.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDecision = async (adjId: number, action: 'APPROVE' | 'REJECT', remarks?: string) => {
    if (action === 'REJECT' && !String(remarks || '').trim()) {
      setErrorMsg('Rejection remarks are required for the governance audit trail.');
      return;
    }
    setDecisionBusyId(adjId);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await apiFetch(`/api/substitutions/${adjId}/decision`, {
        method: 'POST',
        body: JSON.stringify({ action, remarks: remarks ?? '' }),
      });
      setRejectingId(null);
      setRejectRemarks('');
      setSuccessMsg(
        action === 'APPROVE'
          ? 'Adjustment approved. Section students and affected faculty have been notified.'
          : 'Adjustment request rejected and logged in the audit trail.',
      );
      await loadData();
      await loadCandidates();
      await refreshSession();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to process decision.');
    } finally {
      setDecisionBusyId(null);
    }
  };

  if (loading && !data) {
    return (
      <div className="p-6 text-xs text-[#667085]">
        Loading live substitution engine and published schedules...
      </div>
    );
  }

  const adjustments = data?.adjustments ?? [];
  const pendingCount = adjustments.filter((a) => a.status === 'PENDING_APPROVAL').length;
  const approvedCount = adjustments.filter((a) => a.status === 'APPROVED').length;
  const filteredAdjustments =
    statusFilter === 'ALL' ? adjustments : adjustments.filter((a) => a.status === statusFilter);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#142B4A]">
            Live Faculty Substitution &amp; Reschedule Manager
          </h1>
          <p className="text-xs text-[#667085] mt-0.5">
            AI-ranked conflict-free coverage, ad-hoc slot rescheduling, Coordinator/HOD governance sign-off, and instant student/faculty alerts.
          </p>
        </div>

        {canCreate && (
          <button
            type="button"
            onClick={() => setBuilderOpen((open) => !open)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-md text-xs font-semibold bg-[#168C88] text-white hover:bg-[#127370] transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>{builderOpen ? 'Hide Assignment Builder' : 'New Substitution / Reschedule'}</span>
          </button>
        )}
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#E4E7EC] rounded-lg p-4">
          <div className="text-xs text-[#667085]">Pending Approval</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-[#B54708] mt-1">
            {pendingCount}
          </div>
          <div className="text-[11px] text-[#667085] mt-1">Awaiting Coordinator or HOD decision</div>
        </div>
        <div className="bg-white border border-[#E4E7EC] rounded-lg p-4">
          <div className="text-xs text-[#667085]">Approved Live Adjustments</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-[#027A48] mt-1">
            {approvedCount}
          </div>
          <div className="text-[11px] text-[#667085] mt-1">Active in portals &amp; ICS feeds</div>
        </div>
        <div className="bg-white border border-[#E4E7EC] rounded-lg p-4">
          <div className="text-xs text-[#667085]">Published / Approved Timetables</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-[#142B4A] mt-1">
            {data?.schedulableVersions.length ?? 0}
          </div>
          <div className="text-[11px] text-[#667085] mt-1">Eligible for live coverage</div>
        </div>
        <div className="bg-white border border-[#E4E7EC] rounded-lg p-4">
          <div className="text-xs text-[#667085]">Governance Scope</div>
          <div className="text-sm font-semibold text-[#142B4A] mt-1.5">
            {user.roleName}
          </div>
          <div className="text-[11px] text-[#667085] mt-1">
            {user.departmentCode ? `Department ${user.departmentCode}` : 'Institutional View'}
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-md bg-[#FEF3F2] border border-[#FECDCA] text-xs text-[#B42318] flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div className="p-3 rounded-md bg-[#ECFDF3] border border-[#ABEFC6] text-xs text-[#027A48] flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Builder & AI Candidate Ranker */}
      {canCreate && builderOpen && (
        <section className="bg-white border border-[#E4E7EC] rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E4E7EC] flex flex-wrap items-center justify-between gap-3 bg-[#F9FAFB]">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#168C88]" />
              <h2 className="text-sm font-semibold text-[#142B4A]">
                AI-Ranked Substitution &amp; Reschedule Assignment
              </h2>
            </div>
            <span className="text-xs text-[#667085]">
              Cross-checks all sections, faculty availability, workload limits &amp; date overrides
            </span>
          </div>

          {(data?.schedulableVersions.length ?? 0) === 0 ? (
            <div className="p-8 text-center text-xs text-[#667085]">
              No published or Principal-approved timetables found in your scope yet. Publish a timetable first to schedule live substitutions.
            </div>
          ) : (
            <div className="p-5 space-y-5">
              {/* Session Selection Controls */}
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#344054] mb-1">
                    Published / Approved Timetable
                  </label>
                  <select
                    aria-label="Published timetable version"
                    value={selectedVersionId}
                    onChange={(e) => setSelectedVersionId(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs bg-white border border-[#D0D5DD] rounded-md"
                  >
                    {data?.schedulableVersions.map((v) => (
                      <option key={v.versionId} value={v.versionId}>
                        {v.sectionName} · {v.title} ({v.status})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#344054] mb-1">
                    Scheduled Class Session
                  </label>
                  <select
                    aria-label="Scheduled session"
                    value={selectedEntryId}
                    onChange={(e) => setSelectedEntryId(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs bg-white border border-[#D0D5DD] rounded-md"
                  >
                    {activeVersion?.entries.map((ent) => (
                      <option key={ent.id} value={ent.id}>
                        {ent.dayOfWeek} Slot {ent.slotNumber} · {ent.subjectCode} ({ent.facultyName || 'TBD'})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#344054] mb-1">
                    Effective Date
                  </label>
                  <input
                    type="date"
                    aria-label="Effective date"
                    value={effectiveDate}
                    onChange={(e) => setEffectiveDate(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-white border border-[#D0D5DD] rounded-md font-mono tabular-nums"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#344054] mb-1">
                    Adjustment Type
                  </label>
                  <select
                    aria-label="Adjustment type"
                    value={adjustmentType}
                    onChange={(e) => setAdjustmentType(e.target.value as AdjustmentType)}
                    className="w-full px-3 py-2 text-xs bg-white border border-[#D0D5DD] rounded-md"
                  >
                    <option value="SUBSTITUTION">Faculty Substitution</option>
                    <option value="RESCHEDULE">Reschedule to Free Slot</option>
                    <option value="ROOM_SWAP">Room / Lab Swap</option>
                    <option value="CANCELLATION">Cancel Session</option>
                  </select>
                </div>
              </div>

              {/* Active Session Summary + Reason */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
                <div className="lg:col-span-5 p-3.5 rounded-md bg-[#F5F7FA] border border-[#E4E7EC] text-xs space-y-1">
                  <div className="font-semibold text-[#142B4A]">
                    {activeEntry
                      ? `${activeEntry.subjectCode} — ${activeEntry.subjectName}`
                      : 'Select a scheduled session'}
                  </div>
                  {activeEntry && (
                    <div className="text-[#667085] flex flex-wrap gap-x-3 gap-y-1">
                      <span>
                        Slot: <strong className="text-[#202A36]">{activeEntry.dayOfWeek} Slot {activeEntry.slotNumber}</strong>{' '}
                        ({slotLabelMap.get(activeEntry.slotNumber) ?? ''})
                      </span>
                      <span>
                        Regular Faculty: <strong className="text-[#202A36]">{activeEntry.facultyName}</strong>
                      </span>
                      <span>
                        Room: <strong className="text-[#202A36]">{activeEntry.laboratoryCode || activeEntry.classroomCode || 'Assigned'}</strong>
                      </span>
                    </div>
                  )}
                </div>

                <div className="lg:col-span-7">
                  <label className="block text-xs font-medium text-[#344054] mb-1">
                    Operational Reason (logged to governance audit trail)
                  </label>
                  <input
                    type="text"
                    aria-label="Reason for adjustment"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="e.g., Faculty attending accreditation board / lab maintenance"
                    className="w-full px-3 py-2 text-xs bg-white border border-[#D0D5DD] rounded-md"
                  />
                </div>
              </div>

              {/* Dynamic Candidates Area */}
              {candidatesLoading ? (
                <div className="p-6 text-xs text-[#667085] text-center border border-dashed border-[#D0D5DD] rounded-md">
                  Evaluating cross-section timetables, faculty availability, and date conflicts...
                </div>
              ) : (
                <>
                  {adjustmentType === 'SUBSTITUTION' && (
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between">
                        <h3 className="text-xs font-semibold uppercase tracking-wide text-[#355C7D]">
                          AI-Ranked Substitute Candidates ({candidates?.rankedFaculty.length ?? 0})
                        </h3>
                        <span className="text-[11px] text-[#667085]">
                          Sorted by conflict-free availability, subject expertise &amp; remaining daily capacity
                        </span>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {candidates?.rankedFaculty.slice(0, 6).map((cand, idx) => (
                          <div
                            key={cand.facultyId}
                            className={`p-3.5 rounded-lg border flex flex-col justify-between gap-3 ${
                              cand.isConflictFree
                                ? 'bg-white border-[#D0D5DD]'
                                : 'bg-[#FAFAFB] border-[#E4E7EC] opacity-85'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <span className="text-xs font-mono tabular-nums font-semibold text-[#667085]">
                                    #{idx + 1}
                                  </span>
                                  <span className="text-sm font-semibold text-[#142B4A] truncate">
                                    {cand.fullName}
                                  </span>
                                  <span className="text-[11px] font-mono text-[#667085]">
                                    ({cand.departmentCode})
                                  </span>
                                </div>
                                <div className="text-[11px] text-[#667085] mt-0.5">
                                  {cand.designation} · Daily {cand.currentDailyHours}/{cand.maxDailyHours}h · Weekly {cand.currentWeeklyHours}/{cand.maxWeeklyHours}h
                                </div>
                              </div>

                              <div className="text-right shrink-0">
                                <div className="text-sm font-bold font-mono tabular-nums text-[#142B4A]">
                                  {cand.score}/100
                                </div>
                                {cand.isConflictFree ? (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-semibold bg-[#ECFDF3] text-[#027A48] border-[#ABEFC6]">
                                    <CheckCircle2 className="w-3 h-3" />
                                    Conflict-Free
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-semibold bg-[#FEF3F2] text-[#B42318] border-[#FECDCA]">
                                    <AlertTriangle className="w-3 h-3" />
                                    Busy / Cap
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="text-[11px] text-[#475467]">
                              {cand.isConflictFree
                                ? cand.reasons.join(' · ')
                                : cand.conflictReason || cand.reasons.join(' · ')}
                            </div>

                            <div className="flex flex-wrap items-center justify-end gap-2 pt-1 border-t border-[#F2F4F7]">
                              {canApprove ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={submitting || !cand.isConflictFree}
                                    onClick={() =>
                                      void handleSubmitAdjustment({
                                        replacementFacultyId: cand.facultyId,
                                        approveImmediately: false,
                                      })
                                    }
                                    className="px-2.5 py-1.5 rounded-md text-xs font-medium border border-[#D0D5DD] text-[#344054] hover:bg-[#F9FAFB] disabled:opacity-45"
                                  >
                                    Queue Pending
                                  </button>
                                  <button
                                    type="button"
                                    disabled={submitting || !cand.isConflictFree}
                                    onClick={() =>
                                      void handleSubmitAdjustment({
                                        replacementFacultyId: cand.facultyId,
                                        approveImmediately: true,
                                      })
                                    }
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold bg-[#168C88] text-white hover:bg-[#127370] disabled:opacity-45"
                                  >
                                    <UserCheck className="w-3.5 h-3.5" />
                                    <span>One-Click Approve &amp; Notify</span>
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  disabled={submitting || !cand.isConflictFree}
                                  onClick={() =>
                                    void handleSubmitAdjustment({
                                      replacementFacultyId: cand.facultyId,
                                      approveImmediately: false,
                                    })
                                  }
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold bg-[#142B4A] text-white hover:bg-[#1F3F6B] disabled:opacity-45"
                                >
                                  <Send className="w-3.5 h-3.5" />
                                  <span>Request Substitute</span>
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {adjustmentType === 'RESCHEDULE' && (
                    <div className="space-y-2.5">
                      <h3 className="text-xs font-semibold uppercase tracking-wide text-[#355C7D]">
                        Conflict-Free Reschedule Slots ({candidates?.rescheduleSlots.length ?? 0})
                      </h3>
                      {(candidates?.rescheduleSlots.length ?? 0) === 0 ? (
                        <div className="p-4 text-xs text-[#667085] bg-[#F9FAFB] border border-[#E4E7EC] rounded-md">
                          No conflict-free time slots found where both section and faculty are available with a compatible room.
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                          {candidates?.rescheduleSlots.slice(0, 6).map((opt) => (
                            <div
                              key={`${opt.dayOfWeek}-${opt.slotNumber}-${opt.roomId}`}
                              className="p-3.5 rounded-lg border border-[#D0D5DD] bg-white flex flex-col justify-between gap-3"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div>
                                  <div className="text-sm font-semibold text-[#142B4A]">
                                    {opt.dayOfWeek} · Slot {opt.slotNumber}
                                  </div>
                                  <div className="text-[11px] text-[#667085]">
                                    {opt.slotLabel} · Room {opt.roomCode} (Cap {opt.roomCapacity})
                                  </div>
                                </div>
                                <span className="text-xs font-mono tabular-nums font-bold text-[#168C88]">
                                  {opt.score}/100
                                </span>
                              </div>
                              <div className="text-[11px] text-[#475467]">
                                {opt.reasons.join(' · ')}
                              </div>
                              <button
                                type="button"
                                disabled={submitting}
                                onClick={() =>
                                  void handleSubmitAdjustment({
                                    targetDay: opt.dayOfWeek,
                                    targetSlot: opt.slotNumber,
                                    targetClassroomId: opt.isLab ? null : opt.roomId,
                                    targetLaboratoryId: opt.isLab ? opt.roomId : null,
                                    approveImmediately: canApprove,
                                  })
                                }
                                className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold bg-[#168C88] text-white hover:bg-[#127370] disabled:opacity-45"
                              >
                                <CalendarClock className="w-3.5 h-3.5" />
                                <span>
                                  {canApprove ? 'Approve Reschedule & Notify' : 'Request Reschedule'}
                                </span>
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {adjustmentType === 'ROOM_SWAP' && (
                    <div className="space-y-2.5">
                      <h3 className="text-xs font-semibold uppercase tracking-wide text-[#355C7D]">
                        Compatible Rooms / Labs at {activeEntry?.dayOfWeek} Slot {activeEntry?.slotNumber}
                      </h3>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        {candidates?.compatibleRooms.map((rm) => (
                          <div
                            key={`${rm.isLab ? 'L' : 'R'}-${rm.id}`}
                            className="p-3.5 rounded-lg border border-[#D0D5DD] bg-white flex flex-col justify-between gap-2.5"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <div className="text-sm font-semibold text-[#142B4A]">
                                  {rm.code}
                                </div>
                                <div className="text-[11px] text-[#667085]">
                                  {rm.name} · Capacity {rm.capacity}
                                </div>
                              </div>
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-semibold ${
                                  rm.isFree
                                    ? 'bg-[#ECFDF3] text-[#027A48] border-[#ABEFC6]'
                                    : 'bg-[#FEF3F2] text-[#B42318] border-[#FECDCA]'
                                }`}
                              >
                                {rm.isFree ? 'Available' : 'Occupied'}
                              </span>
                            </div>
                            <button
                              type="button"
                              disabled={submitting || !rm.isFree}
                              onClick={() =>
                                void handleSubmitAdjustment({
                                  targetClassroomId: rm.isLab ? null : rm.id,
                                  targetLaboratoryId: rm.isLab ? rm.id : null,
                                  approveImmediately: canApprove,
                                })
                              }
                              className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold bg-[#168C88] text-white hover:bg-[#127370] disabled:opacity-45"
                            >
                              <Building2 className="w-3.5 h-3.5" />
                              <span>{canApprove ? 'Approve Room Swap' : 'Request Room Swap'}</span>
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {adjustmentType === 'CANCELLATION' && (
                    <div className="p-4 rounded-lg bg-[#FEF3F2] border border-[#FECDCA] flex flex-wrap items-center justify-between gap-3">
                      <div className="text-xs text-[#B42318]">
                        Cancelling <strong>{activeEntry?.subjectCode}</strong> ({activeEntry?.dayOfWeek} Slot{' '}
                        {activeEntry?.slotNumber}) on <strong className="font-mono">{effectiveDate}</strong> will mark the session cancelled in student &amp; faculty portals and ICS calendar exports.
                      </div>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() =>
                          void handleSubmitAdjustment({
                            approveImmediately: canApprove,
                          })
                        }
                        className="px-4 py-2 rounded-md text-xs font-semibold bg-[#B42318] text-white hover:bg-[#912018] disabled:opacity-45"
                      >
                        {canApprove ? 'Approve Cancellation & Notify' : 'Submit Cancellation Request'}
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </section>
      )}

      {/* Display Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 no-print">
        <div
          role="group"
          aria-label="Substitution workspace view mode"
          className="inline-flex flex-wrap items-center gap-1 p-1 bg-white border border-[#E4E7EC] rounded-md"
        >
          {(
            [
              ['BOTH', 'Timeline & Queue'],
              ['TIMELINE', 'Gantt Timeline Only'],
              ['QUEUE', 'Approval Queue Only'],
              ['LEAVE', 'Leave & Duty Balance'],
            ] as const
          ).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              onClick={() => setDisplayMode(mode)}
              className={`px-3 py-1.5 rounded text-xs font-medium transition-colors ${
                displayMode === mode
                  ? 'bg-[#142B4A] text-white'
                  : 'text-[#475467] hover:text-[#142B4A]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <span className="text-xs text-[#667085] font-mono tabular-nums">
          {adjustments.length} recorded adjustments · {approvedCount} active in portals
        </span>
      </div>

      {/* Export Toolbar */}
      <div className="no-print">
        <ExportToolbar
          label="Export Substitutions & Duty Balance"
          contextText={`${adjustments.length} adjustments · ${dutyBalanceRows.length} faculty tracked`}
          onExportPdf={() =>
            exportSubstitutionsPdf(
              'Faculty Substitutions & Duty Balance Report',
              `${session?.institution?.name ?? 'SmartTime AI'} · Active Adjustments & Fair Cover Ledger`,
              adjustments.map((a) => ({
                id: a.id,
                effectiveDate: a.effectiveDate,
                type: a.adjustmentType,
                section: a.sectionName,
                subject: `${a.subjectCode} ${a.subjectName}`,
                originalFaculty: a.originalFacultyName,
                coveringFaculty: a.replacementFacultyName ?? '—',
                slot: `${a.targetDay ?? a.originalDay} S${a.targetSlot ?? a.originalSlot}`,
                room: a.targetRoomLabel || '—',
                status: a.status,
                reason: a.reason,
              })),
              dutyBalanceRows.map((d) => ({
                facultyName: d.fullName,
                employeeCode: d.employeeCode,
                departmentCode: d.departmentCode,
                coverDutiesCount: d.coverDutiesCount,
                maxWeeklyHours: d.maxWeeklyHours,
              })),
            )
          }
          onExportCsv={() =>
            exportSubstitutionsCsv(
              'smarttime_substitutions_ledger',
              adjustments.map((a) => ({
                id: a.id,
                effectiveDate: a.effectiveDate,
                type: a.adjustmentType,
                section: a.sectionName,
                subject: `${a.subjectCode} ${a.subjectName}`,
                originalFaculty: a.originalFacultyName,
                coveringFaculty: a.replacementFacultyName ?? '—',
                slot: `${a.targetDay ?? a.originalDay} S${a.targetSlot ?? a.originalSlot}`,
                room: a.targetRoomLabel || '—',
                status: a.status,
                reason: a.reason,
              })),
            )
          }
          onPrint={() => window.print()}
        />
      </div>

      {/* Faculty Leave Self-Service & Duty Balance Panel */}
      {displayMode === 'LEAVE' && (
        <FacultyLeavePanel
          mode="GOVERNANCE"
          facultyOptions={facultyOptions}
          onDutyBalanceLoaded={setDutyBalanceRows}
          onLeaveDecision={() => {
            void loadData();
            void refreshSession();
          }}
          onOpenDutySlip={(slip) => setActiveDutySlip(slip)}
        />
      )}

      {/* Interactive Chronological Gantt Timeline */}
      {(displayMode === 'BOTH' || displayMode === 'TIMELINE') && (
        <div className={activeDutySlip ? 'no-print' : ''}>
          <SubstitutionTimelineGantt
            adjustments={adjustments}
            timeSlots={data?.timeSlots ?? []}
            canApprove={canApprove}
            decisionBusyId={decisionBusyId}
            onDecision={handleDecision}
          />
        </div>
      )}

      {/* Governance Queue & History */}
      {(displayMode === 'BOTH' || displayMode === 'QUEUE') && (
      <section className="bg-white border border-[#E4E7EC] rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E4E7EC] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ArrowLeftRight className="w-4 h-4 text-[#142B4A]" />
            <h2 className="text-sm font-semibold text-[#142B4A]">
              Schedule Adjustments &amp; Approval Queue
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['ALL', 'All'],
                ['PENDING_APPROVAL', `Pending (${pendingCount})`],
                ['APPROVED', `Approved (${approvedCount})`],
                ['REJECTED', 'Rejected'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setStatusFilter(key)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium border transition-colors ${
                  statusFilter === key
                    ? 'bg-[#142B4A] text-white border-[#142B4A]'
                    : 'bg-white text-[#475467] border-[#D0D5DD] hover:bg-[#F9FAFB]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {filteredAdjustments.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#667085]">
            No schedule adjustments match the selected filter.
          </div>
        ) : (
          <div className="divide-y divide-[#E4E7EC]">
            {filteredAdjustments.map((adj) => {
              const typeMeta = TYPE_META[adj.adjustmentType] ?? TYPE_META.SUBSTITUTION;
              const statusMeta = STATUS_META[adj.status] ?? STATUS_META.PENDING_APPROVAL;
              const StatusIcon = statusMeta.icon;

              return (
                <div key={adj.id} className="p-4 lg:p-5 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded border text-[11px] font-semibold ${typeMeta.badge}`}
                        >
                          {typeMeta.label}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-semibold ${statusMeta.badge}`}
                        >
                          <StatusIcon className="w-3 h-3" />
                          <span>{statusMeta.label}</span>
                        </span>
                        <span className="text-xs font-mono tabular-nums font-semibold text-[#142B4A]">
                          {adj.effectiveDate}
                        </span>
                        <span className="text-xs font-medium text-[#355C7D]">
                          {adj.sectionName} · {adj.departmentCode}
                        </span>
                      </div>

                      <div className="text-sm font-semibold text-[#142B4A]">
                        {adj.subjectCode} — {adj.subjectName}
                      </div>

                      <div className="text-xs text-[#475467]">
                        {adj.adjustmentType === 'SUBSTITUTION' && (
                          <>
                            Original: <strong>{adj.originalFacultyName}</strong> → Substitute:{' '}
                            <strong className="text-[#168C88]">
                              {adj.replacementFacultyName ?? 'Unassigned'}
                            </strong>{' '}
                            ({adj.originalDay} Slot {adj.originalSlot})
                          </>
                        )}
                        {adj.adjustmentType === 'RESCHEDULE' && (
                          <>
                            Moved from{' '}
                            <strong>
                              {adj.originalDay} Slot {adj.originalSlot}
                            </strong>{' '}
                            to{' '}
                            <strong className="text-[#168C88]">
                              {adj.targetDay} Slot {adj.targetSlot}
                            </strong>{' '}
                            {adj.targetRoomLabel ? `in ${adj.targetRoomLabel}` : ''}
                          </>
                        )}
                        {adj.adjustmentType === 'ROOM_SWAP' && (
                          <>
                            {adj.originalDay} Slot {adj.originalSlot} reassigned to room{' '}
                            <strong className="text-[#168C88]">{adj.targetRoomLabel}</strong>
                          </>
                        )}
                        {adj.adjustmentType === 'CANCELLATION' && (
                          <>
                            Cancelled {adj.originalDay} Slot {adj.originalSlot} ({adj.originalFacultyName})
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0 no-print">
                      {adj.status === 'APPROVED' && (
                        <button
                          type="button"
                          onClick={() =>
                            setActiveDutySlip({
                              refCode: `ADJ-${adj.id}`,
                              institutionName: session?.institution?.name ?? 'SmartTime AI University',
                              adjustmentType: adj.adjustmentType.replace(/_/g, ' '),
                              effectiveDate: adj.effectiveDate,
                              sectionName: `${adj.sectionName} (${adj.departmentCode})`,
                              subjectLabel: `${adj.subjectCode} — ${adj.subjectName}`,
                              slotLabel: `${adj.targetDay ?? adj.originalDay} · Slot ${adj.targetSlot ?? adj.originalSlot}`,
                              roomLabel: adj.targetRoomLabel || 'Standard Scheduled Room',
                              originalFacultyName: adj.originalFacultyName,
                              replacementFacultyName: adj.replacementFacultyName || 'N/A',
                              reason: adj.reason,
                              approvedByName: adj.reviewedByName || 'Academic Office',
                              status: adj.status,
                            })
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold border border-[#142B4A] text-[#142B4A] bg-white hover:bg-[#F5F7FA]"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          <span>Duty Slip</span>
                        </button>
                      )}

                      {canApprove && adj.status === 'PENDING_APPROVAL' && (
                        <>
                          <button
                            type="button"
                            disabled={decisionBusyId === adj.id}
                            onClick={() => void handleDecision(adj.id, 'APPROVE')}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold bg-[#168C88] text-white hover:bg-[#127370] disabled:opacity-45"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Approve &amp; Notify</span>
                          </button>
                          <button
                            type="button"
                            disabled={decisionBusyId === adj.id}
                            onClick={() => {
                              setRejectingId(rejectingId === adj.id ? null : adj.id);
                              setRejectRemarks('');
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold border border-[#FECDCA] text-[#B42318] bg-[#FEF3F2] hover:bg-[#FEE4E2]"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            <span>Reject</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="text-xs text-[#667085] flex flex-wrap items-center gap-x-4 gap-y-1">
                    <span>Reason: {adj.reason}</span>
                    <span>Requested by: {adj.requestedByName}</span>
                    {adj.reviewedByName && (
                      <span>
                        Reviewed by: <strong>{adj.reviewedByName}</strong>
                        {adj.reviewRemarks ? ` — "${adj.reviewRemarks}"` : ''}
                      </span>
                    )}
                  </div>

                  {rejectingId === adj.id && (
                    <div className="p-3 rounded-md bg-[#FEF3F2] border border-[#FECDCA] flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={rejectRemarks}
                        onChange={(e) => setRejectRemarks(e.target.value)}
                        placeholder="Enter mandatory rejection remarks for audit log..."
                        className="flex-1 min-w-[220px] px-3 py-1.5 text-xs bg-white border border-[#D0D5DD] rounded-md"
                      />
                      <button
                        type="button"
                        disabled={decisionBusyId === adj.id}
                        onClick={() => void handleDecision(adj.id, 'REJECT', rejectRemarks)}
                        className="px-3 py-1.5 rounded-md text-xs font-semibold bg-[#B42318] text-white hover:bg-[#912018]"
                      >
                        Confirm Rejection
                      </button>
                      <button
                        type="button"
                        onClick={() => setRejectingId(null)}
                        className="px-3 py-1.5 rounded-md text-xs font-medium bg-white border border-[#D0D5DD] text-[#344054]"
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
      )}

      <DutySlipModal slip={activeDutySlip} onClose={() => setActiveDutySlip(null)} />
    </div>
  );
}
