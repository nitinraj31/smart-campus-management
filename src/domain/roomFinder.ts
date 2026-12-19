import type { DayOfWeek } from './types.ts';
import type { ActiveScheduleAllocation, ApprovedAdjustmentOnDate } from './substitutionEngine.ts';

export type RoomKind = 'CLASSROOM' | 'LABORATORY';

export type BookingType =
  | 'EXTRA_LECTURE'
  | 'VIVA_SEMINAR'
  | 'DEPT_MEETING'
  | 'MAKEUP_LAB'
  | 'WORKSHOP';

export type BookingStatus = 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED' | 'CANCELLED';

export interface RoomDirectoryItem {
  id: number;
  kind: RoomKind;
  code: string;
  name: string;
  building: string;
  floor: number;
  capacity: number;
  subType: string;
  departmentId: number | null;
  departmentCode: string;
  isShared: boolean;
}

export interface RoomBookingRef {
  id: number;
  resourceKind: RoomKind;
  classroomId: number | null;
  laboratoryId: number | null;
  bookingDate: string;
  dayOfWeek: DayOfWeek;
  slotNumber: number;
  durationSlots: number;
  purposeTitle: string;
  status: BookingStatus;
  requestedByName?: string;
}

export interface LiveRoomAvailabilityItem extends RoomDirectoryItem {
  isAvailable: boolean;
  occupancyStatus: 'FREE' | 'CLASS_SCHEDULED' | 'BOOKED' | 'OVERRIDE_OCCUPIED';
  occupiedByLabel: string | null;
  occupiedByDetail: string | null;
}

export interface RoomFinderFilterParams {
  rooms: RoomDirectoryItem[];
  activeEntries: ActiveScheduleAllocation[];
  approvedAdjustmentsOnDate: ApprovedAdjustmentOnDate[];
  bookingsOnDate: RoomBookingRef[];
  date: string;
  dayOfWeek: DayOfWeek;
  slotNumber: number;
  durationSlots?: number;
  kindFilter?: 'ALL' | RoomKind;
  buildingFilter?: string;
  minCapacity?: number;
  freeOnly?: boolean;
  searchQuery?: string;
}

const WEEKDAY_MAP: Record<number, DayOfWeek> = {
  1: 'MON',
  2: 'TUE',
  3: 'WED',
  4: 'THU',
  5: 'FRI',
};

export function isoDateToWeekday(isoDate: string): DayOfWeek | null {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return null;
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  return WEEKDAY_MAP[d.getUTCDay()] ?? null;
}

function slotsOverlap(startA: number, durA: number, startB: number, durB: number): boolean {
  const endA = startA + Math.max(1, durA);
  const endB = startB + Math.max(1, durB);
  return startA < endB && startB < endA;
}

export function evaluateLiveRoomAvailability(
  params: RoomFinderFilterParams,
): LiveRoomAvailabilityItem[] {
  const {
    rooms,
    activeEntries,
    approvedAdjustmentsOnDate,
    bookingsOnDate,
    date,
    dayOfWeek,
    slotNumber,
    durationSlots = 1,
    kindFilter = 'ALL',
    buildingFilter = 'ALL',
    minCapacity = 0,
    freeOnly = false,
    searchQuery = '',
  } = params;

  const q = searchQuery.trim().toLowerCase();
  const dur = Math.max(1, durationSlots);

  const cancelledOrMoved = approvedAdjustmentsOnDate.filter(
    (adj) =>
      adj.effectiveDate === date &&
      (adj.adjustmentType === 'CANCELLATION' ||
        adj.adjustmentType === 'RESCHEDULE' ||
        adj.adjustmentType === 'ROOM_SWAP'),
  );

  const results: LiveRoomAvailabilityItem[] = [];

  for (const room of rooms) {
    if (kindFilter !== 'ALL' && room.kind !== kindFilter) continue;
    if (buildingFilter !== 'ALL' && room.building !== buildingFilter) continue;
    if (minCapacity > 0 && room.capacity < minCapacity) continue;
    if (
      q &&
      !`${room.code} ${room.name} ${room.building} ${room.subType} ${room.departmentCode}`
        .toLowerCase()
        .includes(q)
    ) {
      continue;
    }

    let occupancyStatus: LiveRoomAvailabilityItem['occupancyStatus'] = 'FREE';
    let occupiedByLabel: string | null = null;
    let occupiedByDetail: string | null = null;

    // 1. Check approved overrides placing a session INTO this room on this date
    const incomingOverride = approvedAdjustmentsOnDate.find((adj) => {
      if (adj.effectiveDate !== date) return false;
      if (adj.adjustmentType !== 'ROOM_SWAP' && adj.adjustmentType !== 'RESCHEDULE') return false;
      const targetDay = adj.targetDay ?? adj.originalDay;
      const targetSlot = adj.targetSlot ?? adj.originalSlot;
      if (targetDay !== dayOfWeek) return false;
      if (!slotsOverlap(slotNumber, dur, targetSlot, adj.durationSlots)) return false;
      return room.kind === 'LABORATORY'
        ? adj.targetLaboratoryId === room.id
        : adj.targetClassroomId === room.id;
    });

    if (incomingOverride) {
      occupancyStatus = 'OVERRIDE_OCCUPIED';
      occupiedByLabel = `${incomingOverride.adjustmentType.replace(/_/g, ' ')}`;
      occupiedByDetail = `Active override on ${date} (${dayOfWeek} S${incomingOverride.targetSlot ?? incomingOverride.originalSlot})`;
    }

    // 2. Check active ad-hoc bookings (APPROVED or PENDING_APPROVAL blocks double-booking)
    if (occupancyStatus === 'FREE') {
      const booking = bookingsOnDate.find((b) => {
        if (b.bookingDate !== date) return false;
        if (b.status !== 'APPROVED' && b.status !== 'PENDING_APPROVAL') return false;
        if (b.resourceKind !== room.kind) return false;
        if (room.kind === 'LABORATORY' ? b.laboratoryId !== room.id : b.classroomId !== room.id) {
          return false;
        }
        return slotsOverlap(slotNumber, dur, b.slotNumber, b.durationSlots);
      });
      if (booking) {
        occupancyStatus = 'BOOKED';
        occupiedByLabel = booking.purposeTitle;
        occupiedByDetail = `${booking.status === 'APPROVED' ? 'Booked' : 'Hold Pending'}${
          booking.requestedByName ? ` · ${booking.requestedByName}` : ''
        }`;
      }
    }

    // 3. Check standard recurring timetable entries (respecting cancellations/moves)
    if (occupancyStatus === 'FREE') {
      const entry = activeEntries.find((e) => {
        if (e.dayOfWeek !== dayOfWeek) return false;
        if (!slotsOverlap(slotNumber, dur, e.slotNumber, e.durationSlots)) return false;
        const usesRoom =
          room.kind === 'LABORATORY'
            ? e.laboratoryId === room.id
            : e.classroomId === room.id;
        if (!usesRoom) return false;

        // Freed if cancelled, rescheduled away, or swapped to a different room on this date
        const freed = cancelledOrMoved.some((adj) => {
          if (adj.sectionId !== e.sectionId) return false;
          if (adj.originalDay !== e.dayOfWeek) return false;
          if (!slotsOverlap(e.slotNumber, e.durationSlots, adj.originalSlot, adj.durationSlots)) {
            return false;
          }
          if (adj.adjustmentType === 'CANCELLATION' || adj.adjustmentType === 'RESCHEDULE') {
            return true;
          }
          if (adj.adjustmentType === 'ROOM_SWAP') {
            const movedRoom =
              room.kind === 'LABORATORY'
                ? adj.targetLaboratoryId !== room.id
                : adj.targetClassroomId !== room.id;
            return movedRoom;
          }
          return false;
        });

        return !freed;
      });

      if (entry) {
        occupancyStatus = 'CLASS_SCHEDULED';
        occupiedByLabel = entry.sectionName || 'Scheduled Class';
        occupiedByDetail = `Regular timetable (${dayOfWeek} S${entry.slotNumber}${
          entry.durationSlots > 1 ? `–S${entry.slotNumber + entry.durationSlots - 1}` : ''
        })`;
      }
    }

    const isAvailable = occupancyStatus === 'FREE';
    if (freeOnly && !isAvailable) continue;

    results.push({
      ...room,
      isAvailable,
      occupancyStatus,
      occupiedByLabel,
      occupiedByDetail,
    });
  }

  return results.sort((a, b) => {
    if (a.isAvailable !== b.isAvailable) return a.isAvailable ? -1 : 1;
    if (a.building !== b.building) return a.building.localeCompare(b.building);
    return a.code.localeCompare(b.code);
  });
}
