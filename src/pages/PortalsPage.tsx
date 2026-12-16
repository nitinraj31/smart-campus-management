import { useEffect, useState } from 'react';
import { Globe, Lock } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { apiFetch } from '../services/api.ts';
import { TimetableGrid, type GridEntryItem, type GridSlotDef } from '../components/TimetableGrid.tsx';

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
}

export function StudentPortalPage() {
  const { session } = useAuth();
  const [sectionId, setSectionId] = useState<number>(session?.user.studentSectionId ?? 0);
  const [data, setData] = useState<StudentPortalRes | null>(null);

  useEffect(() => {
    const q = sectionId ? `?sectionId=${sectionId}` : '';
    apiFetch<StudentPortalRes>(`/api/portal/student${q}`).then(setData);
  }, [sectionId]);

  if (!data) {
    return <div className="p-6 text-xs text-[#667085]">Loading published student schedule...</div>;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 no-print">
        <div>
          <h1 className="text-xl font-bold text-[#142B4A]">
            Student Timetable Portal
          </h1>
          <p className="text-xs text-[#667085] mt-0.5">
            Displays exclusively Principal-authorized and officially published class schedules.
          </p>
        </div>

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

  useEffect(() => {
    const q = facultyId ? `?facultyId=${facultyId}` : '';
    apiFetch<FacultyPortalRes>(`/api/portal/faculty${q}`).then(setData);
  }, [facultyId]);

  if (!data) {
    return <div className="p-6 text-xs text-[#667085]">Loading published faculty schedule...</div>;
  }

  const totalAssigned = data.entries.reduce((a, e) => a + (e.durationSlots || 1), 0);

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

      <TimetableGrid
        title={`${data.facultyMember?.fullName ?? 'Faculty'} — Published Teaching Schedule`}
        subtitle="Authorized sessions only"
        slots={data.timeSlots}
        entries={data.entries}
      />
    </div>
  );
}
