import { useEffect, useState } from 'react';
import { BellRing, CalendarPlus, CheckCircle2, Globe, Lock } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { apiFetch } from '../services/api.ts';
import { TimetableGrid, type GridEntryItem, type GridSlotDef } from '../components/TimetableGrid.tsx';
import { FacultyLeavePanel } from '../components/FacultyLeavePanel.tsx';
import type { AdjustmentType } from '../domain/substitutionEngine.ts';

interface PortalAdjustmentAlert {
  id: number;
  adjustmentType: AdjustmentType;
  effectiveDate: string;
  originalDay: string;
  originalSlot: number;
  targetDay: string | null;
  targetSlot: number | null;
  subjectCode: string;
  subjectName: string;
  sectionName?: string;
  originalFacultyName: string;
  replacementFacultyName: string | null;
  targetRoomLabel: string;
  reason: string;
}

interface StudentPortalRes {
  published: {
    id: number;
    title: string;
    versionNumber: number;
    publishedAt: string | null;
  } | null;
  section: { id: number; name: string; advisorName: string; studentCount: number } | null;
  department: { code: string; name: string } | null;
  timeSlots: GridSlotDef[];
  availableSections: Array<{ id: number; name: string }>;
  entries: GridEntryItem[];
  activeAdjustments?: PortalAdjustmentAlert[];
}

interface FacultyPortalRes {
  facultyMember: {
    id: number;
    fullName: string;
    employeeCode: string;
    designation: string;
    maxWeeklyHours: number;
  } | null;
  allFaculty: Array<{ id: number; fullName: string }>;
  timeSlots: GridSlotDef[];
  entries: GridEntryItem[];
  activeAdjustments?: PortalAdjustmentAlert[];
}

function triggerIcsDownload(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function LiveChangeAlertsPanel({
  alerts,
  contextLabel,
}: {
  alerts: PortalAdjustmentAlert[];
  contextLabel: string;
}) {
  if (alerts.length === 0) return null;

  return (
    <section className="bg-white border border-[#E4E7EC] rounded-lg overflow-hidden no-print">
      <div className="px-4 py-3 border-b border-[#E4E7EC] bg-[#FFFAEB] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-[#B54708]">
          <BellRing className="w-4 h-4" />
          <span>Live Schedule Change Alerts ({alerts.length})</span>
        </div>
        <span className="text-[11px] text-[#B54708]">{contextLabel}</span>
      </div>
      <div className="divide-y divide-[#E4E7EC]">
        {alerts.map((adj) => (
          <div key={adj.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2 py-0.5 rounded border text-[10px] font-semibold bg-[#EFF8FF] text-[#175CD3] border-[#B2DDFF]">
                  {adj.adjustmentType.replace(/_/g, ' ')}
                </span>
                <span className="text-xs font-mono tabular-nums font-semibold text-[#142B4A]">
                  {adj.effectiveDate}
                </span>
                <span className="text-xs font-semibold text-[#142B4A]">
                  {adj.subjectCode} — {adj.subjectName}
                </span>
                {adj.sectionName && (
                  <span className="text-xs text-[#355C7D]">({adj.sectionName})</span>
                )}
              </div>
              <div className="text-xs text-[#475467]">
                {adj.adjustmentType === 'SUBSTITUTION' && (
                  <>
                    Substitute: <strong className="text-[#168C88]">{adj.replacementFacultyName}</strong>{' '}
                    covering for {adj.originalFacultyName} ({adj.originalDay} Slot {adj.originalSlot})
                  </>
                )}
                {adj.adjustmentType === 'RESCHEDULE' && (
                  <>
                    Moved from {adj.originalDay} Slot {adj.originalSlot} to{' '}
                    <strong className="text-[#168C88]">
                      {adj.targetDay} Slot {adj.targetSlot}
                    </strong>{' '}
                    {adj.targetRoomLabel ? `(${adj.targetRoomLabel})` : ''}
                  </>
                )}
                {adj.adjustmentType === 'ROOM_SWAP' && (
                  <>
                    {adj.originalDay} Slot {adj.originalSlot} shifted to room{' '}
                    <strong className="text-[#168C88]">{adj.targetRoomLabel}</strong>
                  </>
                )}
                {adj.adjustmentType === 'CANCELLATION' && (
                  <>
                    Session on {adj.originalDay} Slot {adj.originalSlot} cancelled
                  </>
                )}
              </div>
            </div>
            <div className="text-[11px] text-[#667085]">Reason: {adj.reason}</div>
          </div>
        ))}
      </div>
    </section>
  );
}

export function StudentPortalPage() {
  const { session } = useAuth();
  const [sectionId, setSectionId] = useState<number>(session?.user.studentSectionId ?? 0);
  const [data, setData] = useState<StudentPortalRes | null>(null);
  const [icsBusy, setIcsBusy] = useState(false);
  const [icsStatus, setIcsStatus] = useState<string | null>(null);

  useEffect(() => {
    const q = sectionId ? `?sectionId=${sectionId}` : '';
    apiFetch<StudentPortalRes>(`/api/portal/student${q}`).then(setData);
  }, [sectionId]);

  const handleDownloadIcs = async () => {
    if (!data?.published) return;
    setIcsBusy(true);
    setIcsStatus(null);
    try {
      const targetSecId = sectionId || data.section?.id || 0;
      const q = targetSecId ? `?sectionId=${targetSecId}` : '';
      const res = await apiFetch<{ filename: string; content: string }>(`/api/portal/student/ics${q}`);
      triggerIcsDownload(res.filename, res.content);
      setIcsStatus(`Downloaded ${res.filename}`);
    } finally {
      setIcsBusy(false);
    }
  };

  if (!data) {
    return <div className="p-6 text-xs text-[#667085]">Loading published student schedule...</div>;
  }

  const alerts = data.activeAdjustments ?? [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 no-print">
        <div>
          <h1 className="text-xl font-bold text-[#142B4A]">
            Student Timetable Portal
          </h1>
          <p className="text-xs text-[#667085] mt-0.5">
            Displays exclusively Principal-authorized and officially published class schedules with live substitution alerts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {data.published && (
            <button
              type="button"
              disabled={icsBusy}
              onClick={() => void handleDownloadIcs()}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-md text-xs font-semibold bg-[#168C88] text-white hover:bg-[#127370] disabled:opacity-50"
            >
              <CalendarPlus className="w-4 h-4" />
              <span>{icsBusy ? 'Generating .ics...' : 'Download Calendar (.ics)'}</span>
            </button>
          )}

          <select
            aria-label="Select section"
            value={sectionId || data.section?.id || 0}
            onChange={(e) => setSectionId(Number(e.target.value))}
            className="px-3 py-2 text-xs font-medium bg-white border border-[#D0D5DD] rounded-md"
          >
            {data.availableSections.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {icsStatus && (
        <div className="p-2.5 rounded-md bg-[#ECFDF3] border border-[#ABEFC6] text-xs text-[#027A48] flex items-center gap-2 no-print">
          <CheckCircle2 className="w-4 h-4" />
          <span>{icsStatus} — compatible with Google Calendar, Outlook, and Apple Calendar.</span>
        </div>
      )}

      {data.published ? (
        <>
          <div className="p-4 bg-[#EFF8FF] border border-[#B2DDFF] rounded-lg flex flex-wrap items-center justify-between gap-3 text-xs text-[#175CD3] no-print">
            <div className="flex items-center gap-2">
              <Globe className="w-4 h-4" />
              <span>
                <strong>Official Published Schedule</strong> · {data.department?.name} · Section {data.section?.name} (Advisor: {data.section?.advisorName})
              </span>
            </div>
            <span className="font-mono tabular-nums">
              v{data.published.versionNumber} · Authorized
            </span>
          </div>

          <LiveChangeAlertsPanel
            alerts={alerts}
            contextLabel="Approved adjustments synced to .ics feed"
          />

          <TimetableGrid
            title={`${data.section?.name ?? ''} Official Class Timetable`}
            subtitle={`${data.department?.name ?? ''} · Odd Semester 2026-27`}
            slots={data.timeSlots}
            entries={data.entries}
          />
        </>
      ) : (
        <div className="bg-white border border-[#E4E7EC] rounded-lg p-10 text-center space-y-2">
          <Lock className="w-6 h-6 text-[#667085] mx-auto" />
          <div className="text-sm font-semibold text-[#142B4A]">
            No Published Timetable Yet for {data.section?.name ?? 'This Section'}
          </div>
          <p className="text-xs text-[#667085] max-w-md mx-auto">
            Drafts and in-review timetables remain hidden until authorized for final publication by the Principal.
          </p>
        </div>
      )}
    </div>
  );
}

export function FacultyPortalPage() {
  const { session } = useAuth();
  const [facultyId, setFacultyId] = useState<number>(session?.user.facultyId ?? 0);
  const [data, setData] = useState<FacultyPortalRes | null>(null);
  const [icsBusy, setIcsBusy] = useState(false);
  const [icsStatus, setIcsStatus] = useState<string | null>(null);
  const [portalTab, setPortalTab] = useState<'SCHEDULE' | 'LEAVE'>('SCHEDULE');

  useEffect(() => {
    const q = facultyId ? `?facultyId=${facultyId}` : '';
    apiFetch<FacultyPortalRes>(`/api/portal/faculty${q}`).then(setData);
  }, [facultyId]);

  const handleDownloadIcs = async () => {
    if (!data?.facultyMember) return;
    setIcsBusy(true);
    setIcsStatus(null);
    try {
      const targetFacId = facultyId || data.facultyMember.id;
      const q = targetFacId ? `?facultyId=${targetFacId}` : '';
      const res = await apiFetch<{ filename: string; content: string }>(`/api/portal/faculty/ics${q}`);
      triggerIcsDownload(res.filename, res.content);
      setIcsStatus(`Downloaded ${res.filename}`);
    } finally {
      setIcsBusy(false);
    }
  };

  if (!data) {
    return <div className="p-6 text-xs text-[#667085]">Loading published faculty schedule...</div>;
  }

  const totalAssigned = data.entries.reduce((a, e) => a + (e.durationSlots || 1), 0);
  const alerts = data.activeAdjustments ?? [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 no-print">
        <div>
          <h1 className="text-xl font-bold text-[#142B4A]">
            Faculty Teaching Schedule Portal
          </h1>
          <p className="text-xs text-[#667085] mt-0.5">
            Personal teaching allocations consolidated from Principal-published institutional timetables.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {data.facultyMember && (
            <button
              type="button"
              disabled={icsBusy}
              onClick={() => void handleDownloadIcs()}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-md text-xs font-semibold bg-[#168C88] text-white hover:bg-[#127370] disabled:opacity-50"
            >
              <CalendarPlus className="w-4 h-4" />
              <span>{icsBusy ? 'Generating .ics...' : 'Download Calendar (.ics)'}</span>
            </button>
          )}

          {session!.user.roleCode !== 'FACULTY' && (
            <select
              aria-label="Select faculty member"
              value={facultyId || data.facultyMember?.id || 0}
              onChange={(e) => setFacultyId(Number(e.target.value))}
              className="px-3 py-2 text-xs font-medium bg-white border border-[#D0D5DD] rounded-md"
            >
              {data.allFaculty.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.fullName}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {icsStatus && (
        <div className="p-2.5 rounded-md bg-[#ECFDF3] border border-[#ABEFC6] text-xs text-[#027A48] flex items-center gap-2 no-print">
          <CheckCircle2 className="w-4 h-4" />
          <span>{icsStatus} — compatible with Google Calendar, Outlook, and Apple Calendar.</span>
        </div>
      )}

      {data.facultyMember && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 no-print">
          <div className="bg-white border border-[#E4E7EC] rounded-lg p-4">
            <div className="text-xs text-[#667085]">Faculty Member</div>
            <div className="text-sm font-semibold text-[#142B4A] mt-1">
              {data.facultyMember.fullName}
            </div>
            <div className="text-xs text-[#667085]">
              {data.facultyMember.employeeCode} · {data.facultyMember.designation}
            </div>
          </div>
          <div className="bg-white border border-[#E4E7EC] rounded-lg p-4">
            <div className="text-xs text-[#667085]">Published Teaching Load</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-[#168C88] mt-1">
              {totalAssigned} hrs/wk
            </div>
          </div>
          <div className="bg-white border border-[#E4E7EC] rounded-lg p-4">
            <div className="text-xs text-[#667085]">Policy Ceiling</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-[#142B4A] mt-1">
              {data.facultyMember.maxWeeklyHours} hrs/wk
            </div>
          </div>
        </div>
      )}

      <div className="flex items-center gap-1 p-1 bg-white border border-[#E4E7EC] rounded-lg w-fit no-print">
        <button
          type="button"
          onClick={() => setPortalTab('SCHEDULE')}
          className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors ${
            portalTab === 'SCHEDULE' ? 'bg-[#142B4A] text-white' : 'text-[#667085] hover:text-[#142B4A]'
          }`}
        >
          Published Teaching Schedule
        </button>
        <button
          type="button"
          onClick={() => setPortalTab('LEAVE')}
          className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors ${
            portalTab === 'LEAVE' ? 'bg-[#168C88] text-white' : 'text-[#667085] hover:text-[#142B4A]'
          }`}
        >
          Leave &amp; Coverage Requests
        </button>
      </div>

      {portalTab === 'LEAVE' ? (
        <FacultyLeavePanel
          mode="SELF_SERVICE"
          defaultFacultyId={data.facultyMember?.id}
          facultyOptions={data.allFaculty}
        />
      ) : (
        <>
          <LiveChangeAlertsPanel
            alerts={alerts}
            contextLabel="Substitutions & reschedules involving your schedule"
          />

          <TimetableGrid
            title={`${data.facultyMember?.fullName ?? 'Faculty'} — Published Teaching Schedule`}
            subtitle="Authorized sessions only"
            slots={data.timeSlots}
            entries={data.entries}
          />
        </>
      )}
    </div>
  );
}

