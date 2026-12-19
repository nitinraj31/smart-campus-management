import { useCallback, useEffect, useState } from 'react';
import {
  Building2,
  CalendarCheck,
  CheckCircle2,
  QrCode,
  Search,
  X,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { apiFetch } from '../services/api.ts';
import type {
  BookingStatus,
  BookingType,
  LiveRoomAvailabilityItem,
} from '../domain/roomFinder.ts';
import { ExportToolbar } from '../components/ExportToolbar.tsx';
import { RoomDoorModal } from '../components/RoomDoorScheduleModal.tsx';
import { exportRoomFinderCsv, exportRoomFinderPdf } from '../services/exportService.ts';

interface BookingRow {
  id: number;
  resourceKind: 'CLASSROOM' | 'LABORATORY';
  resourceCode: string;
  resourceName: string;
  capacity: number;
  bookingDate: string;
  dayOfWeek: string;
  slotNumber: number;
  durationSlots: number;
  purposeTitle: string;
  bookingType: BookingType;
  expectedAttendees: number;
  status: BookingStatus;
  requestedByName: string;
  reviewedByName: string | null;
}

interface RoomFinderResponse {
  query: {
    date: string;
    dayOfWeek: string;
    slotNumber: number;
    durationSlots: number;
    isWeekend: boolean;
  };
  buildings: string[];
  timeSlots: Array<{ slotNumber: number; label: string; isBreak: boolean }>;
  summary: {
    totalMatching: number;
    freeCount: number;
    occupiedCount: number;
    pendingBookingsCount: number;
  };
  rooms: LiveRoomAvailabilityItem[];
  bookings: BookingRow[];
}

function getDefaultDateIso(): string {
  const d = new Date();
  const day = d.getUTCDay();
  const addDays = day === 5 ? 3 : day === 6 ? 2 : day === 0 ? 1 : 1;
  return new Date(d.getTime() + addDays * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export function RoomFinderPage() {
  const { session } = useAuth();
  const user = session!.user;
  const canReview = ['DEPT_COORDINATOR', 'INSTITUTE_COORDINATOR', 'HOD', 'ACADEMIC_DEAN', 'PRINCIPAL'].includes(
    user.roleCode,
  );
  const canBook = user.roleCode !== 'STUDENT';

  const [date, setDate] = useState<string>(getDefaultDateIso);
  const [slotNumber, setSlotNumber] = useState<number>(2);
  const [durationSlots, setDurationSlots] = useState<number>(1);
  const [kindFilter, setKindFilter] = useState<'ALL' | 'CLASSROOM' | 'LABORATORY'>('ALL');
  const [buildingFilter, setBuildingFilter] = useState<string>('ALL');
  const [minCapacity, setMinCapacity] = useState<number>(0);
  const [freeOnly, setFreeOnly] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');

  const [data, setData] = useState<RoomFinderResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [bookingRoom, setBookingRoom] = useState<LiveRoomAvailabilityItem | null>(null);
  const [purposeTitle, setPurposeTitle] = useState('');
  const [bookingType, setBookingType] = useState<BookingType>('EXTRA_LECTURE');
  const [expectedAttendees, setExpectedAttendees] = useState(40);
  const [bookingNotes, setBookingNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [doorTarget, setDoorTarget] = useState<{ kind: 'CLASSROOM' | 'LABORATORY'; id: number } | null>(
    null,
  );

  const loadAvailability = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        date,
        slotNumber: String(slotNumber),
        durationSlots: String(durationSlots),
        kind: kindFilter,
        building: buildingFilter,
        minCapacity: String(minCapacity || 0),
        freeOnly: String(freeOnly),
        q: searchQuery,
      });
      const res = await apiFetch<RoomFinderResponse>(`/api/room-finder?${qs.toString()}`);
      setData(res);
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to fetch room availability.',
      });
    } finally {
      setLoading(false);
    }
  }, [date, slotNumber, durationSlots, kindFilter, buildingFilter, minCapacity, freeOnly, searchQuery]);

  useEffect(() => {
    void loadAvailability();
  }, [loadAvailability]);

  const handleConfirmBooking = async () => {
    if (!bookingRoom || !purposeTitle.trim()) {
      setBanner({ type: 'err', text: 'Booking purpose title is required.' });
      return;
    }
    setSubmitting(true);
    setBanner(null);
    try {
      await apiFetch('/api/room-bookings', {
        method: 'POST',
        body: JSON.stringify({
          resourceKind: bookingRoom.kind,
          resourceId: bookingRoom.id,
          bookingDate: date,
          dayOfWeek: data?.query.dayOfWeek,
          slotNumber,
          durationSlots,
          purposeTitle: purposeTitle.trim(),
          bookingType,
          expectedAttendees,
          notes: bookingNotes.trim(),
          approveImmediately: canReview,
        }),
      });
      setBookingRoom(null);
      setPurposeTitle('');
      setBookingNotes('');
      setBanner({
        type: 'ok',
        text: canReview
          ? `Booked ${bookingRoom.code} for "${purposeTitle.trim()}" on ${date} (Slot ${slotNumber}).`
          : `Requested hold for ${bookingRoom.code} — awaiting coordinator approval.`,
      });
      await loadAvailability();
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Booking failed.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleBookingDecision = async (bookingId: number, action: 'APPROVE' | 'REJECT' | 'CANCEL') => {
    try {
      await apiFetch(`/api/room-bookings/${bookingId}/decision`, {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      setBanner({ type: 'ok', text: `Booking updated (${action.toLowerCase()}).` });
      await loadAvailability();
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Update failed.' });
    }
  };

  const exportRows = (data?.rooms ?? []).map((r) => ({
    code: r.code,
    name: r.name,
    kind: r.kind,
    building: r.building,
    capacity: r.capacity,
    status: r.isAvailable ? 'FREE' : r.occupancyStatus,
    occupiedBy: r.occupiedByLabel ?? 'Available',
  }));

  const teachingSlots = (data?.timeSlots ?? []).filter((s) => !s.isBreak);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 no-print">
        <div>
          <h1 className="text-xl font-bold text-[#142B4A]">
            Live Free-Room Finder &amp; Ad-Hoc Bookings
          </h1>
          <p className="text-xs text-[#667085] mt-0.5">
            Real-time room and laboratory availability synced with active timetables, approved swaps, and campus bookings.
          </p>
        </div>
      </div>

      {banner && (
        <div
          className={`p-3 rounded-md border text-xs flex items-center justify-between no-print ${
            banner.type === 'ok'
              ? 'bg-[#ECFDF3] border-[#ABEFC6] text-[#027A48]'
              : 'bg-[#FEF3F2] border-[#FECDCA] text-[#B42318]'
          }`}
        >
          <span>{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)} aria-label="Dismiss banner">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Filter Bar */}
      <div className="bg-white border border-[#E4E7EC] rounded-lg p-4 space-y-3 no-print">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 text-xs">
          <div>
            <label className="block font-medium text-[#202A36] mb-1">Booking Date</label>
            <input
              type="date"
              aria-label="Room finder date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full px-3 py-2 border border-[#D0D5DD] rounded-md bg-white font-mono tabular-nums"
            />
          </div>

          <div>
            <label className="block font-medium text-[#202A36] mb-1">Time Slot</label>
            <select
              aria-label="Room finder time slot"
              value={slotNumber}
              onChange={(e) => setSlotNumber(Number(e.target.value))}
              className="w-full px-3 py-2 border border-[#D0D5DD] rounded-md bg-white"
            >
              {teachingSlots.map((s) => (
                <option key={s.slotNumber} value={s.slotNumber}>
                  Slot {s.slotNumber} ({s.label})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block font-medium text-[#202A36] mb-1">Duration</label>
            <select
              aria-label="Room finder duration"
              value={durationSlots}
              onChange={(e) => setDurationSlots(Number(e.target.value))}
              className="w-full px-3 py-2 border border-[#D0D5DD] rounded-md bg-white"
            >
              <option value={1}>1 Hour (1 Slot)</option>
              <option value={2}>2 Hours (2 Slots)</option>
              <option value={3}>3 Hours (3 Slots)</option>
            </select>
          </div>

          <div>
            <label className="block font-medium text-[#202A36] mb-1">Space Type</label>
            <select
              aria-label="Room type filter"
              value={kindFilter}
              onChange={(e) => setKindFilter(e.target.value as 'ALL' | 'CLASSROOM' | 'LABORATORY')}
              className="w-full px-3 py-2 border border-[#D0D5DD] rounded-md bg-white"
            >
              <option value="ALL">All Rooms &amp; Labs</option>
              <option value="CLASSROOM">Classrooms Only</option>
              <option value="LABORATORY">Laboratories Only</option>
            </select>
          </div>

          <div>
            <label className="block font-medium text-[#202A36] mb-1">Building</label>
            <select
              aria-label="Building filter"
              value={buildingFilter}
              onChange={(e) => setBuildingFilter(e.target.value)}
              className="w-full px-3 py-2 border border-[#D0D5DD] rounded-md bg-white"
            >
              <option value="ALL">All Buildings</option>
              {(data?.buildings ?? []).map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block font-medium text-[#202A36] mb-1">Min Capacity</label>
            <input
              type="number"
              min={0}
              max={200}
              aria-label="Minimum room capacity"
              value={minCapacity}
              onChange={(e) => setMinCapacity(Number(e.target.value) || 0)}
              className="w-full px-3 py-2 border border-[#D0D5DD] rounded-md bg-white font-mono tabular-nums"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="w-3.5 h-3.5 text-[#667085] absolute left-3 top-2.5 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search room code, lab name, dept..."
              aria-label="Search rooms"
              className="w-full pl-8 pr-3 py-2 text-xs border border-[#D0D5DD] rounded-md bg-white"
            />
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-medium text-[#142B4A] cursor-pointer">
            <input
              type="checkbox"
              checked={freeOnly}
              onChange={(e) => setFreeOnly(e.target.checked)}
            />
            <span>Show Free Spaces Only</span>
          </label>
        </div>
      </div>

      {/* KPI Strip */}
      {data && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 no-print">
          <div className="bg-white border border-[#E4E7EC] rounded-lg p-4">
            <div className="text-xs text-[#667085]">Matching Spaces</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-[#142B4A] mt-1">
              {data.summary.totalMatching}
            </div>
          </div>
          <div className="bg-white border border-[#E4E7EC] rounded-lg p-4">
            <div className="text-xs text-[#667085]">Free at {data.query.dayOfWeek} S{slotNumber}</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-[#027A48] mt-1">
              {data.summary.freeCount}
            </div>
          </div>
          <div className="bg-white border border-[#E4E7EC] rounded-lg p-4">
            <div className="text-xs text-[#667085]">Occupied / Booked</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-[#B42318] mt-1">
              {data.summary.occupiedCount}
            </div>
          </div>
          <div className="bg-white border border-[#E4E7EC] rounded-lg p-4">
            <div className="text-xs text-[#667085]">Pending Holds</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-[#B54708] mt-1">
              {data.summary.pendingBookingsCount}
            </div>
          </div>
        </div>
      )}

      <div className="no-print">
        <ExportToolbar
          label="Export Live Room Availability"
          contextText={data ? `${date} (${data.query.dayOfWeek}) · Slot ${slotNumber} · ${data.summary.freeCount} free` : ''}
          onExportPdf={() =>
            exportRoomFinderPdf(
              'Live Campus Room Availability Report',
              `${date} (${data?.query.dayOfWeek ?? ''}) · Slot ${slotNumber} · Duration ${durationSlots}h`,
              exportRows,
            )
          }
          onExportCsv={() => exportRoomFinderCsv(`room_availability_${date}_s${slotNumber}`, exportRows)}
          onPrint={() => window.print()}
        />
      </div>

      {/* Room Cards Grid */}
      <div className={`grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 ${doorTarget ? 'no-print' : ''}`}>
        {loading ? (
          <div className="col-span-full bg-white border border-[#E4E7EC] rounded-lg p-8 text-center text-xs text-[#667085]">
            Checking live occupancy across schedules and bookings...
          </div>
        ) : (data?.rooms ?? []).length === 0 ? (
          <div className="col-span-full bg-white border border-[#E4E7EC] rounded-lg p-8 text-center text-xs text-[#667085]">
            No rooms or laboratories match the selected filters.
          </div>
        ) : (
          (data?.rooms ?? []).map((room) => (
            <div
              key={`${room.kind}-${room.id}`}
              className={`bg-white rounded-lg border p-4 flex flex-col justify-between gap-3 ${
                room.isAvailable ? 'border-[#ABEFC6]' : 'border-[#E4E7EC]'
              }`}
            >
              <div className="space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-sm text-[#142B4A]">
                        {room.code}
                      </span>
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#F2F4F7] text-[#475467]">
                        {room.kind === 'LABORATORY' ? 'LAB' : 'ROOM'}
                      </span>
                    </div>
                    <div className="text-xs font-medium text-[#202A36] mt-0.5">{room.name}</div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded border text-[10px] font-semibold shrink-0 ${
                      room.isAvailable
                        ? 'bg-[#ECFDF3] text-[#027A48] border-[#ABEFC6]'
                        : room.occupancyStatus === 'BOOKED'
                          ? 'bg-[#FFFAEB] text-[#B54708] border-[#FEDF89]'
                          : 'bg-[#FEF3F2] text-[#B42318] border-[#FECDCA]'
                    }`}
                  >
                    {room.isAvailable
                      ? 'FREE'
                      : room.occupancyStatus === 'BOOKED'
                        ? 'BOOKED'
                        : 'OCCUPIED'}
                  </span>
                </div>

                <div className="text-[11px] text-[#667085] flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="inline-flex items-center gap-1">
                    <Building2 className="w-3 h-3" />
                    {room.building}
                  </span>
                  <span className="font-mono tabular-nums font-semibold text-[#355C7D]">
                    Cap {room.capacity}
                  </span>
                  <span>{room.departmentCode}</span>
                </div>

                {!room.isAvailable && (
                  <div className="text-[11px] text-[#475467] bg-[#F9FAFB] border border-[#E4E7EC] rounded px-2.5 py-1.5">
                    <strong>{room.occupiedByLabel}</strong>
                    {room.occupiedByDetail ? ` · ${room.occupiedByDetail}` : ''}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#F2F4F7] no-print">
                <button
                  type="button"
                  onClick={() => setDoorTarget({ kind: room.kind, id: room.id })}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium border border-[#D0D5DD] rounded text-[#142B4A] hover:bg-[#F5F7FA]"
                >
                  <QrCode className="w-3.5 h-3.5" />
                  <span>Door QR</span>
                </button>

                {canBook && room.isAvailable && (
                  <button
                    type="button"
                    onClick={() => {
                      setBookingRoom(room);
                      setExpectedAttendees(Math.min(40, room.capacity));
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-[11px] font-semibold bg-[#168C88] text-white rounded hover:bg-[#137975]"
                  >
                    <CalendarCheck className="w-3.5 h-3.5" />
                    <span>Book Room</span>
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Ad-Hoc Bookings Ledger */}
      <div className="bg-white border border-[#E4E7EC] rounded-lg overflow-hidden no-print">
        <div className="px-4 py-3 border-b border-[#E4E7EC] flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[#142B4A]">
            Recent Ad-Hoc Room &amp; Lab Bookings
          </h2>
          <span className="text-xs font-mono tabular-nums text-[#667085]">
            {data?.bookings.length ?? 0} bookings
          </span>
        </div>

        {(data?.bookings ?? []).length === 0 ? (
          <div className="p-6 text-center text-xs text-[#667085]">
            No ad-hoc bookings logged yet. Book any free space above to reserve it without conflicts.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F9FAFB] border-b border-[#E4E7EC] text-[11px] font-semibold text-[#667085] uppercase">
                  <th className="px-4 py-2.5">Room / Lab</th>
                  <th className="px-4 py-2.5">Date &amp; Slot</th>
                  <th className="px-4 py-2.5">Purpose</th>
                  <th className="px-4 py-2.5">Requested By</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E7EC]">
                {(data?.bookings ?? []).map((b) => (
                  <tr key={b.id}>
                    <td className="px-4 py-2.5 font-mono font-semibold text-[#142B4A]">
                      {b.resourceCode}
                    </td>
                    <td className="px-4 py-2.5 font-mono tabular-nums text-[#475467]">
                      {b.bookingDate} ({b.dayOfWeek} S{b.slotNumber}
                      {b.durationSlots > 1 ? `–S${b.slotNumber + b.durationSlots - 1}` : ''})
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-[#142B4A]">{b.purposeTitle}</div>
                      <div className="text-[11px] text-[#667085]">
                        {b.bookingType.replace(/_/g, ' ')} · {b.expectedAttendees} attendees
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-[#475467]">{b.requestedByName}</td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${
                          b.status === 'APPROVED'
                            ? 'bg-[#ECFDF3] text-[#027A48] border-[#ABEFC6]'
                            : b.status === 'PENDING_APPROVAL'
                              ? 'bg-[#FFFAEB] text-[#B54708] border-[#FEDF89]'
                              : 'bg-[#FEF3F2] text-[#B42318] border-[#FECDCA]'
                        }`}
                      >
                        {b.status.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {canReview && b.status === 'PENDING_APPROVAL' && (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleBookingDecision(b.id, 'APPROVE')}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold bg-[#168C88] text-white rounded"
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              <span>Approve</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleBookingDecision(b.id, 'REJECT')}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium border border-[#FECDCA] text-[#B42318] rounded"
                            >
                              <XCircle className="w-3 h-3" />
                              <span>Reject</span>
                            </button>
                          </>
                        )}
                        {(b.status === 'APPROVED' || b.status === 'PENDING_APPROVAL') && (
                          <button
                            type="button"
                            onClick={() => void handleBookingDecision(b.id, 'CANCEL')}
                            className="px-2 py-1 text-[11px] font-medium border border-[#D0D5DD] text-[#475467] rounded hover:bg-[#F5F7FA]"
                          >
                            Cancel
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Book Room Modal */}
      {bookingRoom && (
        <div
          className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4 no-print"
          role="dialog"
          aria-modal="true"
          aria-label="Book Room Modal"
        >
          <div className="bg-white border border-[#E4E7EC] rounded-lg w-full max-w-md shadow-xl">
            <div className="px-5 py-3.5 border-b border-[#E4E7EC] flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-[#142B4A]">
                  Reserve {bookingRoom.code} ({bookingRoom.building})
                </h3>
                <p className="text-xs text-[#667085] font-mono tabular-nums">
                  {date} · Slot {slotNumber} ({durationSlots}h) · Cap {bookingRoom.capacity}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBookingRoom(null)}
                aria-label="Close booking modal"
                className="p-1.5 rounded-md text-[#667085] hover:bg-[#F5F7FA]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <div>
                <label className="block font-medium text-[#202A36] mb-1">Booking Purpose</label>
                <input
                  type="text"
                  aria-label="Booking purpose title"
                  value={purposeTitle}
                  onChange={(e) => setPurposeTitle(e.target.value)}
                  placeholder="e.g., CS301 Remedial Lecture or Project Viva"
                  className="w-full px-3 py-2 border border-[#D0D5DD] rounded-md"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-[#202A36] mb-1">Category</label>
                  <select
                    aria-label="Booking category"
                    value={bookingType}
                    onChange={(e) => setBookingType(e.target.value as BookingType)}
                    className="w-full px-3 py-2 border border-[#D0D5DD] rounded-md bg-white"
                  >
                    <option value="EXTRA_LECTURE">Extra Lecture</option>
                    <option value="VIVA_SEMINAR">Viva / Seminar</option>
                    <option value="DEPT_MEETING">Dept Meeting</option>
                    <option value="MAKEUP_LAB">Make-up Lab</option>
                    <option value="WORKSHOP">Workshop</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-[#202A36] mb-1">Attendees</label>
                  <input
                    type="number"
                    min={1}
                    max={bookingRoom.capacity}
                    aria-label="Expected attendees"
                    value={expectedAttendees}
                    onChange={(e) => setExpectedAttendees(Number(e.target.value) || 1)}
                    className="w-full px-3 py-2 border border-[#D0D5DD] rounded-md font-mono tabular-nums"
                  />
                </div>
              </div>
              <div>
                <label className="block font-medium text-[#202A36] mb-1">Notes (Optional)</label>
                <input
                  type="text"
                  value={bookingNotes}
                  onChange={(e) => setBookingNotes(e.target.value)}
                  placeholder="Projector / lab software requirements"
                  className="w-full px-3 py-2 border border-[#D0D5DD] rounded-md"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setBookingRoom(null)}
                  className="px-3.5 py-2 border border-[#D0D5DD] rounded-md text-[#475467]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleConfirmBooking()}
                  className="px-4 py-2 bg-[#142B4A] text-white font-semibold rounded-md hover:bg-[#1E3D66] disabled:opacity-50"
                >
                  {submitting
                    ? 'Reserving...'
                    : canReview
                      ? 'Confirm Booking'
                      : 'Request Hold'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <RoomDoorModal target={doorTarget} onClose={() => setDoorTarget(null)} />
    </div>
  );
}
