import { useEffect, useState } from 'react';
import { QrCode } from 'lucide-react';
import { apiFetch } from '../services/api.ts';
import { TimetableGrid, type GridEntryItem, type GridSlotDef } from '../components/TimetableGrid.tsx';
import { RoomDoorModal } from '../components/RoomDoorScheduleModal.tsx';

type ViewMode = 'SECTION' | 'DEPARTMENT' | 'SEMESTER' | 'FACULTY' | 'CLASSROOM' | 'LABORATORY';

interface ExplorerResources {
  departments: Array<{ id: number; code: string; name: string }>;
  semesters: Array<{ id: number; number: number; name: string }>;
  sections: Array<{ id: number; name: string }>;
  allFaculty: Array<{ id: number; fullName: string }>;
  classrooms: Array<{ id: number; roomNumber: string; building: string }>;
  laboratories: Array<{ id: number; labCode: string; name: string }>;
}

export function MultiViewExplorerPage() {
  const [mode, setMode] = useState<ViewMode>('SECTION');
  const [targetId, setTargetId] = useState<number>(0);
  const [publishedOnly, setPublishedOnly] = useState(false);
  const [resources, setResources] = useState<ExplorerResources | null>(null);
  const [slots, setSlots] = useState<GridSlotDef[]>([]);
  const [entries, setEntries] = useState<GridEntryItem[]>([]);
  const [doorTarget, setDoorTarget] = useState<{ kind: 'CLASSROOM' | 'LABORATORY'; id: number } | null>(
    null,
  );

  useEffect(() => {
    apiFetch<ExplorerResources>('/api/resources').then((r) => {
      setResources(r);
      if (r.sections[0]) setTargetId(r.sections[0].id);
    });
  }, []);

  useEffect(() => {
    if (!resources) return;
    apiFetch<{ timeSlots: GridSlotDef[]; entries: GridEntryItem[] }>(
      `/api/views/grid?mode=${mode}&targetId=${targetId}&publishedOnly=${publishedOnly}`,
    ).then((d) => {
      setSlots(d.timeSlots);
      setEntries(d.entries);
    });
  }, [mode, targetId, publishedOnly, resources]);

  const handleModeChange = (nextMode: ViewMode) => {
    setMode(nextMode);
    if (!resources) return;
    if (nextMode === 'SECTION') setTargetId(resources.sections[0]?.id ?? 0);
    if (nextMode === 'DEPARTMENT') setTargetId(resources.departments[0]?.id ?? 0);
    if (nextMode === 'SEMESTER') setTargetId(3);
    if (nextMode === 'FACULTY') setTargetId(resources.allFaculty[0]?.id ?? 0);
    if (nextMode === 'CLASSROOM') setTargetId(resources.classrooms[0]?.id ?? 0);
    if (nextMode === 'LABORATORY') setTargetId(resources.laboratories[0]?.id ?? 0);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 no-print">
        <div>
          <h1 className="text-xl font-bold text-[#142B4A]">
            Multi-Perspective Schedule Views
          </h1>
          <p className="text-xs text-[#667085] mt-0.5">
            Inspect active institutional timetables across department, semester, section, faculty, classroom, and laboratory dimensions.
          </p>
        </div>

        <label className="inline-flex items-center gap-2 text-xs font-medium text-[#202A36] bg-white border border-[#D0D5DD] px-3 py-2 rounded-md cursor-pointer">
          <input
            type="checkbox"
            checked={publishedOnly}
            onChange={(e) => setPublishedOnly(e.target.checked)}
          />
          <span>Published Schedules Only</span>
        </label>
      </div>

      <div className="bg-white border border-[#E4E7EC] rounded-lg p-3 flex flex-wrap items-center justify-between gap-3 no-print">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F5F7FA] rounded-md">
          {(
            [
              ['SECTION', 'Section-wise'],
              ['DEPARTMENT', 'Department-wise'],
              ['SEMESTER', 'Semester-wise'],
              ['FACULTY', 'Faculty-wise'],
              ['CLASSROOM', 'Classroom-wise'],
              ['LABORATORY', 'Laboratory-wise'],
            ] as Array<[ViewMode, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => handleModeChange(key)}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                mode === key
                  ? 'bg-white text-[#142B4A] shadow-sm border border-[#E4E7EC]'
                  : 'text-[#667085] hover:text-[#202A36]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {resources && (
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter perspective target"
              value={targetId}
              onChange={(e) => setTargetId(Number(e.target.value))}
              className="px-3 py-2 text-xs font-medium border border-[#D0D5DD] rounded-md bg-white min-w-[220px]"
            >
              {mode === 'SECTION' &&
                resources.sections.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              {mode === 'DEPARTMENT' &&
                resources.departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.code} — {d.name}
                  </option>
                ))}
              {mode === 'SEMESTER' &&
                [3, 5].map((num) => (
                  <option key={num} value={num}>
                    Semester {num}
                  </option>
                ))}
              {mode === 'FACULTY' &&
                resources.allFaculty.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.fullName}
                  </option>
                ))}
              {mode === 'CLASSROOM' &&
                resources.classrooms.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.roomNumber} · {c.building}
                  </option>
                ))}
              {mode === 'LABORATORY' &&
                resources.laboratories.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.labCode} — {l.name}
                  </option>
                ))}
            </select>

            {(mode === 'CLASSROOM' || mode === 'LABORATORY') && targetId > 0 && (
              <button
                type="button"
                onClick={() => setDoorTarget({ kind: mode, id: targetId })}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-[#142B4A] text-white rounded-md hover:bg-[#1E3D66]"
              >
                <QrCode className="w-3.5 h-3.5" />
                <span>Print Door Card (QR)</span>
              </button>
            )}
          </div>
        )}
      </div>

      <div className={doorTarget ? 'no-print' : ''}>
        <TimetableGrid
          title={`${mode.charAt(0) + mode.slice(1).toLowerCase()} Timetable Matrix`}
          subtitle={publishedOnly ? 'Showing finally published timetables only' : 'Showing latest active departmental versions'}
          slots={slots}
          entries={entries}
        />
      </div>

      <RoomDoorModal target={doorTarget} onClose={() => setDoorTarget(null)} />
    </div>
  );
}
