import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Maximize2,
  Minimize2,
  Move,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type { ConflictItem, DayOfWeek, ScheduleEntryCandidate } from '../domain/types.ts';
import {
  evaluateSlotSwap,
  getRoomAvailabilityChips,
  type BusySlotRef,
} from '../domain/gridSwapValidator.ts';
import {
  exportTimetableCsv,
  exportTimetableExcel,
  exportTimetablePdf,
} from '../services/exportService.ts';
import { ExportToolbar } from './ExportToolbar.tsx';

export interface GridSlotDef {
  slotNumber: number;
  label: string;
  startTime: string;
  endTime: string;
  isBreak: boolean;
  breakName?: string | null;
}

export interface GridEntryItem extends ScheduleEntryCandidate {
  id?: number;
  subjectCode: string;
  subjectName: string;
  subjectCategory?: string;
  facultyName: string;
  classroomCode?: string;
  laboratoryCode?: string;
  sectionName?: string;
}

export interface GridEditorOptions {
  subjects: Array<{ id: number; code: string; name: string; subjectType: string }>;
  faculty: Array<{ id: number; fullName: string }>;
  classrooms: Array<{ id: number; roomNumber: string; capacity: number }>;
  laboratories: Array<{ id: number; labCode: string; name: string; capacity: number }>;
}

export interface CrossSectionOccupancyContext {
  externalBusyFaculty: BusySlotRef[];
  externalBusyRooms: BusySlotRef[];
  externalBusyLabs: BusySlotRef[];
  facultyUnavailableSlots: Array<{ facultyId: number; dayOfWeek: DayOfWeek; slotNumber: number }>;
}

interface TimetableGridProps {
  title: string;
  subtitle: string;
  slots: GridSlotDef[];
  entries: GridEntryItem[];
  conflicts?: ConflictItem[];
  editable?: boolean;
  studentCount?: number;
  crossSectionOccupancy?: CrossSectionOccupancyContext;
  editorOptions?: GridEditorOptions;
  onChangeEntries?: (next: GridEntryItem[]) => void;
}

const DAYS: Array<{ key: DayOfWeek; label: string }> = [
  { key: 'MON', label: 'Monday' },
  { key: 'TUE', label: 'Tuesday' },
  { key: 'WED', label: 'Wednesday' },
  { key: 'THU', label: 'Thursday' },
  { key: 'FRI', label: 'Friday' },
];

export function TimetableGrid({
  title,
  subtitle,
  slots,
  entries,
  conflicts = [],
  editable = false,
  studentCount = 60,
  crossSectionOccupancy,
  editorOptions,
  onChangeEntries,
}: TimetableGridProps) {
  const [fullscreen, setFullscreen] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [hoverCell, setHoverCell] = useState<{ day: DayOfWeek; slotNumber: number } | null>(null);
  const [swapFeedback, setSwapFeedback] = useState<{
    severity: 'SAFE' | 'WARNING' | 'BLOCKED';
    reason: string;
  } | null>(null);
  const [modalTarget, setModalTarget] = useState<{
    day: DayOfWeek;
    slotNumber: number;
    entryIndex: number | null;
  } | null>(null);

  const [formState, setFormState] = useState<{
    subjectId: number;
    facultyId: number;
    roomMode: 'CLASSROOM' | 'LAB';
    classroomId: number;
    laboratoryId: number;
    entryType: 'THEORY' | 'PRACTICAL' | 'TUTORIAL';
    durationSlots: number;
  }>({
    subjectId: 0,
    facultyId: 0,
    roomMode: 'CLASSROOM',
    classroomId: 0,
    laboratoryId: 0,
    entryType: 'THEORY',
    durationSlots: 1,
  });

  const conflictSet = new Set(
    conflicts
      .filter((c) => c.dayOfWeek && c.slotNumber)
      .map((c) => `${c.dayOfWeek}:${c.slotNumber}`),
  );

  const openModal = (day: DayOfWeek, slotNumber: number, entryIndex: number | null) => {
    if (!editable || !editorOptions) return;
    const existing = entryIndex !== null ? entries[entryIndex] : null;
    if (existing?.entryType === 'FIXED_EVENT') return;

    setFormState({
      subjectId: existing?.subjectId ?? editorOptions.subjects[0]?.id ?? 0,
      facultyId: existing?.facultyId ?? editorOptions.faculty[0]?.id ?? 0,
      roomMode: existing?.laboratoryId ? 'LAB' : 'CLASSROOM',
      classroomId: existing?.classroomId ?? editorOptions.classrooms[0]?.id ?? 0,
      laboratoryId: existing?.laboratoryId ?? editorOptions.laboratories[0]?.id ?? 0,
      entryType:
        existing?.entryType === 'PRACTICAL' || existing?.entryType === 'TUTORIAL'
          ? existing.entryType
          : 'THEORY',
      durationSlots: existing?.durationSlots ?? 1,
    });
    setModalTarget({ day, slotNumber, entryIndex });
  };

  const dragEvaluation = useMemo(() => {
    if (dragIndex === null || !hoverCell) return null;
    return evaluateSlotSwap({
      entries,
      dragIndex,
      targetDay: hoverCell.day,
      targetSlot: hoverCell.slotNumber,
      studentCount,
      externalBusyFaculty: crossSectionOccupancy?.externalBusyFaculty,
      externalBusyRooms: crossSectionOccupancy?.externalBusyRooms,
      externalBusyLabs: crossSectionOccupancy?.externalBusyLabs,
      facultyUnavailableSlots: crossSectionOccupancy?.facultyUnavailableSlots,
    });
  }, [dragIndex, hoverCell, entries, studentCount, crossSectionOccupancy]);

  const modalRoomChips = useMemo(() => {
    if (!modalTarget || !editorOptions) return null;
    return getRoomAvailabilityChips({
      classrooms: editorOptions.classrooms,
      laboratories: editorOptions.laboratories,
      entries,
      excludeEntryIndex: modalTarget.entryIndex,
      targetDay: modalTarget.day,
      targetSlot: modalTarget.slotNumber,
      durationSlots: formState.durationSlots,
      studentCount,
      externalBusyRooms: crossSectionOccupancy?.externalBusyRooms,
      externalBusyLabs: crossSectionOccupancy?.externalBusyLabs,
    });
  }, [modalTarget, editorOptions, entries, formState.durationSlots, studentCount, crossSectionOccupancy]);

  const handleDropCell = (day: DayOfWeek, slotNumber: number) => {
    if (!editable || !onChangeEntries || dragIndex === null) return;
    const dragged = entries[dragIndex];
    if (!dragged || dragged.entryType === 'FIXED_EVENT') {
      setDragIndex(null);
      setHoverCell(null);
      return;
    }

    const evaluation = evaluateSlotSwap({
      entries,
      dragIndex,
      targetDay: day,
      targetSlot: slotNumber,
      studentCount,
      externalBusyFaculty: crossSectionOccupancy?.externalBusyFaculty,
      externalBusyRooms: crossSectionOccupancy?.externalBusyRooms,
      externalBusyLabs: crossSectionOccupancy?.externalBusyLabs,
      facultyUnavailableSlots: crossSectionOccupancy?.facultyUnavailableSlots,
    });

    if (evaluation.severity === 'BLOCKED') {
      setSwapFeedback({ severity: 'BLOCKED', reason: evaluation.reason });
      setDragIndex(null);
      setHoverCell(null);
      return;
    }

    const targetIdx = entries.findIndex(
      (e) =>
        e.dayOfWeek === day &&
        e.slotNumber <= slotNumber &&
        e.slotNumber + (e.durationSlots || 1) - 1 >= slotNumber,
    );

    const next = entries.map((e) => ({ ...e }));
    if (targetIdx !== -1 && targetIdx !== dragIndex) {
      const target = next[targetIdx];
      if (target.entryType === 'FIXED_EVENT') {
        setDragIndex(null);
        setHoverCell(null);
        return;
      }
      const origDay = dragged.dayOfWeek;
      const origSlot = dragged.slotNumber;
      next[dragIndex] = { ...dragged, dayOfWeek: target.dayOfWeek, slotNumber: target.slotNumber };
      next[targetIdx] = { ...target, dayOfWeek: origDay, slotNumber: origSlot };
    } else {
      next[dragIndex] = { ...dragged, dayOfWeek: day, slotNumber };
    }
    setDragIndex(null);
    setHoverCell(null);
    setSwapFeedback({
      severity: evaluation.severity,
      reason: evaluation.reason,
    });
    onChangeEntries(next);
  };

  const saveModalEntry = () => {
    if (!modalTarget || !onChangeEntries || !editorOptions) return;
    const subj = editorOptions.subjects.find((s) => s.id === formState.subjectId);
    const fac = editorOptions.faculty.find((f) => f.id === formState.facultyId);
    const room =
      formState.roomMode === 'CLASSROOM'
        ? editorOptions.classrooms.find((c) => c.id === formState.classroomId)
        : undefined;
    const lab =
      formState.roomMode === 'LAB'
        ? editorOptions.laboratories.find((l) => l.id === formState.laboratoryId)
        : undefined;

    const updated: GridEntryItem = {
      dayOfWeek: modalTarget.day,
      slotNumber: modalTarget.slotNumber,
      durationSlots: formState.durationSlots,
      subjectId: subj?.id ?? null,
      subjectCode: subj?.code ?? '',
      subjectName: subj?.name ?? '',
      facultyId: fac?.id ?? null,
      facultyName: fac?.fullName ?? '',
      classroomId: formState.roomMode === 'CLASSROOM' ? room?.id ?? null : null,
      classroomCode: formState.roomMode === 'CLASSROOM' ? room?.roomNumber ?? '' : '',
      laboratoryId: formState.roomMode === 'LAB' ? lab?.id ?? null : null,
      laboratoryCode: formState.roomMode === 'LAB' ? lab?.labCode ?? '' : '',
      entryType: formState.entryType,
      isLocked: false,
      notes: '',
    };

    const next = [...entries];
    if (modalTarget.entryIndex !== null) {
      next[modalTarget.entryIndex] = updated;
    } else {
      next.push(updated);
    }
    onChangeEntries(next);
    setModalTarget(null);
  };

  const deleteModalEntry = () => {
    if (!modalTarget || modalTarget.entryIndex === null || !onChangeEntries) return;
    const next = entries.filter((_, idx) => idx !== modalTarget.entryIndex);
    onChangeEntries(next);
    setModalTarget(null);
  };

  return (
    <div
      className={
        fullscreen
          ? 'fixed inset-0 z-50 bg-white p-6 overflow-auto flex flex-col gap-4'
          : 'bg-white border border-[#E4E7EC] rounded-lg overflow-hidden'
      }
    >
      {/* Toolbar */}
      <div className="px-4 py-3 border-b border-[#E4E7EC] flex flex-wrap items-center justify-between gap-3 bg-[#FCFCFD] no-print">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-[#142B4A] truncate">{title}</h3>
          <p className="text-xs text-[#667085] truncate">{subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <ExportToolbar
            compact
            label={`Export ${title}`}
            disabled={slots.length === 0}
            onExportPdf={() =>
              exportTimetablePdf(title, subtitle, slots, entries, conflicts)
            }
            onExportExcel={() =>
              exportTimetableExcel(title, title, subtitle, slots, entries, conflicts)
            }
            onExportCsv={() => exportTimetableCsv(title, slots, entries)}
            onPrint={() => window.print()}
          />
          <button
            type="button"
            onClick={() => setFullscreen((f) => !f)}
            aria-label={fullscreen ? 'Exit fullscreen' : 'Fullscreen timetable'}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#202A36] bg-white border border-[#D0D5DD] rounded-md hover:bg-[#F5F7FA]"
          >
            {fullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Live Drag-and-Drop Swap Warning / Confirmation Bar */}
      {editable && (dragEvaluation || swapFeedback) && (
        <div
          aria-live="polite"
          className={`px-4 py-2 border-b text-xs flex items-center justify-between gap-3 no-print ${
            (dragEvaluation ?? swapFeedback)!.severity === 'SAFE'
              ? 'bg-[#ECFDF3] border-[#ABEFC6] text-[#027A48]'
              : 'bg-[#FEF3F2] border-[#FECDCA] text-[#B42318]'
          }`}
        >
          <div className="flex items-center gap-2">
            {(dragEvaluation ?? swapFeedback)!.severity === 'SAFE' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            <span>
              <strong>
                {dragEvaluation ? 'Swap Preview:' : 'Last Swap:'}
              </strong>{' '}
              {(dragEvaluation ?? swapFeedback)!.reason}
            </span>
          </div>
          {!dragEvaluation && swapFeedback && (
            <button
              type="button"
              onClick={() => setSwapFeedback(null)}
              className="text-[11px] font-medium underline"
            >
              Dismiss
            </button>
          )}
        </div>
      )}
      {editable && !dragEvaluation && !swapFeedback && (
        <div className="px-4 py-2 border-b border-[#E4E7EC] bg-[#F8FAFC] text-[11px] text-[#475467] flex items-center gap-2 no-print">
          <Move className="w-3.5 h-3.5 text-[#355C7D]" />
          <span>
            Drag any class card onto another slot to move or swap with live cross-section clash alerts, or click a cell for inline room availability chips.
          </span>
        </div>
      )}

      {/* Grid Table */}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse min-w-[580px] table-fixed text-left">
          <thead>
            <tr className="bg-[#142B4A] text-white">
              <th className="w-[94px] px-2.5 py-2.5 text-xs font-semibold border-r border-white/15">
                Time Slot
              </th>
              {DAYS.map((d) => (
                <th
                  key={d.key}
                  className="px-2 py-2.5 text-xs font-semibold border-r border-white/15 last:border-r-0"
                >
                  {d.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E4E7EC]">
            {slots.map((slot) => {
              if (slot.isBreak) {
                return (
                  <tr key={slot.slotNumber} className="bg-[#F5F7FA]">
                    <td className="px-2.5 py-2 text-[11px] font-mono tabular-nums text-[#667085] border-r border-[#E4E7EC]">
                      {slot.label}
                    </td>
                    <td
                      colSpan={DAYS.length}
                      className="px-3 py-2 text-center text-xs font-medium text-[#667085] tracking-wide"
                    >
                      {slot.breakName || 'Scheduled Recess'}
                    </td>
                  </tr>
                );
              }

              return (
                <tr key={slot.slotNumber} className="align-top">
                  <td className="px-2.5 py-2.5 text-[11px] font-mono tabular-nums text-[#475467] bg-[#FCFCFD] border-r border-[#E4E7EC]">
                    <div className="font-semibold text-[#142B4A]">Slot {slot.slotNumber}</div>
                    <div className="leading-tight mt-0.5">{slot.label}</div>
                  </td>

                  {DAYS.map((day) => {
                    const matched = entries
                      .map((entry, idx) => ({ entry, idx }))
                      .filter(
                        ({ entry }) =>
                          entry.dayOfWeek === day.key &&
                          entry.slotNumber <= slot.slotNumber &&
                          entry.slotNumber + (entry.durationSlots || 1) - 1 >= slot.slotNumber,
                      );

                    const hasConflict = conflictSet.has(`${day.key}:${slot.slotNumber}`);
                    const isHoveredDrop =
                      editable &&
                      dragIndex !== null &&
                      hoverCell?.day === day.key &&
                      hoverCell?.slotNumber === slot.slotNumber;
                    const hoverTone = isHoveredDrop
                      ? dragEvaluation?.safe
                        ? 'ring-2 ring-inset ring-[#168C88] bg-[#F0FDF9]'
                        : 'ring-2 ring-inset ring-[#F04438] bg-[#FEF3F2]'
                      : '';

                    return (
                      <td
                        key={day.key}
                        onDragOver={
                          editable
                            ? (e) => {
                                e.preventDefault();
                                if (
                                  hoverCell?.day !== day.key ||
                                  hoverCell?.slotNumber !== slot.slotNumber
                                ) {
                                  setHoverCell({ day: day.key, slotNumber: slot.slotNumber });
                                }
                              }
                            : undefined
                        }
                        onDrop={editable ? () => handleDropCell(day.key, slot.slotNumber) : undefined}
                        className={`p-1.5 border-r border-[#E4E7EC] last:border-r-0 min-h-[84px] transition-colors ${hoverTone} ${
                          hasConflict
                            ? 'bg-[#FEF3F2]'
                            : editable
                              ? 'hover:bg-[#F8FAFC]'
                              : 'bg-white'
                        }`}
                      >
                        {matched.length === 0 ? (
                          editable ? (
                            <button
                              type="button"
                              onClick={() => openModal(day.key, slot.slotNumber, null)}
                              aria-label={`Add class on ${day.label} Slot ${slot.slotNumber}`}
                              className="w-full h-16 border border-dashed border-[#D0D5DD] rounded-md flex items-center justify-center gap-1 text-xs text-[#667085] hover:border-[#355C7D] hover:text-[#142B4A] transition-colors"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>Assign</span>
                            </button>
                          ) : (
                            <div className="h-14 flex items-center justify-center text-xs text-[#98A2B3]">
                              —
                            </div>
                          )
                        ) : (
                          <div className="space-y-1.5">
                            {matched.map(({ entry, idx }) => {
                              const isContinuation = entry.slotNumber < slot.slotNumber;
                              const isPractical = entry.entryType === 'PRACTICAL';
                              const isFixed = entry.entryType === 'FIXED_EVENT';
                              const roomLabel = entry.laboratoryCode || entry.classroomCode;

                              return (
                                <button
                                  key={`${idx}-${slot.slotNumber}`}
                                  type="button"
                                  draggable={editable && !isFixed && !isContinuation}
                                  onDragStart={() => {
                                    setDragIndex(idx);
                                    setSwapFeedback(null);
                                  }}
                                  onDragEnd={() => {
                                    setDragIndex(null);
                                    setHoverCell(null);
                                  }}
                                  onClick={() =>
                                    editable && !isFixed
                                      ? openModal(day.key, entry.slotNumber, idx)
                                      : undefined
                                  }
                                  className={`w-full text-left p-2 rounded-md border transition-colors ${
                                    hasConflict
                                      ? 'bg-white border-[#F04438]'
                                      : isFixed
                                        ? 'bg-[#F2F4F7] border-[#D0D5DD] cursor-default'
                                        : isPractical
                                          ? 'bg-[#F0FDF9] border-[#99F6E4]'
                                          : 'bg-[#F8FAFC] border-[#E4E7EC]'
                                  } ${editable && !isFixed ? 'hover:border-[#355C7D] cursor-pointer' : 'cursor-default'}`}
                                >
                                  <div className="flex items-center justify-between gap-1">
                                    <span className="text-xs font-mono font-semibold text-[#142B4A] truncate">
                                      {entry.subjectCode || 'EVENT'}
                                      {entry.sectionName ? ` · ${entry.sectionName}` : ''}
                                    </span>
                                    <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-white border border-[#E4E7EC] text-[#475467] shrink-0">
                                      {isContinuation
                                        ? 'Cont.'
                                        : isFixed
                                          ? 'Fixed'
                                          : isPractical
                                            ? 'Lab'
                                            : 'Theory'}
                                    </span>
                                  </div>
                                  <div className="text-xs font-medium text-[#202A36] truncate mt-0.5">
                                    {entry.subjectName}
                                  </div>
                                  {entry.facultyName && (
                                    <div className="text-[11px] text-[#667085] truncate mt-0.5">
                                      {entry.facultyName}
                                    </div>
                                  )}
                                  <div className="flex items-center justify-between gap-1 mt-1 text-[11px] font-mono text-[#355C7D]">
                                    <span>{roomLabel || 'Campus'}</span>
                                    {hasConflict && (
                                      <AlertTriangle className="w-3.5 h-3.5 text-[#D92D20]" />
                                    )}
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Quick-Edit Modal */}
      {modalTarget && editorOptions && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4 no-print">
          <div className="bg-white border border-[#E4E7EC] rounded-lg w-full max-w-md shadow-xl">
            <div className="px-5 py-3.5 border-b border-[#E4E7EC] flex items-center justify-between">
              <div>
                <h4 className="text-sm font-semibold text-[#142B4A]">
                  {modalTarget.entryIndex !== null ? 'Edit Timetable Session' : 'Assign Timetable Session'}
                </h4>
                <p className="text-xs text-[#667085]">
                  {modalTarget.day} · Slot {modalTarget.slotNumber}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalTarget(null)}
                aria-label="Close session editor"
                className="p-1.5 rounded-md text-[#667085] hover:bg-[#F5F7FA]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#202A36] mb-1">
                  Subject
                </label>
                <select
                  value={formState.subjectId}
                  onChange={(e) =>
                    setFormState((s) => ({ ...s, subjectId: Number(e.target.value) }))
                  }
                  className="w-full px-3 py-2 text-sm border border-[#D0D5DD] rounded-md bg-white"
                >
                  {editorOptions.subjects.map((sub) => (
                    <option key={sub.id} value={sub.id}>
                      {sub.code} — {sub.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#202A36] mb-1">
                  Assigned Faculty
                </label>
                <select
                  value={formState.facultyId}
                  onChange={(e) =>
                    setFormState((s) => ({ ...s, facultyId: Number(e.target.value) }))
                  }
                  className="w-full px-3 py-2 text-sm border border-[#D0D5DD] rounded-md bg-white"
                >
                  {editorOptions.faculty.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.fullName}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#202A36] mb-1">
                    Session Type
                  </label>
                  <select
                    value={formState.entryType}
                    onChange={(e) => {
                      const val = e.target.value as 'THEORY' | 'PRACTICAL' | 'TUTORIAL';
                      setFormState((s) => ({
                        ...s,
                        entryType: val,
                        roomMode: val === 'PRACTICAL' ? 'LAB' : 'CLASSROOM',
                        durationSlots: val === 'PRACTICAL' ? 2 : 1,
                      }));
                    }}
                    className="w-full px-3 py-2 text-sm border border-[#D0D5DD] rounded-md bg-white"
                  >
                    <option value="THEORY">Theory Lecture</option>
                    <option value="PRACTICAL">Practical Lab</option>
                    <option value="TUTORIAL">Tutorial</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#202A36] mb-1">
                    Duration (Slots)
                  </label>
                  <select
                    value={formState.durationSlots}
                    onChange={(e) =>
                      setFormState((s) => ({ ...s, durationSlots: Number(e.target.value) }))
                    }
                    className="w-full px-3 py-2 text-sm border border-[#D0D5DD] rounded-md bg-white"
                  >
                    <option value={1}>1 Hour (1 Slot)</option>
                    <option value={2}>2 Hours (2 Slots)</option>
                  </select>
                </div>
              </div>

              {formState.roomMode === 'CLASSROOM' ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="block text-xs font-medium text-[#202A36]">
                      Classroom &amp; Live Availability Chips
                    </label>
                    <span className="text-[11px] text-[#667085] font-mono tabular-nums">
                      Section size: {studentCount}
                    </span>
                  </div>
                  {modalRoomChips && (
                    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Inline classroom availability chips">
                      {modalRoomChips.classroomChips.map((chip) => {
                        const selected = formState.classroomId === chip.id;
                        const statusText = !chip.isFreeInstitutionWide
                          ? `Busy (${chip.conflictSource})`
                          : !chip.fitsCapacity
                            ? `Small (${chip.capacity})`
                            : 'Free';
                        return (
                          <button
                            key={chip.id}
                            type="button"
                            onClick={() => setFormState((s) => ({ ...s, classroomId: chip.id }))}
                            className={`px-2.5 py-1.5 rounded-md border text-[11px] font-medium flex items-center gap-1.5 transition-colors ${
                              selected
                                ? 'bg-[#142B4A] text-white border-[#142B4A]'
                                : chip.isFreeInstitutionWide && chip.fitsCapacity
                                  ? 'bg-[#ECFDF3] text-[#027A48] border-[#ABEFC6] hover:bg-[#D1FADF]'
                                  : 'bg-[#FEF3F2] text-[#B42318] border-[#FECDCA] hover:bg-[#FEE4E2]'
                            }`}
                          >
                            <span className="font-mono font-semibold">{chip.code}</span>
                            <span className="opacity-85">· Cap {chip.capacity}</span>
                            <span className="text-[10px] underline-offset-2 font-semibold">
                              [{statusText}]
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                  <select
                    aria-label="Classroom selector"
                    value={formState.classroomId}
                    onChange={(e) =>
                      setFormState((s) => ({ ...s, classroomId: Number(e.target.value) }))
                    }
                    className="w-full px-3 py-2 text-sm border border-[#D0D5DD] rounded-md bg-white"
                  >
                    {editorOptions.classrooms.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.roomNumber} (Cap: {c.capacity})
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="block text-xs font-medium text-[#202A36]">
                      Laboratory &amp; Live Availability Chips
                    </label>
                    <span className="text-[11px] text-[#667085] font-mono tabular-nums">
                      Section size: {studentCount}
                    </span>
                  </div>
                  {modalRoomChips && (
                    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Inline laboratory availability chips">
                      {modalRoomChips.laboratoryChips.map((chip) => {
                        const selected = formState.laboratoryId === chip.id;
                        const statusText = !chip.isFreeInstitutionWide
                          ? `Busy (${chip.conflictSource})`
                          : !chip.fitsCapacity
                            ? `Small (${chip.capacity})`
                            : 'Free';
                        return (
                          <button
                            key={chip.id}
                            type="button"
                            onClick={() => setFormState((s) => ({ ...s, laboratoryId: chip.id }))}
                            className={`px-2.5 py-1.5 rounded-md border text-[11px] font-medium flex items-center gap-1.5 transition-colors ${
                              selected
                                ? 'bg-[#142B4A] text-white border-[#142B4A]'
                                : chip.isFreeInstitutionWide && chip.fitsCapacity
                                  ? 'bg-[#ECFDF3] text-[#027A48] border-[#ABEFC6] hover:bg-[#D1FADF]'
                                  : 'bg-[#FEF3F2] text-[#B42318] border-[#FECDCA] hover:bg-[#FEE4E2]'
                            }`}
                          >
                            <span className="font-mono font-semibold">{chip.code}</span>
                            <span className="opacity-85">· Cap {chip.capacity}</span>
                            <span className="text-[10px] font-semibold">[{statusText}]</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                  <select
                    aria-label="Laboratory selector"
                    value={formState.laboratoryId}
                    onChange={(e) =>
                      setFormState((s) => ({ ...s, laboratoryId: Number(e.target.value) }))
                    }
                    className="w-full px-3 py-2 text-sm border border-[#D0D5DD] rounded-md bg-white"
                  >
                    {editorOptions.laboratories.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.labCode} — {l.name} (Cap: {l.capacity})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-[#E4E7EC] flex items-center justify-between gap-2 bg-[#FCFCFD]">
              {modalTarget.entryIndex !== null ? (
                <button
                  type="button"
                  onClick={deleteModalEntry}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#B42318] hover:bg-[#FEF3F2] rounded-md"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Remove</span>
                </button>
              ) : (
                <div />
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setModalTarget(null)}
                  className="px-4 py-2 text-xs font-medium text-[#202A36] border border-[#D0D5DD] rounded-md hover:bg-[#F5F7FA]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={saveModalEntry}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#142B4A] rounded-md hover:bg-[#1E3D66]"
                >
                  Apply Session
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
