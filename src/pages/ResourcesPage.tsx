import { useCallback, useEffect, useState } from 'react';
import { Calendar, Plus, QrCode, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { apiFetch } from '../services/api.ts';
import { RoomDoorModal } from '../components/RoomDoorScheduleModal.tsx';

interface ResourcePayload {
  departments: Array<{ id: number; code: string; name: string; building: string; headName: string }>;
  allDepartments: Array<{ id: number; code: string; name: string; building: string; headName: string }>;
  academicYears: Array<{ id: number; name: string; term: string; startDate: string; endDate: string; isActive: boolean }>;
  sections: Array<{ id: number; name: string; departmentId: number; studentCount: number; advisorName: string; batchYear: string }>;
  faculty: Array<{ id: number; employeeCode: string; fullName: string; email: string; designation: string; departmentId: number; maxWeeklyHours: number; maxDailyHours: number }>;
  subjects: Array<{ id: number; code: string; name: string; departmentId: number; semesterNumber: number; category: string; subjectType: string; lectureHoursPerWeek: number; practicalHoursPerWeek: number; credits: number }>;
  facultySubjects: Array<{ id: number; facultyId: number; subjectId: number }>;
  facultyAvailability: Array<{ id: number; facultyId: number; dayOfWeek: string; slotNumber: number; isAvailable: boolean; reason: string }>;
  classrooms: Array<{ id: number; roomNumber: string; building: string; floor: number; capacity: number; roomType: string; isShared: boolean }>;
  laboratories: Array<{ id: number; labCode: string; name: string; building: string; capacity: number; labType: string; isShared: boolean }>;
  timeSlots: Array<{ slotNumber: number; label: string; isBreak: boolean }>;
  academicCalendar: Array<{ id: number; title: string; eventType: string; eventDate: string; dayOfWeek: string | null; slotNumber: number | null; description: string }>;
}

type TabKey = 'DEPARTMENTS' | 'FACULTY' | 'SUBJECTS' | 'ROOMS' | 'CALENDAR';

export function ResourcesPage() {
  const { session } = useAuth();
  const [data, setData] = useState<ResourcePayload | null>(null);
  const [tab, setTab] = useState<TabKey>('FACULTY');
  const [selectedFacultyId, setSelectedFacultyId] = useState<number>(0);
  const [banner, setBanner] = useState<string | null>(null);
  const [modal, setModal] = useState<string | null>(null);
  const [doorTarget, setDoorTarget] = useState<{ kind: 'CLASSROOM' | 'LABORATORY'; id: number } | null>(
    null,
  );

  // Simple controlled form states
  const [deptForm, setDeptForm] = useState({ code: '', name: '', building: '', headName: '' });
  const [facForm, setFacForm] = useState({
    employeeCode: '',
    fullName: '',
    email: '',
    designation: 'Assistant Professor',
    departmentId: 0,
    maxWeeklyHours: 16,
  });
  const [subjForm, setSubjForm] = useState({
    code: '',
    name: '',
    departmentId: 0,
    semesterNumber: 3,
    category: 'CORE',
    subjectType: 'THEORY',
    lectureHoursPerWeek: 3,
    practicalHoursPerWeek: 0,
    credits: 3,
  });
  const [roomForm, setRoomForm] = useState({
    roomNumber: '',
    building: 'Academic Block A',
    capacity: 64,
    roomType: 'LECTURE_HALL',
    isShared: false,
  });
  const [assignForm, setAssignForm] = useState({ facultyId: 0, subjectId: 0 });
  const [secForm, setSecForm] = useState({ name: '', departmentId: 0, semesterNumber: 3, studentCount: 60, advisorName: '' });

  const load = useCallback(async () => {
    const res = await apiFetch<ResourcePayload>('/api/resources');
    setData(res);
    if (res.faculty[0]) setSelectedFacultyId((p) => p || res.faculty[0].id);
    if (res.departments[0]) {
      const defDept = res.departments[0].id;
      setFacForm((f) => ({ ...f, departmentId: f.departmentId || defDept }));
      setSubjForm((s) => ({ ...s, departmentId: s.departmentId || defDept }));
      setSecForm((s) => ({ ...s, departmentId: s.departmentId || defDept }));
    }
    if (res.faculty[0] && res.subjects[0]) {
      setAssignForm((a) => ({
        facultyId: a.facultyId || res.faculty[0].id,
        subjectId: a.subjectId || res.subjects[0].id,
      }));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const role = session!.user.roleCode;
  const canManageInst = ['INSTITUTE_COORDINATOR', 'ACADEMIC_DEAN', 'PRINCIPAL'].includes(role);
  const canManageDept = ['DEPT_COORDINATOR', 'INSTITUTE_COORDINATOR', 'HOD', 'PRINCIPAL'].includes(role);

  const toggleAvailability = async (day: string, slotNumber: number, currentlyAvailable: boolean) => {
    if (!selectedFacultyId) return;
    await apiFetch(`/api/faculty/${selectedFacultyId}/availability`, {
      method: 'POST',
      body: JSON.stringify({
        dayOfWeek: day,
        slotNumber,
        isAvailable: !currentlyAvailable,
        reason: currentlyAvailable ? 'Blocked by coordinator' : '',
      }),
    });
    await load();
  };

  const submitDept = async () => {
    await apiFetch('/api/departments', { method: 'POST', body: JSON.stringify(deptForm) });
    setModal(null);
    setDeptForm({ code: '', name: '', building: '', headName: '' });
    setBanner('Department added.');
    await load();
  };

  const submitFaculty = async () => {
    await apiFetch('/api/faculty', { method: 'POST', body: JSON.stringify(facForm) });
    setModal(null);
    setFacForm({ employeeCode: '', fullName: '', email: '', designation: 'Assistant Professor', departmentId: facForm.departmentId, maxWeeklyHours: 16 });
    setBanner('Faculty member registered.');
    await load();
  };

  const submitSubject = async () => {
    await apiFetch('/api/subjects', { method: 'POST', body: JSON.stringify(subjForm) });
    setModal(null);
    setSubjForm({ ...subjForm, code: '', name: '' });
    setBanner('Subject added to curriculum.');
    await load();
  };

  const submitRoom = async () => {
    await apiFetch('/api/classrooms', { method: 'POST', body: JSON.stringify(roomForm) });
    setModal(null);
    setRoomForm({ ...roomForm, roomNumber: '' });
    setBanner('Classroom registered.');
    await load();
  };

  const submitSection = async () => {
    await apiFetch('/api/sections', { method: 'POST', body: JSON.stringify(secForm) });
    setModal(null);
    setSecForm({ ...secForm, name: '' });
    setBanner('Academic section created.');
    await load();
  };

  const submitAssignment = async () => {
    await apiFetch('/api/faculty-subjects', { method: 'POST', body: JSON.stringify(assignForm) });
    setBanner('Faculty allocated to subject.');
    await load();
  };

  if (!data) {
    return <div className="p-6 text-xs text-[#667085]">Loading academic resources...</div>;
  }

  const teachingSlots = data.timeSlots.filter((s) => !s.isBreak);
  const days = ['MON', 'TUE', 'WED', 'THU', 'FRI'];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 no-print">
        <div>
          <h1 className="text-xl font-bold text-[#142B4A]">
            Institutional & Department Academic Resources
          </h1>
          <p className="text-xs text-[#667085] mt-0.5">
            Configure departments, academic sessions, sections, faculty availability matrices, subjects, classrooms, and laboratories.
          </p>
        </div>
      </div>

      {banner && (
        <div className="p-3 rounded-md bg-[#ECFDF3] border border-[#ABEFC6] text-xs text-[#027A48] flex justify-between no-print">
          <span>{banner}</span>
          <button type="button" onClick={() => setBanner(null)}>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1 p-1 bg-white border border-[#E4E7EC] rounded-lg w-fit no-print">
        {(
          [
            ['FACULTY', 'Faculty & Availability'],
            ['SUBJECTS', 'Subjects & Allocation'],
            ['ROOMS', 'Classrooms & Labs'],
            ['DEPARTMENTS', 'Departments & Sections'],
            ['CALENDAR', 'Sessions & Calendar'],
          ] as Array<[TabKey, string]>
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors ${
              tab === k ? 'bg-[#142B4A] text-white' : 'text-[#667085] hover:text-[#202A36]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* FACULTY & AVAILABILITY */}
      {tab === 'FACULTY' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6 bg-white border border-[#E4E7EC] rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E4E7EC] flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#142B4A]">Faculty Directory</h2>
              {canManageDept && (
                <button
                  type="button"
                  onClick={() => setModal('FACULTY')}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-[#142B4A] text-white rounded-md"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Faculty</span>
                </button>
              )}
            </div>
            <div className="divide-y divide-[#E4E7EC] max-h-[500px] overflow-y-auto">
              {data.faculty.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setSelectedFacultyId(f.id)}
                  className={`w-full text-left px-4 py-3 flex items-center justify-between ${
                    selectedFacultyId === f.id ? 'bg-[#F0F9FF]' : 'hover:bg-[#F9FAFB]'
                  }`}
                >
                  <div>
                    <div className="text-xs font-semibold text-[#142B4A]">{f.fullName}</div>
                    <div className="text-[11px] text-[#667085]">
                      {f.employeeCode} · {f.designation}
                    </div>
                  </div>
                  <div className="text-xs font-mono tabular-nums text-[#355C7D]">
                    Max {f.maxWeeklyHours} hrs/wk
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div className="lg:col-span-6 bg-white border border-[#E4E7EC] rounded-lg p-4 space-y-3">
            <div>
              <h2 className="text-sm font-semibold text-[#142B4A]">
                Faculty Slot Availability Matrix
              </h2>
              <p className="text-xs text-[#667085]">
                Click any slot to mark unavailable/available for constraint scheduling.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-[#F9FAFB] border-b border-[#E4E7EC]">
                    <th className="p-2 text-left text-[#667085]">Slot</th>
                    {days.map((d) => (
                      <th key={d} className="p-2 text-center text-[#142B4A] font-semibold">
                        {d}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E7EC]">
                  {teachingSlots.map((slot) => (
                    <tr key={slot.slotNumber}>
                      <td className="p-2 font-mono text-[11px] text-[#475467] whitespace-nowrap">
                        S{slot.slotNumber} ({slot.label})
                      </td>
                      {days.map((day) => {
                        const blocked = data.facultyAvailability.find(
                          (a) =>
                            a.facultyId === selectedFacultyId &&
                            a.dayOfWeek === day &&
                            a.slotNumber === slot.slotNumber &&
                            !a.isAvailable,
                        );
                        const isAvail = !blocked;
                        return (
                          <td key={day} className="p-1.5 text-center">
                            <button
                              type="button"
                              onClick={() => void toggleAvailability(day, slot.slotNumber, isAvail)}
                              className={`w-full py-1.5 rounded text-[11px] font-medium border ${
                                isAvail
                                  ? 'bg-[#ECFDF3] border-[#ABEFC6] text-[#027A48]'
                                  : 'bg-[#FEF3F2] border-[#FECDCA] text-[#B42318]'
                              }`}
                            >
                              {isAvail ? 'Avail' : 'Blocked'}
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
        </div>
      )}

      {/* SUBJECTS & FACULTY ALLOCATION */}
      {tab === 'SUBJECTS' && (
        <div className="space-y-5">
          {canManageDept && (
            <div className="bg-white border border-[#E4E7EC] rounded-lg p-4 flex flex-wrap items-end gap-3">
              <div>
                <label className="block text-xs font-medium text-[#202A36] mb-1">Faculty</label>
                <select
                  value={assignForm.facultyId}
                  onChange={(e) => setAssignForm((a) => ({ ...a, facultyId: Number(e.target.value) }))}
                  className="px-3 py-2 text-xs border border-[#D0D5DD] rounded-md bg-white"
                >
                  {data.faculty.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.fullName}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#202A36] mb-1">Subject</label>
                <select
                  value={assignForm.subjectId}
                  onChange={(e) => setAssignForm((a) => ({ ...a, subjectId: Number(e.target.value) }))}
                  className="px-3 py-2 text-xs border border-[#D0D5DD] rounded-md bg-white"
                >
                  {data.subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.code} — {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                onClick={() => void submitAssignment()}
                className="px-4 py-2 text-xs font-semibold bg-[#168C88] text-white rounded-md"
              >
                Assign Faculty to Subject
              </button>
              <button
                type="button"
                onClick={() => setModal('SUBJECT')}
                className="ml-auto inline-flex items-center gap-1 px-3.5 py-2 text-xs font-semibold bg-[#142B4A] text-white rounded-md"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Subject</span>
              </button>
            </div>
          )}

          <div className="bg-white border border-[#E4E7EC] rounded-lg overflow-hidden">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F9FAFB] border-b border-[#E4E7EC] text-[11px] font-semibold text-[#667085] uppercase">
                  <th className="px-4 py-2.5">Code</th>
                  <th className="px-4 py-2.5">Subject Name</th>
                  <th className="px-4 py-2.5">Sem</th>
                  <th className="px-4 py-2.5">Category</th>
                  <th className="px-4 py-2.5">Theory / Lab Hrs</th>
                  <th className="px-4 py-2.5">Assigned Faculty</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E7EC]">
                {data.subjects.map((s) => {
                  const mapped = data.facultySubjects
                    .filter((fs) => fs.subjectId === s.id)
                    .map((fs) => data.faculty.find((f) => f.id === fs.facultyId)?.fullName)
                    .filter(Boolean);
                  return (
                    <tr key={s.id}>
                      <td className="px-4 py-3 font-mono font-semibold text-[#142B4A]">{s.code}</td>
                      <td className="px-4 py-3 font-medium text-[#202A36]">{s.name}</td>
                      <td className="px-4 py-3 font-mono tabular-nums">Sem {s.semesterNumber}</td>
                      <td className="px-4 py-3">{s.category}</td>
                      <td className="px-4 py-3 font-mono tabular-nums">
                        {s.lectureHoursPerWeek}L + {s.practicalHoursPerWeek}P
                      </td>
                      <td className="px-4 py-3 text-[#355C7D]">
                        {mapped.length > 0 ? mapped.join(', ') : 'Unassigned'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* CLASSROOMS & LABS */}
      {tab === 'ROOMS' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 no-print">
          <div className="bg-white border border-[#E4E7EC] rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E4E7EC] flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#142B4A]">Classrooms</h2>
              {canManageDept && (
                <button
                  type="button"
                  onClick={() => setModal('ROOM')}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-[#142B4A] text-white rounded-md"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Room</span>
                </button>
              )}
            </div>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F9FAFB] border-b border-[#E4E7EC] text-[11px] font-semibold text-[#667085] uppercase">
                  <th className="px-4 py-2.5">Room</th>
                  <th className="px-4 py-2.5">Building</th>
                  <th className="px-4 py-2.5">Capacity</th>
                  <th className="px-4 py-2.5">Scope</th>
                  <th className="px-4 py-2.5 text-right">Door Card</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E7EC]">
                {data.classrooms.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-3 font-mono font-semibold text-[#142B4A]">{r.roomNumber}</td>
                    <td className="px-4 py-3">{r.building}</td>
                    <td className="px-4 py-3 font-mono tabular-nums">{r.capacity} seats</td>
                    <td className="px-4 py-3">{r.isShared ? 'Shared Institutional' : 'Departmental'}</td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => setDoorTarget({ kind: 'CLASSROOM', id: r.id })}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium border border-[#D0D5DD] rounded text-[#142B4A] hover:bg-[#F5F7FA]"
                      >
                        <QrCode className="w-3 h-3" />
                        <span>Door QR</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="bg-white border border-[#E4E7EC] rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E4E7EC]">
              <h2 className="text-sm font-semibold text-[#142B4A]">Laboratories</h2>
            </div>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F9FAFB] border-b border-[#E4E7EC] text-[11px] font-semibold text-[#667085] uppercase">
                  <th className="px-4 py-2.5">Code</th>
                  <th className="px-4 py-2.5">Laboratory</th>
                  <th className="px-4 py-2.5">Capacity</th>
                  <th className="px-4 py-2.5">Type</th>
                  <th className="px-4 py-2.5 text-right">Door Card</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E7EC]">
                {data.laboratories.map((l) => (
                  <tr key={l.id}>
                    <td className="px-4 py-3 font-mono font-semibold text-[#168C88]">{l.labCode}</td>
                    <td className="px-4 py-3">{l.name}</td>
                    <td className="px-4 py-3 font-mono tabular-nums">{l.capacity} stations</td>
                    <td className="px-4 py-3">{l.labType}</td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => setDoorTarget({ kind: 'LABORATORY', id: l.id })}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium border border-[#D0D5DD] rounded text-[#142B4A] hover:bg-[#F5F7FA]"
                      >
                        <QrCode className="w-3 h-3" />
                        <span>Door QR</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* DEPARTMENTS & SECTIONS */}
      {tab === 'DEPARTMENTS' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white border border-[#E4E7EC] rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E4E7EC] flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#142B4A]">Academic Departments</h2>
              {canManageInst && (
                <button
                  type="button"
                  onClick={() => setModal('DEPT')}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-[#142B4A] text-white rounded-md"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Department</span>
                </button>
              )}
            </div>
            <div className="divide-y divide-[#E4E7EC] text-xs">
              {data.allDepartments.map((d) => (
                <div key={d.id} className="p-4 flex items-center justify-between">
                  <div>
                    <div className="font-semibold text-[#142B4A]">
                      {d.code} — {d.name}
                    </div>
                    <div className="text-[#667085] mt-0.5">
                      {d.building} · Head: {d.headName}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white border border-[#E4E7EC] rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E4E7EC] flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#142B4A]">Active Student Sections</h2>
              {canManageDept && (
                <button
                  type="button"
                  onClick={() => setModal('SECTION')}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-[#142B4A] text-white rounded-md"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Section</span>
                </button>
              )}
            </div>
            <div className="divide-y divide-[#E4E7EC] text-xs">
              {data.sections.map((s) => (
                <div key={s.id} className="p-4 flex items-center justify-between">
                  <div>
                    <div className="font-semibold text-[#142B4A]">{s.name}</div>
                    <div className="text-[#667085] mt-0.5">
                      Advisor: {s.advisorName} · Batch {s.batchYear}
                    </div>
                  </div>
                  <div className="font-mono tabular-nums text-[#355C7D]">
                    {s.studentCount} students
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* CALENDAR & SESSIONS */}
      {tab === 'CALENDAR' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white border border-[#E4E7EC] rounded-lg p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#142B4A]" />
              <h2 className="text-sm font-semibold text-[#142B4A]">Academic Sessions</h2>
            </div>
            {data.academicYears.map((y) => (
              <div
                key={y.id}
                className="p-3.5 rounded-md border border-[#E4E7EC] flex items-center justify-between text-xs"
              >
                <div>
                  <div className="font-semibold text-[#142B4A]">
                    {y.name} · {y.term}
                  </div>
                  <div className="text-[#667085] font-mono tabular-nums mt-0.5">
                    {y.startDate} to {y.endDate}
                  </div>
                </div>
                <span className="px-2 py-1 rounded bg-[#ECFDF3] text-[#027A48] font-medium">
                  {y.isActive ? 'Active Session' : 'Archived'}
                </span>
              </div>
            ))}
          </div>

          <div className="bg-white border border-[#E4E7EC] rounded-lg p-4 space-y-3">
            <h2 className="text-sm font-semibold text-[#142B4A]">
              Institutional Calendar & Fixed Activities
            </h2>
            <div className="divide-y divide-[#E4E7EC] text-xs">
              {data.academicCalendar.map((ev) => (
                <div key={ev.id} className="py-3">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[#142B4A]">{ev.title}</span>
                    <span className="font-mono text-[11px] text-[#355C7D]">
                      {ev.eventType} · {ev.eventDate}
                    </span>
                  </div>
                  <p className="text-[#667085] mt-1">{ev.description}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Modals */}
      {modal && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E4E7EC] rounded-lg w-full max-w-md p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-[#E4E7EC] pb-3">
              <h3 className="text-sm font-semibold text-[#142B4A]">
                {modal === 'DEPT'
                  ? 'Add Department'
                  : modal === 'FACULTY'
                    ? 'Register Faculty Member'
                    : modal === 'SUBJECT'
                      ? 'Add Curriculum Subject'
                      : modal === 'SECTION'
                        ? 'Add Academic Section'
                        : 'Add Classroom'}
              </h3>
              <button type="button" onClick={() => setModal(null)}>
                <X className="w-4 h-4 text-[#667085]" />
              </button>
            </div>

            {modal === 'DEPT' && (
              <div className="space-y-3 text-xs">
                <input placeholder="Department Code (e.g. AI)" value={deptForm.code} onChange={(e) => setDeptForm({ ...deptForm, code: e.target.value })} className="w-full px-3 py-2 border border-[#D0D5DD] rounded-md" />
                <input placeholder="Department Name" value={deptForm.name} onChange={(e) => setDeptForm({ ...deptForm, name: e.target.value })} className="w-full px-3 py-2 border border-[#D0D5DD] rounded-md" />
                <input placeholder="Academic Building" value={deptForm.building} onChange={(e) => setDeptForm({ ...deptForm, building: e.target.value })} className="w-full px-3 py-2 border border-[#D0D5DD] rounded-md" />
                <input placeholder="HOD Full Name" value={deptForm.headName} onChange={(e) => setDeptForm({ ...deptForm, headName: e.target.value })} className="w-full px-3 py-2 border border-[#D0D5DD] rounded-md" />
                <button type="button" onClick={() => void submitDept()} className="w-full py-2 bg-[#142B4A] text-white font-semibold rounded-md">Save Department</button>
              </div>
            )}

            {modal === 'FACULTY' && (
              <div className="space-y-3 text-xs">
                <input placeholder="Employee Code (e.g. FAC-CSE-109)" value={facForm.employeeCode} onChange={(e) => setFacForm({ ...facForm, employeeCode: e.target.value })} className="w-full px-3 py-2 border border-[#D0D5DD] rounded-md" />
                <input placeholder="Full Name" value={facForm.fullName} onChange={(e) => setFacForm({ ...facForm, fullName: e.target.value })} className="w-full px-3 py-2 border border-[#D0D5DD] rounded-md" />
                <input placeholder="Institutional Email" value={facForm.email} onChange={(e) => setFacForm({ ...facForm, email: e.target.value })} className="w-full px-3 py-2 border border-[#D0D5DD] rounded-md" />
                <input type="number" placeholder="Max Weekly Hours" value={facForm.maxWeeklyHours} onChange={(e) => setFacForm({ ...facForm, maxWeeklyHours: Number(e.target.value) })} className="w-full px-3 py-2 border border-[#D0D5DD] rounded-md" />
                <button type="button" onClick={() => void submitFaculty()} className="w-full py-2 bg-[#142B4A] text-white font-semibold rounded-md">Save Faculty</button>
              </div>
            )}

            {modal === 'SUBJECT' && (
              <div className="space-y-3 text-xs">
                <input placeholder="Subject Code (e.g. CS308)" value={subjForm.code} onChange={(e) => setSubjForm({ ...subjForm, code: e.target.value })} className="w-full px-3 py-2 border border-[#D0D5DD] rounded-md" />
                <input placeholder="Subject Title" value={subjForm.name} onChange={(e) => setSubjForm({ ...subjForm, name: e.target.value })} className="w-full px-3 py-2 border border-[#D0D5DD] rounded-md" />
                <div className="grid grid-cols-2 gap-2">
                  <input type="number" placeholder="Theory Hrs/Wk" value={subjForm.lectureHoursPerWeek} onChange={(e) => setSubjForm({ ...subjForm, lectureHoursPerWeek: Number(e.target.value) })} className="w-full px-3 py-2 border border-[#D0D5DD] rounded-md" />
                  <input type="number" placeholder="Practical Hrs/Wk" value={subjForm.practicalHoursPerWeek} onChange={(e) => setSubjForm({ ...subjForm, practicalHoursPerWeek: Number(e.target.value) })} className="w-full px-3 py-2 border border-[#D0D5DD] rounded-md" />
                </div>
                <button type="button" onClick={() => void submitSubject()} className="w-full py-2 bg-[#142B4A] text-white font-semibold rounded-md">Save Subject</button>
              </div>
            )}

            {modal === 'SECTION' && (
              <div className="space-y-3 text-xs">
                <input placeholder="Section Name (e.g. CSE-3C)" value={secForm.name} onChange={(e) => setSecForm({ ...secForm, name: e.target.value })} className="w-full px-3 py-2 border border-[#D0D5DD] rounded-md" />
                <input type="number" placeholder="Student Capacity" value={secForm.studentCount} onChange={(e) => setSecForm({ ...secForm, studentCount: Number(e.target.value) })} className="w-full px-3 py-2 border border-[#D0D5DD] rounded-md" />
                <input placeholder="Faculty Advisor Name" value={secForm.advisorName} onChange={(e) => setSecForm({ ...secForm, advisorName: e.target.value })} className="w-full px-3 py-2 border border-[#D0D5DD] rounded-md" />
                <button type="button" onClick={() => void submitSection()} className="w-full py-2 bg-[#142B4A] text-white font-semibold rounded-md">Save Section</button>
              </div>
            )}

            {modal === 'ROOM' && (
              <div className="space-y-3 text-xs">
                <input placeholder="Room Number (e.g. A-205)" value={roomForm.roomNumber} onChange={(e) => setRoomForm({ ...roomForm, roomNumber: e.target.value })} className="w-full px-3 py-2 border border-[#D0D5DD] rounded-md" />
                <input placeholder="Building" value={roomForm.building} onChange={(e) => setRoomForm({ ...roomForm, building: e.target.value })} className="w-full px-3 py-2 border border-[#D0D5DD] rounded-md" />
                <input type="number" placeholder="Seating Capacity" value={roomForm.capacity} onChange={(e) => setRoomForm({ ...roomForm, capacity: Number(e.target.value) })} className="w-full px-3 py-2 border border-[#D0D5DD] rounded-md" />
                <button type="button" onClick={() => void submitRoom()} className="w-full py-2 bg-[#142B4A] text-white font-semibold rounded-md">Save Classroom</button>
              </div>
            )}
          </div>
        </div>
      )}

      <RoomDoorModal target={doorTarget} onClose={() => setDoorTarget(null)} />
    </div>
  );
}
