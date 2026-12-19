import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarRange,
  CheckCircle2,
  Clock,
  Search,
  UserCheck,
  Users,
  XCircle,
} from 'lucide-react';
import {
  buildSubstitutionTimeline,
  type TimelineAdjustmentInput,
  type TimelineBarItem,
  type TimelineGroupMode,
  type TimelineSlotInput,
  type TimelineStatusFilter,
} from '../domain/substitutionTimeline.ts';
import type { AdjustmentType } from '../domain/substitutionEngine.ts';

interface SubstitutionTimelineGanttProps {
  adjustments: TimelineAdjustmentInput[];
  timeSlots: TimelineSlotInput[];
  canApprove: boolean;
  decisionBusyId: number | null;
  onDecision: (adjId: number, action: 'APPROVE' | 'REJECT', remarks?: string) => Promise<void>;
}

const COL_START_CLASSES: Record<number, string> = {
  1: 'col-start-1',
  2: 'col-start-2',
  3: 'col-start-3',
  4: 'col-start-4',
  5: 'col-start-5',
  6: 'col-start-6',
  7: 'col-start-7',
  8: 'col-start-8',
  9: 'col-start-9',
};

const COL_SPAN_CLASSES: Record<number, string> = {
  4: 'col-span-4',
  5: 'col-span-5',
  6: 'col-span-6',
  7: 'col-span-7',
};

function getBarPlacementClasses(slotNumber: number, durationSlots: number): string {
  const start = Math.max(1, Math.min(9, slotNumber || 1));
  const desiredSpan = Math.max(4, Math.min(7, 3 + Math.max(1, durationSlots)));
  const maxAllowedSpan = 13 - start;
  const span = Math.max(4, Math.min(desiredSpan, maxAllowedSpan));
  const clampedStart = Math.min(start, 13 - span);
  return `${COL_START_CLASSES[clampedStart] ?? 'col-start-1'} ${COL_SPAN_CLASSES[span] ?? 'col-span-4'}`;
}

function getBarStyleClasses(bar: TimelineBarItem, isSelected: boolean): string {
  const ring = isSelected ? 'ring-2 ring-[#142B4A] ring-offset-1 shadow-sm' : '';
  if (bar.hasSlotOverlap) {
    return `bg-[#FEF3F2] text-[#B42318] border-[#F04438] hover:bg-[#FEE4E2] ${ring}`;
  }
  if (bar.adjustmentType === 'CANCELLATION') {
    return `bg-[#FEF3F2] text-[#B42318] border-[#FECDCA] hover:bg-[#FEE4E2] ${ring}`;
  }
  if (bar.status === 'PENDING_APPROVAL') {
    return `bg-[#FFFAEB] text-[#B54708] border-[#F59E0B] border-dashed hover:bg-[#FEF0C7] ${ring}`;
  }
  if (bar.status === 'REJECTED' || bar.status === 'CANCELLED') {
    return `bg-[#F2F4F7] text-[#475467] border-[#D0D5DD] hover:bg-[#E4E7EC] ${ring}`;
  }
  if (bar.adjustmentType === 'RESCHEDULE' || bar.adjustmentType === 'ROOM_SWAP') {
    return `bg-[#355C7D] text-white border-[#274661] hover:bg-[#2B4B66] ${ring}`;
  }
  return `bg-[#168C88] text-white border-[#116E6B] hover:bg-[#127370] ${ring}`;
}

export function SubstitutionTimelineGantt({
  adjustments,
  timeSlots,
  canApprove,
  decisionBusyId,
  onDecision,
}: SubstitutionTimelineGanttProps) {
  const [groupBy, setGroupBy] = useState<TimelineGroupMode>('COVERING_FACULTY');
  const [statusFilter, setStatusFilter] = useState<TimelineStatusFilter>('ACTIVE');
  const [typeFilter, setTypeFilter] = useState<'ALL' | AdjustmentType>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedBarId, setSelectedBarId] = useState<number | null>(null);
  const [rejectRemarks, setRejectRemarks] = useState('');
  const [rejectOpen, setRejectOpen] = useState(false);

  const timeline = useMemo(
    () =>
      buildSubstitutionTimeline({
        adjustments,
        timeSlots,
        groupBy,
        statusFilter,
        typeFilter,
        searchQuery,
      }),
    [adjustments, timeSlots, groupBy, statusFilter, typeFilter, searchQuery],
  );

  const allBars = useMemo(
    () => timeline.rows.flatMap((row) => row.bars),
    [timeline.rows],
  );

  useEffect(() => {
    if (allBars.length === 0) {
      setSelectedBarId(null);
      return;
    }
    if (!allBars.some((b) => b.id === selectedBarId)) {
      setSelectedBarId(allBars[0].id);
      setRejectOpen(false);
      setRejectRemarks('');
    }
  }, [allBars, selectedBarId]);

  const selectedBar = useMemo(
    () => allBars.find((b) => b.id === selectedBarId) ?? null,
    [allBars, selectedBarId],
  );

  return (
    <section
      aria-label="Chronological faculty substitution Gantt timeline"
      className="bg-white border border-[#E4E7EC] rounded-lg overflow-hidden"
    >
      {/* Header & Controls */}
      <div className="px-5 py-4 border-b border-[#E4E7EC] bg-[#F9FAFB] space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <CalendarRange className="w-4 h-4 text-[#168C88]" />
              <h2 className="text-sm font-semibold text-[#142B4A]">
                Chronological Faculty Replacement &amp; Coverage Timeline (Gantt)
              </h2>
            </div>
            <p className="text-xs text-[#667085] mt-0.5">
              Interactive timeline mapping covering professors and absent faculty across effective dates and teaching slots. Click any bar to inspect or approve.
            </p>
          </div>

          {/* Perspective Switcher */}
          <div
            role="group"
            aria-label="Timeline grouping perspective"
            className="flex items-center gap-1 p-1 bg-white border border-[#D0D5DD] rounded-md"
          >
            <button
              type="button"
              onClick={() => setGroupBy('COVERING_FACULTY')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-medium transition-colors ${
                groupBy === 'COVERING_FACULTY'
                  ? 'bg-[#142B4A] text-white'
                  : 'text-[#475467] hover:text-[#142B4A]'
              }`}
            >
              <UserCheck className="w-3.5 h-3.5" />
              <span>By Covering Professor</span>
            </button>
            <button
              type="button"
              onClick={() => setGroupBy('REPLACED_FACULTY')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-medium transition-colors ${
                groupBy === 'REPLACED_FACULTY'
                  ? 'bg-[#142B4A] text-white'
                  : 'text-[#475467] hover:text-[#142B4A]'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>By Replaced Faculty</span>
            </button>
          </div>
        </div>

        {/* Filter Bar & Legend */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                ['ACTIVE', 'Active (Approved & Pending)'],
                ['APPROVED', 'Approved Only'],
                ['PENDING_APPROVAL', 'Pending Only'],
                ['ALL', 'All History'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setStatusFilter(key)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors ${
                  statusFilter === key
                    ? 'bg-[#168C88] text-white border-[#168C88]'
                    : 'bg-white text-[#475467] border-[#D0D5DD] hover:bg-[#F5F7FA]'
                }`}
              >
                {label}
              </button>
            ))}

            <select
              aria-label="Filter timeline adjustment type"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as 'ALL' | AdjustmentType)}
              className="px-2.5 py-1 text-xs bg-white border border-[#D0D5DD] rounded-md text-[#344054]"
            >
              <option value="ALL">All Types</option>
              <option value="SUBSTITUTION">Substitutions</option>
              <option value="RESCHEDULE">Reschedules</option>
              <option value="ROOM_SWAP">Room Swaps</option>
              <option value="CANCELLATION">Cancellations</option>
            </select>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#667085] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                aria-label="Filter timeline by professor, subject, or section"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter professor, subject..."
                className="pl-8 pr-2.5 py-1 text-xs bg-white border border-[#D0D5DD] rounded-md w-48 focus:outline-none focus:border-[#355C7D]"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#475467]">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-sm bg-[#168C88] border border-[#116E6B]" />
              <span>Approved Coverage</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-sm bg-[#FFFAEB] border border-dashed border-[#F59E0B]" />
              <span>Pending Approval</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-sm bg-[#355C7D] border border-[#274661]" />
              <span>Reschedule / Room</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-sm bg-[#FEF3F2] border border-[#F04438]" />
              <span>Overlap / Cancelled</span>
            </span>
          </div>
        </div>
      </div>

      {/* Gantt Grid Body */}
      {timeline.rows.length === 0 || timeline.dates.length === 0 ? (
        <div className="p-8 text-center text-xs text-[#667085]">
          No schedule adjustments match the current timeline filters. Create a substitution above or switch filters to inspect historical items.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <div className="w-full min-w-full">
            {/* Timeline Date Header */}
            <div className="flex border-b border-[#E4E7EC] bg-[#142B4A] text-white">
              <div className="w-48 shrink-0 px-3.5 py-3 border-r border-white/15 flex flex-col justify-center">
                <div className="text-xs font-semibold">
                  {groupBy === 'COVERING_FACULTY' ? 'Covering Professor' : 'Replaced Faculty'}
                </div>
                <div className="text-[11px] text-white/70 font-mono tabular-nums">
                  {timeline.rows.length} faculty · {timeline.totalBars} transitions
                </div>
              </div>

              <div className="flex flex-1 min-w-0">
                {timeline.dates.map((dateCol) => (
                  <div
                    key={dateCol.date}
                    className="flex-1 basis-0 min-w-[250px] px-3 py-2 border-r border-white/15 last:border-r-0"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold whitespace-nowrap">
                        {dateCol.weekdayShort} · {dateCol.shortLabel}
                      </span>
                      <span className="text-[11px] font-mono tabular-nums text-white/75 whitespace-nowrap">
                        {dateCol.date} ({dateCol.itemCount})
                      </span>
                    </div>
                    <div className="mt-1.5 flex items-center justify-between text-[10px] font-mono tabular-nums text-white/65 border-t border-white/10 pt-1">
                      <span>08:30 (S1)</span>
                      <span>12:30 (S5)</span>
                      <span>16:30+ (S9)</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Faculty Rows */}
            <div className="divide-y divide-[#E4E7EC]">
              {timeline.rows.map((row) => (
                <div key={row.rowKey} className="flex items-stretch hover:bg-[#F9FAFB]/70">
                  {/* Row Label */}
                  <div className="w-48 shrink-0 px-3.5 py-3 border-r border-[#E4E7EC] bg-[#FAFAFB] flex flex-col justify-center gap-1">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-xs font-semibold text-[#142B4A] truncate">
                        {row.facultyName}
                      </span>
                      {row.hasConflict && (
                        <span
                          title="Overlapping slot coverage on the same effective date"
                          className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[#FEF3F2] text-[#B42318] border border-[#FECDCA] text-[10px] font-semibold shrink-0"
                        >
                          <AlertTriangle className="w-3 h-3" />
                          Overlap
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#667085] font-mono tabular-nums">
                      <span>
                        {row.totalSessions} {row.totalSessions === 1 ? 'session' : 'sessions'}
                      </span>
                      <span>·</span>
                      <span>{row.totalSlots}h</span>
                      {row.pendingCount > 0 && (
                        <span className="text-[#B54708] font-semibold">
                          {row.pendingCount} pending
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Date Track Columns */}
                  <div className="flex flex-1 min-w-0">
                    {timeline.dates.map((dateCol) => {
                      const cellBars = row.bars.filter((b) => b.effectiveDate === dateCol.date);
                      return (
                        <div
                          key={`${row.rowKey}-${dateCol.date}`}
                          className="flex-1 basis-0 min-w-[250px] px-2.5 py-2.5 border-r border-[#E4E7EC] last:border-r-0 flex flex-col justify-center gap-1.5 bg-[linear-gradient(to_right,transparent_49%,#F2F4F7_50%,transparent_51%)]"
                        >
                          {cellBars.length === 0 ? (
                            <div className="h-9 flex items-center justify-center text-[11px] text-[#98A2B3]">
                              —
                            </div>
                          ) : (
                            cellBars.map((bar) => {
                              const isSelected = bar.id === selectedBarId;
                              const placement = getBarPlacementClasses(bar.slotNumber, bar.durationSlots);
                              const colorClasses = getBarStyleClasses(bar, isSelected);
                              const counterpart =
                                groupBy === 'COVERING_FACULTY'
                                  ? `for ${bar.originalFacultyName}`
                                  : bar.replacementFacultyName
                                    ? `→ ${bar.replacementFacultyName}`
                                    : bar.adjustmentType;

                              return (
                                <div key={bar.id} className="grid grid-cols-12 items-center">
                                  <button
                                    type="button"
                                    aria-label={`Timeline item ${bar.subjectCode} ${bar.sectionName} on ${bar.effectiveDate} ${bar.timeRangeLabel} ${counterpart}`}
                                    aria-pressed={isSelected}
                                    onClick={() => {
                                      setSelectedBarId(bar.id);
                                      setRejectOpen(false);
                                      setRejectRemarks('');
                                    }}
                                    className={`${placement} ${colorClasses} border rounded-md px-2 py-1.5 text-left transition-all cursor-pointer overflow-hidden`}
                                  >
                                    <div className="flex items-center justify-between gap-1">
                                      <span className="text-[11px] font-bold truncate">
                                        {bar.subjectCode} · {bar.sectionName}
                                      </span>
                                      <span className="text-[10px] font-mono tabular-nums opacity-90 shrink-0">
                                        S{bar.slotNumber}
                                      </span>
                                    </div>
                                    <div className="text-[10px] opacity-90 truncate mt-0.5">
                                      {bar.timeRangeLabel} · {counterpart}
                                    </div>
                                  </button>
                                </div>
                              );
                            })
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Interactive Selected Bar Inspector */}
      {selectedBar && (
        <div
          aria-label="Selected timeline adjustment details"
          className="px-5 py-4 border-t border-[#E4E7EC] bg-[#F5F7FA] space-y-3"
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-mono tabular-nums font-bold text-[#142B4A]">
                  {selectedBar.effectiveDate} · {selectedBar.targetDay} Slot {selectedBar.slotNumber} ({selectedBar.timeRangeLabel})
                </span>
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-semibold ${
                    selectedBar.status === 'APPROVED'
                      ? 'bg-[#ECFDF3] text-[#027A48] border-[#ABEFC6]'
                      : selectedBar.status === 'PENDING_APPROVAL'
                        ? 'bg-[#FFFAEB] text-[#B54708] border-[#FEDF89]'
                        : 'bg-[#FEF3F2] text-[#B42318] border-[#FECDCA]'
                  }`}
                >
                  {selectedBar.status === 'APPROVED' ? (
                    <CheckCircle2 className="w-3 h-3" />
                  ) : selectedBar.status === 'PENDING_APPROVAL' ? (
                    <Clock className="w-3 h-3" />
                  ) : (
                    <XCircle className="w-3 h-3" />
                  )}
                  <span>{selectedBar.status.replace(/_/g, ' ')}</span>
                </span>
                {selectedBar.hasSlotOverlap && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-semibold bg-[#FEF3F2] text-[#B42318] border-[#FECDCA]">
                    <AlertTriangle className="w-3 h-3" />
                    <span>Overlapping Coverage Slot</span>
                  </span>
                )}
              </div>

              <div className="text-sm font-bold text-[#142B4A]">
                {selectedBar.subjectCode} — {selectedBar.subjectName} ({selectedBar.sectionName} · {selectedBar.departmentCode})
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs text-[#344054]">
                <span>
                  Regular Faculty: <strong>{selectedBar.originalFacultyName}</strong>
                </span>
                <ArrowRight className="w-3.5 h-3.5 text-[#667085]" />
                <span>
                  Covering / Updated:{' '}
                  <strong className="text-[#168C88]">
                    {selectedBar.replacementFacultyName ??
                      (selectedBar.adjustmentType === 'CANCELLATION'
                        ? 'Session Cancelled'
                        : selectedBar.originalFacultyName)}
                  </strong>
                </span>
                {selectedBar.targetRoomLabel && (
                  <span className="text-[#667085]">
                    · Room: <strong className="text-[#142B4A]">{selectedBar.targetRoomLabel}</strong>
                  </span>
                )}
              </div>

              <div className="text-xs text-[#667085]">
                Reason: {selectedBar.reason} · Requested by {selectedBar.requestedByName}
                {selectedBar.reviewedByName ? ` · Reviewed by ${selectedBar.reviewedByName}` : ''}
              </div>
            </div>

            {canApprove && selectedBar.status === 'PENDING_APPROVAL' && (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={decisionBusyId === selectedBar.id}
                  onClick={() => void onDecision(selectedBar.id, 'APPROVE')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold bg-[#168C88] text-white hover:bg-[#127370] disabled:opacity-45"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Approve Selected</span>
                </button>
                <button
                  type="button"
                  disabled={decisionBusyId === selectedBar.id}
                  onClick={() => {
                    setRejectOpen((o) => !o);
                    setRejectRemarks('');
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold border border-[#FECDCA] text-[#B42318] bg-[#FEF3F2] hover:bg-[#FEE4E2]"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  <span>Reject Selected</span>
                </button>
              </div>
            )}
          </div>

          {rejectOpen && selectedBar.status === 'PENDING_APPROVAL' && (
            <div className="p-3 rounded-md bg-[#FEF3F2] border border-[#FECDCA] flex flex-wrap items-center gap-2">
              <input
                type="text"
                aria-label="Rejection remarks for selected timeline item"
                value={rejectRemarks}
                onChange={(e) => setRejectRemarks(e.target.value)}
                placeholder="Enter mandatory rejection remarks for audit log..."
                className="flex-1 min-w-[220px] px-3 py-1.5 text-xs bg-white border border-[#D0D5DD] rounded-md"
              />
              <button
                type="button"
                disabled={decisionBusyId === selectedBar.id}
                onClick={async () => {
                  await onDecision(selectedBar.id, 'REJECT', rejectRemarks);
                  setRejectOpen(false);
                }}
                className="px-3 py-1.5 rounded-md text-xs font-semibold bg-[#B42318] text-white hover:bg-[#912018]"
              >
                Confirm Rejection
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
