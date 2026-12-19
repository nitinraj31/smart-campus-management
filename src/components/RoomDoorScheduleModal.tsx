import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import QRCode from 'qrcode';
import { ExternalLink, Printer, QrCode, X } from 'lucide-react';
import { apiFetch } from '../services/api.ts';
import type { DayOfWeek } from '../domain/types.ts';

export interface RoomDoorPayload {
  institution: {
    name: string;
    code: string;
    academicYear: string;
    term: string;
  };
  resource: {
    id: number;
    kind: 'CLASSROOM' | 'LABORATORY';
    code: string;
    title: string;
    building: string;
    floor: number;
    capacity: number;
    subType: string;
    departmentName: string;
    isShared: boolean;
  };
  timeSlots: Array<{
    slotNumber: number;
    label: string;
    startTime: string;
    endTime: string;
    isBreak: boolean;
    breakName?: string | null;
  }>;
  entries: Array<{
    id: number;
    dayOfWeek: DayOfWeek;
    slotNumber: number;
    durationSlots: number;
    sectionName: string;
    versionStatus: string;
    subjectCode: string;
    subjectName: string;
    facultyName: string;
  }>;
  activeAdjustments: Array<{
    id: number;
    adjustmentType: string;
    effectiveDate: string;
    originalDay: string;
    originalSlot: number;
    targetDay: string | null;
    targetSlot: number | null;
    sectionName: string;
    subjectCode: string;
    originalFacultyName: string;
    replacementFacultyName: string | null;
    reason: string;
  }>;
}

const DAYS: Array<{ key: DayOfWeek; label: string }> = [
  { key: 'MON', label: 'Mon' },
  { key: 'TUE', label: 'Tue' },
  { key: 'WED', label: 'Wed' },
  { key: 'THU', label: 'Thu' },
  { key: 'FRI', label: 'Fri' },
];

export function RoomDoorScheduleSheet({ data }: { data: RoomDoorPayload }) {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const doorPath = `/door/${data.resource.kind}/${data.resource.id}`;
  const fullDoorUrl =
    typeof window !== 'undefined' ? `${window.location.origin}${doorPath}` : doorPath;

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(fullDoorUrl, {
      width: 152,
      margin: 1,
      color: { dark: '#142B4A', light: '#FFFFFF' },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [fullDoorUrl]);

  const weeklyHours = data.entries.reduce(
    (sum, e) => sum + Math.max(1, e.durationSlots || 1),
    0,
  );

  return (
    <div className="bg-white border-2 border-[#142B4A] rounded-lg p-5 sm:p-6 space-y-4 print:border print:rounded-none print:p-4">
      {/* Institutional Door Placard Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-[#142B4A] pb-4">
        <div className="space-y-1">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#168C88]">
            {data.institution.name} · {data.institution.academicYear} ({data.institution.term})
          </div>
          <h2 className="text-2xl font-bold text-[#142B4A] tracking-tight">
            {data.resource.code} — {data.resource.title}
          </h2>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#475467]">
            <span>{data.resource.building}</span>
            <span>Floor {data.resource.floor}</span>
            <span className="font-mono tabular-nums font-semibold text-[#142B4A]">
              Capacity: {data.resource.capacity} {data.resource.kind === 'LABORATORY' ? 'stations' : 'seats'}
            </span>
            <span>{data.resource.departmentName}</span>
            <span className="font-mono tabular-nums font-semibold text-[#168C88]">
              {weeklyHours} hrs/week scheduled
            </span>
          </div>
        </div>

        {/* Scannable QR Code Placard */}
        <div className="flex items-center gap-3 bg-[#F5F7FA] border border-[#D0D5DD] rounded-lg p-2.5 shrink-0">
          {qrDataUrl ? (
            <img
              src={qrDataUrl}
              alt={`QR code linking to live door schedule for ${data.resource.code}`}
              className="w-24 h-24 rounded bg-white border border-[#E4E7EC]"
            />
          ) : (
            <div className="w-24 h-24 rounded bg-white border border-[#E4E7EC] flex items-center justify-center">
              <QrCode className="w-8 h-8 text-[#142B4A]" />
            </div>
          )}
          <div className="max-w-[140px] space-y-1">
            <div className="text-[11px] font-bold text-[#142B4A] uppercase tracking-wide">
              Scan for Live Status
            </div>
            <p className="text-[10px] leading-snug text-[#667085]">
              View real-time faculty substitutions, room swaps, and today&apos;s occupancy.
            </p>
            <div className="text-[9px] font-mono text-[#355C7D] break-all">
              {doorPath}
            </div>
          </div>
        </div>
      </div>

      {/* Weekly Room Grid */}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr className="bg-[#142B4A] text-white">
              <th className="p-2 text-left text-[11px] font-semibold w-28 border border-[#142B4A]">
                Time Slot
              </th>
              {DAYS.map((d) => (
                <th
                  key={d.key}
                  className="p-2 text-center text-[11px] font-semibold border border-[#142B4A] min-w-[115px]"
                >
                  {d.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.timeSlots.map((slot) => {
              if (slot.isBreak) {
                return (
                  <tr key={slot.slotNumber} className="bg-[#F5F7FA]">
                    <td className="p-1.5 border border-[#E4E7EC] font-mono text-[10px] text-[#667085] tabular-nums">
                      {slot.label}
                    </td>
                    <td
                      colSpan={5}
                      className="p-1.5 border border-[#E4E7EC] text-center text-[10px] font-semibold uppercase tracking-wider text-[#667085]"
                    >
                      {slot.breakName || 'Recess'}
                    </td>
                  </tr>
                );
              }

              return (
                <tr key={slot.slotNumber}>
                  <td className="p-2 border border-[#E4E7EC] bg-[#F9FAFB] align-top">
                    <div className="font-mono font-semibold text-[#142B4A] tabular-nums text-[11px]">
                      Slot {slot.slotNumber}
                    </div>
                    <div className="text-[10px] font-mono text-[#667085] tabular-nums">
                      {slot.label}
                    </div>
                  </td>

                  {DAYS.map((day) => {
                    const entry = data.entries.find(
                      (e) => e.dayOfWeek === day.key && e.slotNumber === slot.slotNumber,
                    );
                    const coveredByPrev = data.entries.some(
                      (e) =>
                        e.dayOfWeek === day.key &&
                        e.slotNumber < slot.slotNumber &&
                        e.slotNumber + Math.max(1, e.durationSlots || 1) > slot.slotNumber,
                    );

                    if (coveredByPrev) return null;

                    if (!entry) {
                      return (
                        <td
                          key={day.key}
                          className="p-2 border border-[#E4E7EC] text-center text-[10px] text-[#98A2B3]"
                        >
                          Available
                        </td>
                      );
                    }

                    const span = Math.max(1, entry.durationSlots || 1);
                    return (
                      <td
                        key={day.key}
                        rowSpan={span}
                        className="p-2 border border-[#E4E7EC] bg-[#F8FAFC] align-top"
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-mono font-bold text-[#142B4A]">
                            {entry.subjectCode}
                          </span>
                          <span className="px-1.5 py-0.5 text-[10px] font-mono font-semibold rounded bg-[#E0F2FE] text-[#0369A1]">
                            {entry.sectionName}
                          </span>
                        </div>
                        <div className="text-[11px] font-medium text-[#202A36] mt-0.5 leading-tight">
                          {entry.subjectName}
                        </div>
                        <div className="text-[10px] text-[#475467] mt-1">
                          {entry.facultyName}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Live Approved Adjustments Strip */}
      <div className="border-t border-[#E4E7EC] pt-3">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-[#142B4A] mb-1.5">
          Live Approved Room Overrides & Substitutions
        </div>
        {data.activeAdjustments.length === 0 ? (
          <div className="text-xs text-[#667085]">
            No temporary overrides active. All sessions follow the standard weekly matrix above.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {data.activeAdjustments.map((adj) => (
              <div
                key={adj.id}
                className="p-2.5 rounded border border-[#FEDF89] bg-[#FFFAEB] text-xs"
              >
                <div className="font-semibold text-[#142B4A]">
                  {adj.effectiveDate} · {adj.sectionName} ({adj.subjectCode})
                </div>
                <div className="text-[11px] text-[#B54708] mt-0.5">
                  {adj.adjustmentType}: {adj.replacementFacultyName || adj.originalFacultyName} ·{' '}
                  {adj.targetDay ?? adj.originalDay} Slot {adj.targetSlot ?? adj.originalSlot}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

interface RoomDoorModalProps {
  target: { kind: 'CLASSROOM' | 'LABORATORY'; id: number } | null;
  onClose: () => void;
}

export function RoomDoorModal({ target, onClose }: RoomDoorModalProps) {
  const [data, setData] = useState<RoomDoorPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!target) {
      setData(null);
      return;
    }
    let active = true;
    setLoading(true);
    setError(null);
    apiFetch<RoomDoorPayload>(`/api/public/room-door/${target.kind}/${target.id}`)
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load door schedule.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [target]);

  if (!target) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4 print:static print:bg-white print:p-0"
      role="dialog"
      aria-modal="true"
      aria-label="Printable Room Door Schedule"
    >
      <div className="bg-white border border-[#E4E7EC] rounded-lg w-full max-w-5xl max-h-[92vh] flex flex-col shadow-xl print:border-0 print:shadow-none print:max-h-none print:w-full">
        <div className="px-5 py-3.5 border-b border-[#E4E7EC] flex flex-wrap items-center justify-between gap-3 no-print">
          <div>
            <h3 className="text-sm font-semibold text-[#142B4A]">
              Printable Room Door Card & QR Live Portal
            </h3>
            <p className="text-xs text-[#667085]">
              Print and mount outside the classroom or laboratory door for instant QR access.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {data && (
              <Link
                to={`/door/${data.resource.kind}/${data.resource.id}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-[#D0D5DD] rounded-md text-[#142B4A] hover:bg-[#F5F7FA]"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Open Public QR Page</span>
              </Link>
            )}
            <button
              type="button"
              disabled={!data}
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-[#142B4A] text-white rounded-md hover:bg-[#1E3D66] disabled:opacity-50"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print Door Card</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close room door schedule modal"
              className="p-1.5 rounded-md text-[#667085] hover:bg-[#F5F7FA]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-5 overflow-y-auto print:p-0 print:overflow-visible">
          {loading && (
            <div className="py-10 text-center text-xs text-[#667085]">
              Loading live room door schedule...
            </div>
          )}
          {error && (
            <div className="p-3 rounded-md bg-[#FEF3F2] border border-[#FECDCA] text-xs text-[#B42318]">
              {error}
            </div>
          )}
          {data && <RoomDoorScheduleSheet data={data} />}
        </div>
      </div>
    </div>
  );
}
