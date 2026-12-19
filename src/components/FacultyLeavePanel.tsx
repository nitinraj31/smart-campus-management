import { useCallback, useEffect, useState } from 'react';
import {
  CalendarX2,
  CheckCircle2,
  Printer,
  Scale,
  Send,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { apiFetch } from '../services/api.ts';
import type { BalancedCoverageSuggestion, LeaveType } from '../domain/facultyLeave.ts';
import type { DutySlipPdfInput } from '../services/exportService.ts';

export interface LeaveRequestRow {
  id: number;
  facultyId: number;
  facultyName: string;
  employeeCode: string;
  departmentCode: string;
  leaveType: LeaveType;
  startDate: string;
  endDate: string;
  reason: string;
  affectedSessionsCount: number;
  proposedCoverage: Array<{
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
  }> | null;
  status: 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
  requestedByName: string;
  reviewedByName: string | null;
  reviewRemarks: string;
  createdAt: string;
}

export interface FacultyDutyBalanceRow {
  facultyId: number;
  fullName: string;
  employeeCode: string;
  departmentCode: string;
  designation: string;
  coverDutiesCount: number;
  maxWeeklyHours: number;
}

interface LeaveRequestsApiPayload {
  leaveRequests: LeaveRequestRow[];
  dutyBalance: FacultyDutyBalanceRow[];
}

interface FacultyLeavePanelProps {
  mode: 'SELF_SERVICE' | 'GOVERNANCE';
  defaultFacultyId?: number;
  facultyOptions?: Array<{ id: number; fullName: string }>;
  onDutyBalanceLoaded?: (rows: FacultyDutyBalanceRow[]) => void;
  onLeaveDecision?: () => void;
  onOpenDutySlip?: (slip: DutySlipPdfInput) => void;
}

function getNextMondayIso(): string {
  const d = new Date();
  const day = d.getUTCDay();
  const diff = day === 5 ? 3 : day === 6 ? 2 : 1;
  return new Date(d.getTime() + diff * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export function FacultyLeavePanel({
  mode,
  defaultFacultyId,
  facultyOptions = [],
  onDutyBalanceLoaded,
  onLeaveDecision,
  onOpenDutySlip,
}: FacultyLeavePanelProps) {
  const { session } = useAuth();
  const user = session!.user;
  const canApprove = ['DEPT_COORDINATOR', 'INSTITUTE_COORDINATOR', 'HOD', 'PRINCIPAL'].includes(
    user.roleCode,
  );

  const [payload, setPayload] = useState<LeaveRequestsApiPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [facultyId, setFacultyId] = useState<number>(defaultFacultyId ?? user.facultyId ?? 0);
  const [leaveType, setLeaveType] = useState<LeaveType>('ACADEMIC_DUTY');
  const [startDate, setStartDate] = useState<string>(getNextMondayIso);
  const [endDate, setEndDate] = useState<string>(getNextMondayIso);
  const [reason, setReason] = useState<string>('Attending NBA accreditation review / university evaluation duty.');

  const [previewSuggestions, setPreviewSuggestions] = useState<BalancedCoverageSuggestion[] | null>(
    null,
  );
  const [previewBusy, setPreviewBusy] = useState(false);
  const [submitBusy, setSubmitBusy] = useState(false);
  const [decisionBusyId, setDecisionBusyId] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadLeaves = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<LeaveRequestsApiPayload>('/api/leave-requests');
      setPayload(res);
      onDutyBalanceLoaded?.(res.dutyBalance);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to load leave requests.',
      });
    } finally {
      setLoading(false);
    }
  }, [onDutyBalanceLoaded]);

  useEffect(() => {
    void loadLeaves();
  }, [loadLeaves]);

  useEffect(() => {
    if (defaultFacultyId) setFacultyId(defaultFacultyId);
  }, [defaultFacultyId]);

  const handlePreviewCoverage = async () => {
    setPreviewBusy(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{ suggestions: BalancedCoverageSuggestion[] }>(
        '/api/leave-requests/preview',
        {
          method: 'POST',
          body: JSON.stringify({
            facultyId: facultyId || undefined,
            startDate,
            endDate,
          }),
        },
      );
      setPreviewSuggestions(res.suggestions);
      if (res.suggestions.length === 0) {
        setFeedback({
          type: 'ok',
          text: 'No scheduled classes fall inside the selected date range.',
        });
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Coverage preview failed.',
      });
    } finally {
      setPreviewBusy(false);
    }
  };

  const handleSubmitLeave = async () => {
    if (!startDate || !endDate || !reason.trim()) {
      setFeedback({ type: 'err', text: 'Please fill start date, end date, and reason.' });
      return;
    }
    setSubmitBusy(true);
    setFeedback(null);
    try {
      await apiFetch('/api/leave-requests', {
        method: 'POST',
        body: JSON.stringify({
          facultyId: facultyId || undefined,
          leaveType,
          startDate,
          endDate,
          reason: reason.trim(),
          proposedCoverage: previewSuggestions?.map((s) => ({
            effectiveDate: s.effectiveDate,
            dayOfWeek: s.dayOfWeek,
            slotNumber: s.slotNumber,
            timetableVersionId: s.timetableVersionId,
            timetableEntryId: s.timetableEntryId,
            sectionId: s.sectionId,
            sectionName: s.sectionName,
            subjectCode: s.subjectCode,
            subjectName: s.subjectName,
            replacementFacultyId: s.suggestedFacultyId,
            replacementFacultyName: s.suggestedFacultyName,
            action: s.action,
          })),
        }),
      });
      setPreviewSuggestions(null);
      setFeedback({
        type: 'ok',
        text: 'Leave request submitted with balanced substitute coverage plan for coordinator approval.',
      });
      await loadLeaves();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Leave request submission failed.',
      });
    } finally {
      setSubmitBusy(false);
    }
  };

  const handleDecision = async (leaveId: number, action: 'APPROVE' | 'REJECT') => {
    setDecisionBusyId(leaveId);
    setFeedback(null);
    try {
      const res = await apiFetch<{ createdAdjustmentsCount: number }>(
        `/api/leave-requests/${leaveId}/decision`,
        {
          method: 'POST',
          body: JSON.stringify({
            action,
            remarks:
              action === 'APPROVE'
                ? 'Approved with balanced clash-free substitute duties auto-assigned.'
                : 'Leave request declined by academic office.',
          }),
        },
      );
      setFeedback({
        type: 'ok',
        text:
          action === 'APPROVE'
            ? `Leave approved. Created ${res.createdAdjustmentsCount} live substitution/cancellation update(s) and notified students & faculty.`
            : 'Leave request marked rejected.',
      });
      await loadLeaves();
      onLeaveDecision?.();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to process leave decision.',
      });
    } finally {
      setDecisionBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      {feedback && (
        <div
          className={`p-3 rounded-md border text-xs flex items-center gap-2 ${
            feedback.type === 'ok'
              ? 'bg-[#ECFDF3] border-[#ABEFC6] text-[#027A48]'
              : 'bg-[#FEF3F2] border-[#FECDCA] text-[#B42318]'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Self-service Leave Request Form */}
      <div className="bg-white border border-[#E4E7EC] rounded-lg p-5 space-y-4 no-print">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CalendarX2 className="w-4 h-4 text-[#142B4A]" />
            <div>
              <h2 className="text-sm font-semibold text-[#142B4A]">
                {mode === 'SELF_SERVICE'
                  ? 'Request Faculty Leave & Auto-Plan Class Coverage'
                  : 'Log Faculty Leave Request & Balanced Coverage'}
              </h2>
              <p className="text-[11px] text-[#667085]">
                Detects every affected lecture/lab in your date range and ranks clash-free substitutes by fair duty balance.
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          {mode === 'GOVERNANCE' && facultyOptions.length > 0 && (
            <div>
              <label className="block font-medium text-[#202A36] mb-1">Faculty Member</label>
              <select
                aria-label="Leave faculty member"
                value={facultyId || facultyOptions[0]?.id || 0}
                onChange={(e) => {
                  setFacultyId(Number(e.target.value));
                  setPreviewSuggestions(null);
                }}
                className="w-full px-3 py-2 border border-[#D0D5DD] rounded-md bg-white"
              >
                {facultyOptions.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.fullName}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block font-medium text-[#202A36] mb-1">Leave Type</label>
            <select
              aria-label="Leave type"
              value={leaveType}
              onChange={(e) => setLeaveType(e.target.value as LeaveType)}
              className="w-full px-3 py-2 border border-[#D0D5DD] rounded-md bg-white"
            >
              <option value="CASUAL">Casual Leave</option>
              <option value="MEDICAL">Medical Leave</option>
              <option value="ACADEMIC_DUTY">Academic / Exam Duty</option>
              <option value="CONFERENCE">Conference / Workshop</option>
              <option value="PERSONAL">Personal Leave</option>
            </select>
          </div>

          <div>
            <label className="block font-medium text-[#202A36] mb-1">Start Date</label>
            <input
              type="date"
              aria-label="Leave start date"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                if (e.target.value > endDate) setEndDate(e.target.value);
                setPreviewSuggestions(null);
              }}
              className="w-full px-3 py-2 border border-[#D0D5DD] rounded-md bg-white font-mono tabular-nums"
            />
          </div>

          <div>
            <label className="block font-medium text-[#202A36] mb-1">End Date</label>
            <input
              type="date"
              aria-label="Leave end date"
              value={endDate}
              min={startDate}
              onChange={(e) => {
                setEndDate(e.target.value);
                setPreviewSuggestions(null);
              }}
              className="w-full px-3 py-2 border border-[#D0D5DD] rounded-md bg-white font-mono tabular-nums"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-3 text-xs">
          <div className="flex-1 min-w-[240px]">
            <label className="block font-medium text-[#202A36] mb-1">Reason / Institutional Reference</label>
            <input
              type="text"
              aria-label="Leave reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Briefly state the reason for leave..."
              className="w-full px-3 py-2 border border-[#D0D5DD] rounded-md bg-white"
            />
          </div>

          <button
            type="button"
            disabled={previewBusy}
            onClick={() => void handlePreviewCoverage()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-[#142B4A] text-[#142B4A] font-semibold rounded-md hover:bg-[#F5F7FA] disabled:opacity-50"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#168C88]" />
            <span>{previewBusy ? 'Checking Clashes...' : 'Preview Affected Sessions'}</span>
          </button>

          <button
            type="button"
            disabled={submitBusy}
            onClick={() => void handleSubmitLeave()}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#168C88] text-white font-semibold rounded-md hover:bg-[#137975] disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{submitBusy ? 'Submitting...' : 'Submit Leave Request'}</span>
          </button>
        </div>

        {previewSuggestions && previewSuggestions.length > 0 && (
          <div className="border border-[#99F6E4] bg-[#F0FDFB] rounded-lg overflow-hidden">
            <div className="px-4 py-2.5 border-b border-[#99F6E4] text-xs font-semibold text-[#142B4A]">
              Auto-Detected Affected Sessions ({previewSuggestions.length}) · Balanced Clash-Free Cover Plan
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-white/70 border-b border-[#CCFBF1] text-[11px] font-semibold text-[#475467]">
                    <th className="px-3 py-2">Date &amp; Slot</th>
                    <th className="px-3 py-2">Section / Subject</th>
                    <th className="px-3 py-2">Room</th>
                    <th className="px-3 py-2">Recommended Cover</th>
                    <th className="px-3 py-2">Fairness &amp; Qualification</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#CCFBF1] bg-white">
                  {previewSuggestions.map((s, idx) => (
                    <tr key={`${s.effectiveDate}-${s.slotNumber}-${idx}`}>
                      <td className="px-3 py-2 font-mono tabular-nums text-[#142B4A]">
                        {s.effectiveDate} · {s.dayOfWeek} S{s.slotNumber}
                      </td>
                      <td className="px-3 py-2">
                        <strong className="text-[#142B4A]">{s.sectionName}</strong> · {s.subjectCode}
                      </td>
                      <td className="px-3 py-2 font-mono text-[#355C7D]">{s.roomLabel}</td>
                      <td className="px-3 py-2 font-semibold text-[#168C88]">
                        {s.suggestedFacultyName ?? 'No free cover (Cancel)'}
                      </td>
                      <td className="px-3 py-2 text-[#475467]">{s.suggestedReason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Leave Requests Ledger + Faculty Duty Balance */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className={mode === 'GOVERNANCE' ? 'xl:col-span-8' : 'xl:col-span-12'}>
          <div className="bg-white border border-[#E4E7EC] rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E4E7EC] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#142B4A]">
                {mode === 'SELF_SERVICE' ? 'My Leave Requests' : 'Department Faculty Leave Queue'}
              </h3>
              <span className="text-xs font-mono tabular-nums text-[#667085]">
                {payload?.leaveRequests.length ?? 0} records
              </span>
            </div>

            {loading ? (
              <div className="p-6 text-xs text-[#667085]">Loading leave requests...</div>
            ) : !payload || payload.leaveRequests.length === 0 ? (
              <div className="p-6 text-xs text-[#667085] text-center">
                No faculty leave requests submitted yet.
              </div>
            ) : (
              <div className="divide-y divide-[#E4E7EC]">
                {payload.leaveRequests.map((req) => (
                  <div key={req.id} className="p-4 space-y-2.5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-semibold text-[#142B4A]">
                            {req.facultyName}
                          </span>
                          <span className="px-2 py-0.5 rounded border text-[10px] font-semibold bg-[#F8FAFC] text-[#355C7D] border-[#CBD5E1]">
                            {req.leaveType.replace(/_/g, ' ')}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${
                              req.status === 'APPROVED'
                                ? 'bg-[#ECFDF3] text-[#027A48] border-[#ABEFC6]'
                                : req.status === 'REJECTED'
                                  ? 'bg-[#FEF3F2] text-[#B42318] border-[#FECDCA]'
                                  : 'bg-[#FFFAEB] text-[#B54708] border-[#FEDF89]'
                            }`}
                          >
                            {req.status.replace(/_/g, ' ')}
                          </span>
                        </div>
                        <div className="text-xs text-[#475467] mt-1 font-mono tabular-nums">
                          {req.startDate} to {req.endDate} · {req.affectedSessionsCount} affected session(s)
                        </div>
                        <div className="text-xs text-[#667085] mt-0.5">{req.reason}</div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 no-print">
                        {canApprove && req.status === 'PENDING_APPROVAL' && (
                          <>
                            <button
                              type="button"
                              disabled={decisionBusyId === req.id}
                              onClick={() => void handleDecision(req.id, 'APPROVE')}
                              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-[#168C88] text-white rounded-md hover:bg-[#137975] disabled:opacity-50"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Approve &amp; Auto-Assign</span>
                            </button>
                            <button
                              type="button"
                              disabled={decisionBusyId === req.id}
                              onClick={() => void handleDecision(req.id, 'REJECT')}
                              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium border border-[#FECDCA] text-[#B42318] bg-[#FEF3F2] rounded-md hover:bg-[#FEE4E2] disabled:opacity-50"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              <span>Reject</span>
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {req.proposedCoverage && req.proposedCoverage.length > 0 && (
                      <div className="bg-[#F9FAFB] border border-[#E4E7EC] rounded-md p-2.5 space-y-1.5">
                        <div className="text-[10px] font-semibold uppercase text-[#667085]">
                          Coverage Assignments ({req.proposedCoverage.length})
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                          {req.proposedCoverage.map((cov, idx) => (
                            <div
                              key={`${req.id}-${idx}`}
                              className="px-2.5 py-1.5 bg-white border border-[#E4E7EC] rounded flex items-center justify-between gap-2 text-[11px]"
                            >
                              <div>
                                <span className="font-mono text-[#142B4A] font-semibold">
                                  {cov.sectionName} {cov.subjectCode}
                                </span>{' '}
                                <span className="text-[#667085]">
                                  ({cov.dayOfWeek} S{cov.slotNumber}) →{' '}
                                </span>
                                <span className="font-semibold text-[#168C88]">
                                  {cov.replacementFacultyName || 'Cancel'}
                                </span>
                              </div>
                              {onOpenDutySlip && req.status === 'APPROVED' && (
                                <button
                                  type="button"
                                  aria-label={`Print duty slip for ${cov.sectionName} ${cov.subjectCode}`}
                                  onClick={() =>
                                    onOpenDutySlip({
                                      refCode: `LV-${req.id}-${idx + 1}`,
                                      institutionName: session?.institution?.name ?? 'SmartTime AI University',
                                      adjustmentType: cov.replacementFacultyName ? 'LEAVE SUBSTITUTION' : 'CANCELLATION',
                                      effectiveDate: cov.effectiveDate,
                                      sectionName: cov.sectionName,
                                      subjectLabel: `${cov.subjectCode} — ${cov.subjectName}`,
                                      slotLabel: `${cov.dayOfWeek} · Slot ${cov.slotNumber}`,
                                      roomLabel: 'Regular Scheduled Room',
                                      originalFacultyName: req.facultyName,
                                      replacementFacultyName: cov.replacementFacultyName || 'Cancelled',
                                      reason: `${req.leaveType}: ${req.reason}`,
                                      approvedByName: req.reviewedByName || 'Academic Office',
                                      status: req.status,
                                    })
                                  }
                                  className="text-[#142B4A] hover:text-[#168C88] p-1"
                                  title="Print Duty Slip"
                                >
                                  <Printer className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {mode === 'GOVERNANCE' && (
          <div className="xl:col-span-4">
            <div className="bg-white border border-[#E4E7EC] rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-[#E4E7EC] flex items-center gap-2">
                <Scale className="w-4 h-4 text-[#168C88]" />
                <h3 className="text-sm font-semibold text-[#142B4A]">Faculty Cover Duty Balance</h3>
              </div>
              <div className="divide-y divide-[#E4E7EC] max-h-[420px] overflow-y-auto">
                {(payload?.dutyBalance ?? []).map((f) => (
                  <div key={f.facultyId} className="px-4 py-2.5 flex items-center justify-between text-xs">
                    <div>
                      <div className="font-medium text-[#142B4A]">{f.fullName}</div>
                      <div className="text-[11px] text-[#667085]">
                        {f.departmentCode} · Max {f.maxWeeklyHours} hrs/wk
                      </div>
                    </div>
                    <span
                      className={`font-mono tabular-nums font-bold px-2 py-0.5 rounded ${
                        f.coverDutiesCount === 0
                          ? 'bg-[#ECFDF3] text-[#027A48]'
                          : f.coverDutiesCount <= 2
                            ? 'bg-[#EFF8FF] text-[#175CD3]'
                            : 'bg-[#FFFAEB] text-[#B54708]'
                      }`}
                    >
                      {f.coverDutiesCount} {f.coverDutiesCount === 1 ? 'duty' : 'duties'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
