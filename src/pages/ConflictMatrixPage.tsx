import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  Grid3X3,
  RefreshCw,
  Search,
  Users,
} from 'lucide-react';
import { apiFetch } from '../services/api.ts';
import {
  exportConflictReportCsv,
  exportConflictReportExcel,
  exportConflictReportPdf,
} from '../services/exportService.ts';
import { ExportToolbar } from '../components/ExportToolbar.tsx';
import type {
  ConflictViolationType,
  InstitutionalConflictMatrixResult,
  MatrixSlotCell,
  MatrixViolation,
  ResourceMatrixRow,
} from '../domain/conflictMatrix.ts';
import type { DayOfWeek } from '../domain/types.ts';
import { useAuth } from '../context/AuthContext.tsx';

interface ConflictMatrixApiResponse extends InstitutionalConflictMatrixResult {
  scannedAt: string;
  scope: string;
  departments: Array<{ id: number; code: string; name: string }>;
}

const DAY_NAMES: Record<DayOfWeek, string> = {
  MON: 'Monday',
  TUE: 'Tuesday',
  WED: 'Wednesday',
  THU: 'Thursday',
  FRI: 'Friday',
  SAT: 'Saturday',
};

type MatrixViewTab = 'HEATMAP' | 'FACULTY' | 'ROOMS';
type ViolationFilter = 'ALL' | 'FACULTY_DOUBLE_BOOKING' | 'ROOM_OVERLAP';

function violationTypeLabel(t: ConflictViolationType) {
  if (t === 'FACULTY_DOUBLE_BOOKING') return 'Faculty Double-Booking';
  if (t === 'CLASSROOM_OVERLAP') return 'Classroom Overlap';
  return 'Laboratory Overlap';
}

export function ConflictMatrixPage() {
  const { session } = useAuth();
  const [data, setData] = useState<ConflictMatrixApiResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [scope, setScope] = useState<'LATEST_ACTIVE' | 'PUBLISHED_ONLY'>('LATEST_ACTIVE');
  const [departmentId, setDepartmentId] = useState<number>(0);
  const [livePolling, setLivePolling] = useState(true);

  const [activeTab, setActiveTab] = useState<MatrixViewTab>('HEATMAP');
  const [selectedDay, setSelectedDay] = useState<DayOfWeek>('MON');
  const [selectedSlotKey, setSelectedSlotKey] = useState<string>('MON:1');
  const [violationFilter, setViolationFilter] = useState<ViolationFilter>('ALL');
  const [conflictsOnlyRows, setConflictsOnlyRows] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const fetchMatrix = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      else setRefreshing(true);
      try {
        const q = new URLSearchParams({ scope });
        if (departmentId > 0) q.set('departmentId', String(departmentId));
        const res = await apiFetch<ConflictMatrixApiResponse>(`/api/conflicts/matrix?${q.toString()}`);
        setData(res);
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to run institutional conflict scan.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [scope, departmentId],
  );

  useEffect(() => {
    void fetchMatrix(false);
  }, [fetchMatrix]);

  useEffect(() => {
    if (!livePolling) return;
    const timer = window.setInterval(() => {
      void fetchMatrix(true);
    }, 10000);
    return () => window.clearInterval(timer);
  }, [livePolling, fetchMatrix]);

  // Automatically focus the first day/slot containing a conflict when violations appear
  useEffect(() => {
    if (!data) return;
    if (data.violations.length > 0) {
      const first = data.violations[0];
      setSelectedDay(first.dayOfWeek);
      setSelectedSlotKey(`${first.dayOfWeek}:${first.slotNumber}`);
    } else if (data.teachingSlots[0] && data.workingDays[0]) {
      setSelectedSlotKey(`${data.workingDays[0]}:${data.teachingSlots[0].slotNumber}`);
    }
  }, [data?.violations.length]);

  const cellMap = useMemo(() => {
    const m = new Map<string, MatrixSlotCell>();
    if (!data) return m;
    for (const c of data.slotCells) {
      m.set(`${c.dayOfWeek}:${c.slotNumber}`, c);
    }
    return m;
  }, [data]);

  const selectedCell = cellMap.get(selectedSlotKey) ?? data?.slotCells[0] ?? null;

  const filteredViolations = useMemo(() => {
    if (!data) return [] as MatrixViolation[];
    const q = searchQuery.trim().toLowerCase();
    return data.violations.filter((v) => {
      if (violationFilter === 'FACULTY_DOUBLE_BOOKING' && v.type !== 'FACULTY_DOUBLE_BOOKING') {
        return false;
      }
      if (
        violationFilter === 'ROOM_OVERLAP' &&
        v.type !== 'CLASSROOM_OVERLAP' &&
        v.type !== 'LABORATORY_OVERLAP'
      ) {
        return false;
      }
      if (!q) return true;
      return (
        v.resourceName.toLowerCase().includes(q) ||
        v.resourceCode.toLowerCase().includes(q) ||
        v.allocations.some(
          (a) =>
            a.sectionName.toLowerCase().includes(q) ||
            a.departmentCode.toLowerCase().includes(q) ||
            a.subjectCode.toLowerCase().includes(q),
        )
      );
    });
  }, [data, violationFilter, searchQuery]);

  const filterResourceRows = useCallback(
    (rows: ResourceMatrixRow[]) => {
      const q = searchQuery.trim().toLowerCase();
      return rows.filter((r) => {
        if (conflictsOnlyRows && r.conflictCount === 0) return false;
        if (!q) return true;
        return (
          r.resourceName.toLowerCase().includes(q) ||
          r.resourceCode.toLowerCase().includes(q) ||
          r.departmentCode.toLowerCase().includes(q)
        );
      });
    },
    [conflictsOnlyRows, searchQuery],
  );

  const filteredFacultyRows = useMemo(
    () => (data ? filterResourceRows(data.facultyRows) : []),
    [data, filterResourceRows],
  );

  const filteredRoomRows = useMemo(
    () => (data ? filterResourceRows(data.roomRows) : []),
    [data, filterResourceRows],
  );

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="h-8 w-72 bg-[#E4E7EC] rounded animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 bg-white border border-[#E4E7EC] rounded-lg" />
          ))}
        </div>
        <div className="h-72 bg-white border border-[#E4E7EC] rounded-lg" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="p-4 rounded-lg bg-[#FEF3F2] border border-[#FECDCA] text-sm text-[#B42318]">
        {error || 'Unable to load conflict matrix.'}
      </div>
    );
  }

  const canEditStudio = ['DEPT_COORDINATOR', 'INSTITUTE_COORDINATOR', 'PRINCIPAL'].includes(
    session?.user.roleCode ?? '',
  );

  const selectedDeptLabel =
    departmentId > 0
      ? data.departments.find((d) => d.id === departmentId)?.name ?? 'Selected Department'
      : 'All Departments';
  const scopeText =
    scope === 'PUBLISHED_ONLY' ? 'Published Schedules Only' : 'Latest Active Schedules';
  const exportPayload = {
    title: 'Institutional Conflict Matrix & Audit Report',
    subtitle: `${scopeText} · ${selectedDeptLabel} · ${data.summary.sectionsScanned} Sections Scanned`,
    scopeLabel: `${scopeText} (${selectedDeptLabel})`,
    scannedAt: data.scannedAt,
    summary: data.summary,
    violations: filteredViolations,
    facultyRows: filteredFacultyRows,
    roomRows: filteredRoomRows,
  };

  return (
    <div className="space-y-6">
      {/* Header & Live Scan Controls */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#142B4A]">
            Real-Time Institutional Conflict Matrix
          </h1>
          <p className="text-xs text-[#667085] mt-0.5">
            Live cross-department collision scan across active timetables for faculty double-bookings and classroom or laboratory overlaps.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Scan timetable scope"
            value={scope}
            onChange={(e) => setScope(e.target.value as 'LATEST_ACTIVE' | 'PUBLISHED_ONLY')}
            className="px-3 py-2 text-xs font-medium bg-white border border-[#D0D5DD] rounded-md text-[#202A36]"
          >
            <option value="LATEST_ACTIVE">Latest Active Schedules</option>
            <option value="PUBLISHED_ONLY">Published Schedules Only</option>
          </select>

          <select
            aria-label="Filter by department"
            value={departmentId}
            onChange={(e) => setDepartmentId(Number(e.target.value))}
            className="px-3 py-2 text-xs font-medium bg-white border border-[#D0D5DD] rounded-md text-[#202A36]"
          >
            <option value={0}>All Departments</option>
            {data.departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.code} — {d.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setLivePolling((v) => !v)}
            aria-pressed={livePolling}
            className={`px-3 py-2 text-xs font-medium rounded-md border whitespace-nowrap transition-colors ${
              livePolling
                ? 'bg-[#F0FDF9] border-[#99F6E4] text-[#0E7490]'
                : 'bg-white border-[#D0D5DD] text-[#667085]'
            }`}
          >
            {livePolling ? 'Auto-Scan: On (10s)' : 'Auto-Scan: Paused'}
          </button>

          <button
            type="button"
            disabled={refreshing}
            onClick={() => void fetchMatrix(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#142B4A] text-white rounded-md hover:bg-[#1E3D66] disabled:opacity-60 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>{refreshing ? 'Scanning...' : 'Rescan Now'}</span>
          </button>
        </div>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#E4E7EC] rounded-lg p-4">
          <div className="text-xs font-medium text-[#667085]">Total Active Violations</div>
          <div
            className={`text-2xl font-bold font-mono tabular-nums mt-1 ${
              data.summary.totalViolations > 0 ? 'text-[#B42318]' : 'text-[#027A48]'
            }`}
          >
            {data.summary.totalViolations}
          </div>
          <div className="text-xs text-[#667085] mt-1">
            {data.summary.totalViolations > 0
              ? `Across ${data.summary.affectedSectionsCount} section(s)`
              : 'All concurrent slots verified clean'}
          </div>
        </div>

        <div className="bg-white border border-[#E4E7EC] rounded-lg p-4">
          <div className="text-xs font-medium text-[#667085]">Faculty Double-Bookings</div>
          <div
            className={`text-2xl font-bold font-mono tabular-nums mt-1 ${
              data.summary.facultyDoubleBookings > 0 ? 'text-[#B42318]' : 'text-[#142B4A]'
            }`}
          >
            {data.summary.facultyDoubleBookings}
          </div>
          <div className="text-xs text-[#667085] mt-1">
            Concurrent faculty assignments
          </div>
        </div>

        <div className="bg-white border border-[#E4E7EC] rounded-lg p-4">
          <div className="text-xs font-medium text-[#667085]">Room & Lab Overlaps</div>
          <div
            className={`text-2xl font-bold font-mono tabular-nums mt-1 ${
              data.summary.roomOverlaps > 0 ? 'text-[#B42318]' : 'text-[#142B4A]'
            }`}
          >
            {data.summary.roomOverlaps}
          </div>
          <div className="text-xs text-[#667085] mt-1 font-mono tabular-nums">
            {data.summary.classroomOverlaps} classroom · {data.summary.laboratoryOverlaps} lab
          </div>
        </div>

        <div className="bg-white border border-[#E4E7EC] rounded-lg p-4">
          <div className="text-xs font-medium text-[#667085]">Institutional Slot Integrity</div>
          <div className="text-2xl font-bold text-[#168C88] font-mono tabular-nums mt-1">
            {data.summary.cleanSlotsPct}%
          </div>
          <div className="text-xs text-[#667085] mt-1 font-mono tabular-nums">
            {data.summary.sectionsScanned} sections · Last scan{' '}
            {new Date(data.scannedAt).toLocaleTimeString()}
          </div>
        </div>
      </div>

      {/* Institutional Verification / Alert Banner */}
      {data.summary.totalViolations === 0 ? (
        <div className="p-4 rounded-lg bg-[#ECFDF3] border border-[#ABEFC6] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs text-[#027A48]">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>
              <strong>Zero Institutional Collisions Detected:</strong> No faculty double-bookings, classroom overlaps, or shared laboratory conflicts found across {data.summary.versionsScanned} scanned schedules.
            </span>
          </div>
          <span className="text-xs font-mono tabular-nums text-[#027A48]">
            100% Verified Clean
          </span>
        </div>
      ) : (
        <div className="p-4 rounded-lg bg-[#FEF3F2] border border-[#FECDCA] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs text-[#B42318]">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              <strong>{data.summary.totalViolations} Active Scheduling Collision(s):</strong>{' '}
              {data.summary.facultyDoubleBookings} faculty double-booking(s) and{' '}
              {data.summary.roomOverlaps} room/lab overlap(s) require resolution before approval sign-off.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setConflictsOnlyRows((v) => !v)}
            className="px-3 py-1.5 text-xs font-semibold bg-white border border-[#F04438] text-[#B42318] rounded-md hover:bg-[#FEE4E2] whitespace-nowrap"
          >
            {conflictsOnlyRows ? 'Show All Resources' : 'Isolate Conflicting Rows'}
          </button>
        </div>
      )}

      {/* Comprehensive Conflict Report Export Toolbar */}
      <ExportToolbar
        label="Export Institutional Conflict Report"
        contextText={`${filteredViolations.length} violation(s) in current view · ${scopeText} · ${selectedDeptLabel}`}
        onExportPdf={() => exportConflictReportPdf(exportPayload)}
        onExportExcel={() =>
          exportConflictReportExcel('smarttime_conflict_audit_report', exportPayload)
        }
        onExportCsv={() =>
          exportConflictReportCsv('smarttime_conflict_audit_report', exportPayload)
        }
        onPrint={() => window.print()}
      />

      {/* Matrix Mode Switcher & Search */}
      <div className="bg-white border border-[#E4E7EC] rounded-lg p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F5F7FA] rounded-md">
          <button
            type="button"
            onClick={() => setActiveTab('HEATMAP')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
              activeTab === 'HEATMAP'
                ? 'bg-white text-[#142B4A] shadow-sm border border-[#E4E7EC]'
                : 'text-[#667085] hover:text-[#202A36]'
            }`}
          >
            <Grid3X3 className="w-3.5 h-3.5" />
            <span>Slot Collision Heatmap</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('FACULTY')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
              activeTab === 'FACULTY'
                ? 'bg-white text-[#142B4A] shadow-sm border border-[#E4E7EC]'
                : 'text-[#667085] hover:text-[#202A36]'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Faculty Double-Booking Matrix</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('ROOMS')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
              activeTab === 'ROOMS'
                ? 'bg-white text-[#142B4A] shadow-sm border border-[#E4E7EC]'
                : 'text-[#667085] hover:text-[#202A36]'
            }`}
          >
            <Building2 className="w-3.5 h-3.5" />
            <span>Room & Lab Overlap Matrix</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {activeTab !== 'HEATMAP' && (
            <label className="inline-flex items-center gap-2 text-xs font-medium text-[#202A36] cursor-pointer">
              <input
                type="checkbox"
                checked={conflictsOnlyRows}
                onChange={(e) => setConflictsOnlyRows(e.target.checked)}
              />
              <span>Conflicts Only</span>
            </label>
          )}
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#667085] absolute left-2.5 top-2.5 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter faculty, room, section..."
              aria-label="Filter conflict matrix"
              className="pl-8 pr-3 py-1.5 text-xs border border-[#D0D5DD] rounded-md bg-[#F9FAFB] w-56 focus:outline-none focus:border-[#355C7D]"
            />
          </div>
        </div>
      </div>

      {/* VIEW 1: WEEKLY SLOT COLLISION HEATMAP + CELL DRILL-DOWN */}
      {activeTab === 'HEATMAP' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-8 bg-white border border-[#E4E7EC] rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E4E7EC] flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[#142B4A]">
                Weekly Time-Slot Collision Matrix (All Sections)
              </h2>
              <span className="text-xs text-[#667085]">
                Select any slot cell to inspect concurrent allocations
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse min-w-[600px] table-fixed text-left">
                <thead>
                  <tr className="bg-[#142B4A] text-white">
                    <th className="w-[100px] px-3 py-2.5 text-xs font-semibold border-r border-white/15">
                      Time Slot
                    </th>
                    {data.workingDays.map((day) => (
                      <th
                        key={day}
                        className="px-2.5 py-2.5 text-xs font-semibold border-r border-white/15 last:border-r-0"
                      >
                        {DAY_NAMES[day]}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E7EC]">
                  {data.teachingSlots.map((slot) => (
                    <tr key={slot.slotNumber} className="align-top">
                      <td className="px-3 py-3 text-[11px] font-mono tabular-nums text-[#475467] bg-[#FCFCFD] border-r border-[#E4E7EC]">
                        <div className="font-semibold text-[#142B4A]">Slot {slot.slotNumber}</div>
                        <div className="mt-0.5">{slot.label}</div>
                      </td>
                      {data.workingDays.map((day) => {
                        const key = `${day}:${slot.slotNumber}`;
                        const cell = cellMap.get(key);
                        const isSelected = selectedSlotKey === key;
                        const hasViolations = (cell?.totalViolations ?? 0) > 0;
                        const totalClasses = cell?.totalScheduledClasses ?? 0;

                        return (
                          <td
                            key={day}
                            className="p-1.5 border-r border-[#E4E7EC] last:border-r-0"
                          >
                            <button
                              type="button"
                              onClick={() => setSelectedSlotKey(key)}
                              aria-label={`${DAY_NAMES[day]} Slot ${slot.slotNumber}: ${totalClasses} active classes, ${cell?.totalViolations ?? 0} violations`}
                              className={`w-full text-left p-2.5 rounded-md border transition-colors min-h-[76px] flex flex-col justify-between ${
                                hasViolations
                                  ? isSelected
                                    ? 'bg-[#FEE4E2] border-[#D92D20] ring-2 ring-[#D92D20]/25'
                                    : 'bg-[#FEF3F2] border-[#F04438] hover:bg-[#FEE4E2]'
                                  : isSelected
                                    ? 'bg-[#EFF8FF] border-[#175CD3] ring-2 ring-[#175CD3]/20'
                                    : totalClasses > 0
                                      ? 'bg-[#F8FAFC] border-[#E4E7EC] hover:border-[#355C7D]'
                                      : 'bg-white border-[#F2F4F7] hover:border-[#D0D5DD]'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-1">
                                <span
                                  className={`text-xs font-mono tabular-nums font-bold ${
                                    hasViolations
                                      ? 'text-[#B42318]'
                                      : totalClasses > 0
                                        ? 'text-[#142B4A]'
                                        : 'text-[#98A2B3]'
                                  }`}
                                >
                                  {totalClasses > 0 ? `${totalClasses} active` : '—'}
                                </span>
                                {hasViolations ? (
                                  <AlertTriangle className="w-3.5 h-3.5 text-[#D92D20] shrink-0" />
                                ) : totalClasses > 0 ? (
                                  <CheckCircle2 className="w-3.5 h-3.5 text-[#168C88] shrink-0" />
                                ) : null}
                              </div>

                              <div className="mt-1.5 space-y-0.5 text-[11px] leading-tight">
                                {hasViolations ? (
                                  <>
                                    {(cell?.facultyDoubleBookings.length ?? 0) > 0 && (
                                      <div className="font-semibold text-[#B42318]">
                                        Faculty Conflict ({cell?.facultyDoubleBookings.length})
                                      </div>
                                    )}
                                    {(cell?.roomOverlaps.length ?? 0) > 0 && (
                                      <div className="font-semibold text-[#B42318]">
                                        Room Overlap ({cell?.roomOverlaps.length})
                                      </div>
                                    )}
                                  </>
                                ) : totalClasses > 0 ? (
                                  <div className="text-[#667085]">Clean slot</div>
                                ) : (
                                  <div className="text-[#98A2B3]">Unallocated</div>
                                )}
                              </div>
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Slot Collision Inspector */}
          <div className="lg:col-span-4 bg-white border border-[#E4E7EC] rounded-lg p-4 space-y-4">
            <div className="border-b border-[#E4E7EC] pb-3">
              <div className="text-xs font-semibold text-[#667085] uppercase tracking-wide">
                Slot Collision Inspector
              </div>
              <h3 className="text-base font-bold text-[#142B4A] mt-0.5">
                {selectedCell
                  ? `${DAY_NAMES[selectedCell.dayOfWeek]} · Slot ${selectedCell.slotNumber}`
                  : 'Select a Slot'}
              </h3>
              {selectedCell && (
                <div className="text-xs font-mono tabular-nums text-[#667085] mt-0.5">
                  {selectedCell.slotLabel} · {selectedCell.totalScheduledClasses} concurrent class(es)
                </div>
              )}
            </div>

            {selectedCell && selectedCell.totalViolations > 0 && (
              <div className="space-y-2.5">
                <div className="text-xs font-semibold text-[#B42318]">
                  Detected Violations ({selectedCell.totalViolations})
                </div>
                {[...selectedCell.facultyDoubleBookings, ...selectedCell.roomOverlaps].map((v) => (
                  <div
                    key={v.id}
                    className="p-3 rounded-md bg-[#FEF3F2] border border-[#FECDCA] space-y-1.5 text-xs"
                  >
                    <div className="font-semibold text-[#B42318]">
                      {violationTypeLabel(v.type)} · {v.resourceName}
                    </div>
                    <div className="space-y-1">
                      {v.allocations.map((a, idx) => (
                        <div
                          key={idx}
                          className="flex items-center justify-between gap-2 text-[11px] text-[#202A36] bg-white px-2 py-1 rounded border border-[#FECDCA]"
                        >
                          <span className="font-medium truncate">
                            {a.sectionName} ({a.subjectCode}) · {a.facultyName || 'Staff'}
                          </span>
                          <span className="font-mono text-[#667085] shrink-0">{a.roomLabel}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-2">
              <div className="text-xs font-semibold text-[#142B4A]">
                All Scheduled Sessions in Slot ({selectedCell?.allocations.length ?? 0})
              </div>
              {!selectedCell || selectedCell.allocations.length === 0 ? (
                <p className="text-xs text-[#667085] py-4 text-center border border-dashed border-[#E4E7EC] rounded-md">
                  No classes scheduled across the institution in this slot.
                </p>
              ) : (
                <div className="divide-y divide-[#E4E7EC] border border-[#E4E7EC] rounded-md max-h-[340px] overflow-y-auto">
                  {selectedCell.allocations.map((a, idx) => (
                    <div key={idx} className="p-2.5 text-xs space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#142B4A]">
                          {a.sectionName} · {a.subjectCode}
                        </span>
                        <span className="font-mono text-[11px] text-[#355C7D]">
                          {a.roomLabel}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#667085] truncate">
                        {a.facultyName || 'Unassigned Faculty'} · {a.departmentCode}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* VIEW 2 & 3: RESOURCE × SLOT MATRIX (FACULTY OR CLASSROOM/LAB) */}
      {(activeTab === 'FACULTY' || activeTab === 'ROOMS') && (
        <div className="bg-white border border-[#E4E7EC] rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-[#E4E7EC] flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-[#142B4A]">
                {activeTab === 'FACULTY'
                  ? 'Faculty Double-Booking Matrix (Per Teaching Slot)'
                  : 'Classroom & Laboratory Occupancy & Overlap Matrix'}
              </h2>
              <p className="text-xs text-[#667085] mt-0.5">
                Inspect single-booked allocations vs concurrent double-booking or room overlap violations by weekday.
              </p>
            </div>

            <div className="flex items-center gap-1 p-1 bg-[#F5F7FA] rounded-md">
              {data.workingDays.map((day) => {
                const dayViolations = data.violations.filter((v) =>
                  v.dayOfWeek === day &&
                  (activeTab === 'FACULTY'
                    ? v.type === 'FACULTY_DOUBLE_BOOKING'
                    : v.type !== 'FACULTY_DOUBLE_BOOKING'),
                ).length;

                return (
                  <button
                    key={day}
                    type="button"
                    onClick={() => setSelectedDay(day)}
                    className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                      selectedDay === day
                        ? 'bg-white text-[#142B4A] shadow-sm border border-[#E4E7EC]'
                        : 'text-[#667085] hover:text-[#202A36]'
                    }`}
                  >
                    {day}
                    {dayViolations > 0 ? ` (${dayViolations})` : ''}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse min-w-[920px] text-left">
              <thead>
                <tr className="bg-[#142B4A] text-white text-xs">
                  <th className="px-3 py-2.5 font-semibold w-52 border-r border-white/15">
                    {activeTab === 'FACULTY' ? 'Faculty Member' : 'Classroom / Laboratory'}
                  </th>
                  <th className="px-2.5 py-2.5 font-semibold w-24 border-r border-white/15">
                    Weekly Status
                  </th>
                  {data.teachingSlots.map((slot) => (
                    <th
                      key={slot.slotNumber}
                      className="px-2 py-2.5 font-semibold border-r border-white/15 last:border-r-0"
                    >
                      <div>Slot {slot.slotNumber}</div>
                      <div className="text-[10px] font-normal text-white/75 font-mono tabular-nums">
                        {slot.label}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E7EC] text-xs">
                {(activeTab === 'FACULTY' ? filteredFacultyRows : filteredRoomRows).length === 0 ? (
                  <tr>
                    <td
                      colSpan={2 + data.teachingSlots.length}
                      className="px-4 py-8 text-center text-xs text-[#667085]"
                    >
                      No resources match the active filter criteria.
                    </td>
                  </tr>
                ) : (
                  (activeTab === 'FACULTY' ? filteredFacultyRows : filteredRoomRows).map((row) => (
                    <tr key={`${row.resourceKind}-${row.resourceId}`} className="hover:bg-[#F9FAFB]">
                      <td className="px-3 py-2.5 border-r border-[#E4E7EC] bg-[#FCFCFD]">
                        <div className="font-semibold text-[#142B4A] truncate max-w-[190px]">
                          {row.resourceName}
                        </div>
                        <div className="text-[11px] font-mono text-[#667085]">
                          {row.resourceCode} · {row.departmentCode}
                        </div>
                      </td>

                      <td className="px-2.5 py-2.5 border-r border-[#E4E7EC] font-mono tabular-nums">
                        {row.conflictCount > 0 ? (
                          <span className="inline-block px-2 py-0.5 rounded bg-[#FEF3F2] border border-[#FECDCA] text-[#B42318] font-semibold text-[11px]">
                            {row.conflictCount} Conflict{row.conflictCount > 1 ? 's' : ''}
                          </span>
                        ) : (
                          <span className="text-[11px] text-[#475467]">
                            {row.totalAssignedSlots} hrs · Clean
                          </span>
                        )}
                      </td>

                      {data.teachingSlots.map((slot) => {
                        const cell = row.cells[`${selectedDay}:${slot.slotNumber}`];
                        if (!cell) {
                          return (
                            <td
                              key={slot.slotNumber}
                              className="px-2 py-2.5 border-r border-[#E4E7EC] last:border-r-0 text-center text-[#98A2B3]"
                            >
                              —
                            </td>
                          );
                        }

                        if (cell.hasConflict) {
                          return (
                            <td
                              key={slot.slotNumber}
                              className="p-1.5 border-r border-[#E4E7EC] last:border-r-0 bg-[#FEF3F2]"
                            >
                              <div className="p-1.5 rounded border border-[#F04438] bg-white text-[11px] space-y-0.5">
                                <div className="font-bold text-[#B42318]">
                                  {activeTab === 'FACULTY'
                                    ? `Double-Booked (${cell.count})`
                                    : `Room Overlap (${cell.count})`}
                                </div>
                                {cell.allocations.map((a, idx) => (
                                  <div key={idx} className="text-[#202A36] truncate font-mono">
                                    {a.sectionName} · {a.subjectCode}
                                  </div>
                                ))}
                              </div>
                            </td>
                          );
                        }

                        const single = cell.allocations[0];
                        return (
                          <td
                            key={slot.slotNumber}
                            className="p-1.5 border-r border-[#E4E7EC] last:border-r-0"
                          >
                            <div className="p-1.5 rounded border border-[#E4E7EC] bg-[#F8FAFC] text-[11px]">
                              <div className="font-mono font-semibold text-[#142B4A] truncate">
                                {single.sectionName}
                              </div>
                              <div className="text-[#475467] truncate">
                                {single.subjectCode} · {activeTab === 'FACULTY' ? single.roomLabel : single.facultyName.split(' ').slice(-1)[0]}
                              </div>
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* DETAILED VIOLATION RESOLUTION LEDGER */}
      <div className="bg-white border border-[#E4E7EC] rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-[#E4E7EC] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[#142B4A]">
              Institutional Conflict Resolution Ledger ({filteredViolations.length})
            </h2>
            <p className="text-xs text-[#667085] mt-0.5">
              Actionable list of every detected faculty double-booking and room or laboratory overlap.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F5F7FA] rounded-md">
            {(
              [
                ['ALL', 'All Violations'],
                ['FACULTY_DOUBLE_BOOKING', 'Faculty Double-Bookings'],
                ['ROOM_OVERLAP', 'Room & Lab Overlaps'],
              ] as Array<[ViolationFilter, string]>
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setViolationFilter(k)}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  violationFilter === k
                    ? 'bg-white text-[#142B4A] shadow-sm border border-[#E4E7EC]'
                    : 'text-[#667085] hover:text-[#202A36]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {filteredViolations.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#667085]">
            No violations match the selected filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F9FAFB] border-b border-[#E4E7EC] text-[11px] font-semibold text-[#667085] uppercase">
                  <th className="px-4 py-2.5">Violation Type</th>
                  <th className="px-4 py-2.5">Day & Slot</th>
                  <th className="px-4 py-2.5">Conflicting Resource</th>
                  <th className="px-4 py-2.5">Concurrent Allocations</th>
                  <th className="px-4 py-2.5 text-right">Resolution</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E7EC]">
                {filteredViolations.map((v) => {
                  const editableTarget = v.allocations.find((a) =>
                    ['DRAFT', 'RETURNED_FOR_CORRECTION', 'REJECTED'].includes(a.versionStatus),
                  );
                  const linkTarget = editableTarget ?? v.allocations[0];

                  return (
                    <tr key={v.id} className="hover:bg-[#FEF3F2]/40">
                      <td className="px-4 py-3 font-semibold text-[#B42318] whitespace-nowrap">
                        {violationTypeLabel(v.type)}
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums text-[#202A36] whitespace-nowrap">
                        {DAY_NAMES[v.dayOfWeek]} · Slot {v.slotNumber} ({v.slotLabel})
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-[#142B4A]">{v.resourceName}</div>
                        <div className="text-[11px] font-mono text-[#667085]">{v.resourceCode}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="space-y-1">
                          {v.allocations.map((a, idx) => (
                            <div key={idx} className="text-[11px] text-[#202A36]">
                              <span className="font-semibold text-[#142B4A]">{a.sectionName}</span>{' '}
                              ({a.departmentCode}) · {a.subjectCode} · {a.facultyName || 'Staff'} ·{' '}
                              <span className="font-mono text-[#355C7D]">{a.roomLabel}</span>
                            </div>
                          ))}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        {linkTarget && (
                          <Link
                            to={
                              canEditStudio && editableTarget
                                ? `/workspace?versionId=${editableTarget.versionId}`
                                : `/approvals?versionId=${linkTarget.versionId}`
                            }
                            className="inline-flex items-center gap-1 text-xs font-semibold text-[#142B4A] hover:text-[#168C88]"
                          >
                            <span>
                              {canEditStudio && editableTarget ? 'Fix in Studio' : 'Inspect Dossier'}
                            </span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </Link>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
