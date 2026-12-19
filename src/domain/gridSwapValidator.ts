import type { DayOfWeek, ScheduleEntryCandidate } from './types.ts';

export interface BusySlotRef {
  resourceId: number;
  dayOfWeek: DayOfWeek;
  slotNumber: number;
  source: string;
}

export interface SwapEvaluation {
  safe: boolean;
  severity: 'SAFE' | 'WARNING' | 'BLOCKED';
  reason: string;
}

export interface RoomAvailabilityChip {
  id: number;
  code: string;
  label: string;
  capacity: number;
  isLab: boolean;
  isFreeInSection: boolean;
  isFreeInstitutionWide: boolean;
  fitsCapacity: boolean;
  conflictSource: string | null;
}

function slotsOverlap(startA: number, durA: number, startB: number, durB: number): boolean {
  const endA = startA + Math.max(1, durA);
  const endB = startB + Math.max(1, durB);
  return startA < endB && startB < endA;
}

export function evaluateSlotSwap(params: {
  entries: ScheduleEntryCandidate[];
  dragIndex: number;
  targetDay: DayOfWeek;
  targetSlot: number;
  studentCount?: number;
  externalBusyFaculty?: BusySlotRef[];
  externalBusyRooms?: BusySlotRef[];
  externalBusyLabs?: BusySlotRef[];
  facultyUnavailableSlots?: Array<{ facultyId: number; dayOfWeek: DayOfWeek; slotNumber: number }>;
}): SwapEvaluation {
  const {
    entries,
    dragIndex,
    targetDay,
    targetSlot,
    externalBusyFaculty = [],
    externalBusyRooms = [],
    externalBusyLabs = [],
    facultyUnavailableSlots = [],
  } = params;

  const dragged = entries[dragIndex];
  if (!dragged) {
    return { safe: false, severity: 'BLOCKED', reason: 'No session selected' };
  }
  if (dragged.entryType === 'FIXED_EVENT') {
    return { safe: false, severity: 'BLOCKED', reason: 'Fixed institutional event is locked' };
  }

  const targetIdx = entries.findIndex(
    (e) =>
      e.dayOfWeek === targetDay &&
      e.slotNumber <= targetSlot &&
      e.slotNumber + (e.durationSlots || 1) - 1 >= targetSlot,
  );

  if (targetIdx === dragIndex) {
    return { safe: true, severity: 'SAFE', reason: 'Current slot' };
  }

  const targetEntry = targetIdx !== -1 ? entries[targetIdx] : null;
  if (targetEntry?.entryType === 'FIXED_EVENT') {
    return { safe: false, severity: 'BLOCKED', reason: 'Target slot is reserved for fixed event' };
  }

  const draggedDur = Math.max(1, dragged.durationSlots || 1);

  // Helper to check a specific entry placed at (day, slot)
  const checkPlacement = (
    entry: ScheduleEntryCandidate,
    day: DayOfWeek,
    slot: number,
    ignoreIndices: number[],
  ): string | null => {
    const dur = Math.max(1, entry.durationSlots || 1);

    for (let offset = 0; offset < dur; offset++) {
      const s = slot + offset;

      // Check faculty unavailability
      if (
        entry.facultyId &&
        facultyUnavailableSlots.some(
          (u) => u.facultyId === entry.facultyId && u.dayOfWeek === day && u.slotNumber === s,
        )
      ) {
        return `${entry.facultyName || 'Faculty'} marked unavailable at ${day} Slot ${s}`;
      }

      // Check cross-section faculty busy
      if (entry.facultyId) {
        const extFac = externalBusyFaculty.find(
          (b) => b.resourceId === entry.facultyId && b.dayOfWeek === day && b.slotNumber === s,
        );
        if (extFac) {
          return `${entry.facultyName || 'Faculty'} teaching ${extFac.source} at ${day} Slot ${s}`;
        }
      }

      // Check cross-section room/lab busy
      if (entry.classroomId) {
        const extRoom = externalBusyRooms.find(
          (b) => b.resourceId === entry.classroomId && b.dayOfWeek === day && b.slotNumber === s,
        );
        if (extRoom) {
          return `Room ${entry.classroomCode || ''} used by ${extRoom.source} at ${day} Slot ${s}`;
        }
      }
      if (entry.laboratoryId) {
        const extLab = externalBusyLabs.find(
          (b) => b.resourceId === entry.laboratoryId && b.dayOfWeek === day && b.slotNumber === s,
        );
        if (extLab) {
          return `Lab ${entry.laboratoryCode || ''} used by ${extLab.source} at ${day} Slot ${s}`;
        }
      }
    }

    // Check internal overlap with non-ignored entries (e.g. multi-slot lab overlapping adjacent slot)
    const internalOverlap = entries.find((other, idx) => {
      if (ignoreIndices.includes(idx)) return false;
      if (other.dayOfWeek !== day) return false;
      return slotsOverlap(slot, dur, other.slotNumber, other.durationSlots || 1);
    });
    if (internalOverlap) {
      return `Overlaps with ${internalOverlap.subjectCode || 'session'} at ${day} Slot ${internalOverlap.slotNumber}`;
    }

    return null;
  };

  const ignore = targetIdx !== -1 ? [dragIndex, targetIdx] : [dragIndex];
  const errA = checkPlacement(dragged, targetDay, targetSlot, ignore);
  if (errA) {
    return { safe: false, severity: 'WARNING', reason: errA };
  }

  if (targetEntry) {
    if ((targetEntry.durationSlots || 1) !== draggedDur) {
      return {
        safe: false,
        severity: 'WARNING',
        reason: `Duration mismatch (${draggedDur}h vs ${targetEntry.durationSlots || 1}h)`,
      };
    }
    const errB = checkPlacement(targetEntry, dragged.dayOfWeek, dragged.slotNumber, ignore);
    if (errB) {
      return { safe: false, severity: 'WARNING', reason: `Swap back clash: ${errB}` };
    }
    return {
      safe: true,
      severity: 'SAFE',
      reason: `Safe swap with ${targetEntry.subjectCode}`,
    };
  }

  return { safe: true, severity: 'SAFE', reason: `Safe move to ${targetDay} Slot ${targetSlot}` };
}

export function getRoomAvailabilityChips(params: {
  classrooms: Array<{ id: number; roomNumber: string; capacity: number }>;
  laboratories: Array<{ id: number; labCode: string; name: string; capacity: number }>;
  entries: ScheduleEntryCandidate[];
  excludeEntryIndex: number | null;
  targetDay: DayOfWeek;
  targetSlot: number;
  durationSlots: number;
  studentCount: number;
  externalBusyRooms?: BusySlotRef[];
  externalBusyLabs?: BusySlotRef[];
}): {
  classroomChips: RoomAvailabilityChip[];
  laboratoryChips: RoomAvailabilityChip[];
} {
  const {
    classrooms,
    laboratories,
    entries,
    excludeEntryIndex,
    targetDay,
    targetSlot,
    durationSlots,
    studentCount,
    externalBusyRooms = [],
    externalBusyLabs = [],
  } = params;

  const checkSlots = Array.from({ length: Math.max(1, durationSlots) }, (_, i) => targetSlot + i);

  const classroomChips: RoomAvailabilityChip[] = classrooms.map((room) => {
    const internalClash = entries.find((e, idx) => {
      if (idx === excludeEntryIndex) return false;
      if (e.dayOfWeek !== targetDay || e.classroomId !== room.id) return false;
      return slotsOverlap(targetSlot, durationSlots, e.slotNumber, e.durationSlots || 1);
    });

    const externalClash = externalBusyRooms.find(
      (b) =>
        b.resourceId === room.id &&
        b.dayOfWeek === targetDay &&
        checkSlots.includes(b.slotNumber),
    );

    const conflictSource = internalClash
      ? `This section (${internalClash.subjectCode})`
      : externalClash
        ? externalClash.source
        : null;

    return {
      id: room.id,
      code: room.roomNumber,
      label: `${room.roomNumber} · Cap ${room.capacity}`,
      capacity: room.capacity,
      isLab: false,
      isFreeInSection: !internalClash,
      isFreeInstitutionWide: !internalClash && !externalClash,
      fitsCapacity: room.capacity >= studentCount,
      conflictSource,
    };
  });

  const laboratoryChips: RoomAvailabilityChip[] = laboratories.map((lab) => {
    const internalClash = entries.find((e, idx) => {
      if (idx === excludeEntryIndex) return false;
      if (e.dayOfWeek !== targetDay || e.laboratoryId !== lab.id) return false;
      return slotsOverlap(targetSlot, durationSlots, e.slotNumber, e.durationSlots || 1);
    });

    const externalClash = externalBusyLabs.find(
      (b) =>
        b.resourceId === lab.id &&
        b.dayOfWeek === targetDay &&
        checkSlots.includes(b.slotNumber),
    );

    const conflictSource = internalClash
      ? `This section (${internalClash.subjectCode})`
      : externalClash
        ? externalClash.source
        : null;

    return {
      id: lab.id,
      code: lab.labCode,
      label: `${lab.labCode} · Cap ${lab.capacity}`,
      capacity: lab.capacity,
      isLab: true,
      isFreeInSection: !internalClash,
      isFreeInstitutionWide: !internalClash && !externalClash,
      fitsCapacity: lab.capacity >= studentCount,
      conflictSource,
    };
  });

  return { classroomChips, laboratoryChips };
}
