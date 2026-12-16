import type { DayOfWeek, SchedulerTimeSlot, TimetableStatus } from './types.ts';

export type ConflictViolationType =
  | 'FACULTY_DOUBLE_BOOKING'
  | 'CLASSROOM_OVERLAP'
  | 'LABORATORY_OVERLAP';

export interface MatrixEntryInput {
  id?: number;
  versionId: number;
  versionTitle: string;
  versionNumber: number;
  versionStatus: TimetableStatus;
  departmentId: number;
  departmentCode: string;
  departmentName: string;
  sectionId: number;
  sectionName: string;
  dayOfWeek: DayOfWeek;
  slotNumber: number;
  durationSlots: number;
  entryType: string;
  subjectCode: string;
  subjectName: string;
  facultyId: number | null;
  facultyName: string;
  classroomId: number | null;
  classroomCode: string;
  laboratoryId: number | null;
  laboratoryCode: string;
}

export interface MatrixAllocationRef {
  versionId: number;
  versionTitle: string;
  versionStatus: TimetableStatus;
  departmentId: number;
  departmentCode: string;
  sectionId: number;
  sectionName: string;
  subjectCode: string;
  subjectName: string;
  entryType: string;
  facultyName: string;
  roomLabel: string;
}

export interface MatrixViolation {
  id: string;
  type: ConflictViolationType;
  dayOfWeek: DayOfWeek;
  slotNumber: number;
  slotLabel: string;
  resourceId: number;
  resourceCode: string;
  resourceName: string;
  allocations: MatrixAllocationRef[];
}

export interface MatrixSlotCell {
  dayOfWeek: DayOfWeek;
  slotNumber: number;
  slotLabel: string;
  totalScheduledClasses: number;
  facultyDoubleBookings: MatrixViolation[];
  roomOverlaps: MatrixViolation[];
  totalViolations: number;
  allocations: MatrixAllocationRef[];
}

export interface ResourceMatrixRow {
  resourceId: number;
  resourceCode: string;
  resourceName: string;
  departmentCode: string;
  resourceKind: 'FACULTY' | 'CLASSROOM' | 'LABORATORY';
  totalAssignedSlots: number;
  conflictCount: number;
  cells: Record<
    string,
    {
      count: number;
      hasConflict: boolean;
      allocations: MatrixAllocationRef[];
    }
  >;
}

export interface ConflictMatrixInput {
  workingDays: DayOfWeek[];
  timeSlots: SchedulerTimeSlot[];
  entries: MatrixEntryInput[];
  facultyList: Array<{ id: number; employeeCode: string; fullName: string; departmentCode: string }>;
  classroomsList: Array<{ id: number; roomNumber: string; building: string; departmentCode: string; isShared: boolean }>;
  laboratoriesList: Array<{ id: number; labCode: string; name: string; departmentCode: string; isShared: boolean }>;
  sectionsScanned: number;
  versionsScanned: number;
}

export interface ConflictMatrixSummary {
  totalViolations: number;
  facultyDoubleBookings: number;
  roomOverlaps: number;
  classroomOverlaps: number;
  laboratoryOverlaps: number;
  affectedSectionsCount: number;
  sectionsScanned: number;
  versionsScanned: number;
  cleanSlotsPct: number;
}

export interface InstitutionalConflictMatrixResult {
  summary: ConflictMatrixSummary;
  workingDays: DayOfWeek[];
  teachingSlots: SchedulerTimeSlot[];
  slotCells: MatrixSlotCell[];
  violations: MatrixViolation[];
  facultyRows: ResourceMatrixRow[];
  roomRows: ResourceMatrixRow[];
}

export function computeConflictMatrix(
  input: ConflictMatrixInput,
): InstitutionalConflictMatrixResult {
  const teachingSlots = [...input.timeSlots]
    .filter((s) => !s.isBreak)
    .sort((a, b) => a.slotNumber - b.slotNumber);
  const slotLabelMap = new Map(teachingSlots.map((s) => [s.slotNumber, s.label]));

  const facMeta = new Map(input.facultyList.map((f) => [f.id, f]));
  const roomMeta = new Map(input.classroomsList.map((r) => [r.id, r]));
  const labMeta = new Map(input.laboratoriesList.map((l) => [l.id, l]));

  // Expand entries across multi-slot practical blocks
  const slotAllocations = new Map<string, MatrixAllocationRef[]>();
  const facSlotMap = new Map<string, MatrixAllocationRef[]>();
  const roomSlotMap = new Map<string, MatrixAllocationRef[]>();
  const labSlotMap = new Map<string, MatrixAllocationRef[]>();

  for (const e of input.entries) {
    const duration = Math.max(1, e.durationSlots || 1);
    const roomLabel = e.laboratoryCode || e.classroomCode || 'Unassigned';

    const ref: MatrixAllocationRef = {
      versionId: e.versionId,
      versionTitle: e.versionTitle,
      versionStatus: e.versionStatus,
      departmentId: e.departmentId,
      departmentCode: e.departmentCode,
      sectionId: e.sectionId,
      sectionName: e.sectionName,
      subjectCode: e.subjectCode,
      subjectName: e.subjectName,
      entryType: e.entryType,
      facultyName: e.facultyName,
      roomLabel,
    };

    for (let offset = 0; offset < duration; offset++) {
      const slotNum = e.slotNumber + offset;
      const dsKey = `${e.dayOfWeek}:${slotNum}`;

      const list = slotAllocations.get(dsKey) ?? [];
      list.push(ref);
      slotAllocations.set(dsKey, list);

      if (e.facultyId) {
        const fk = `${e.facultyId}:${dsKey}`;
        const fList = facSlotMap.get(fk) ?? [];
        fList.push(ref);
        facSlotMap.set(fk, fList);
      }

      if (e.classroomId) {
        const rk = `${e.classroomId}:${dsKey}`;
        const rList = roomSlotMap.get(rk) ?? [];
        rList.push(ref);
        roomSlotMap.set(rk, rList);
      }

      if (e.laboratoryId) {
        const lk = `${e.laboratoryId}:${dsKey}`;
        const lList = labSlotMap.get(lk) ?? [];
        lList.push(ref);
        labSlotMap.set(lk, lList);
      }
    }
  }

  const violations: MatrixViolation[] = [];
  const affectedSections = new Set<number>();

  // 1. Faculty Double-Bookings
  for (const [key, allocs] of facSlotMap.entries()) {
    if (allocs.length > 1) {
      const [facIdStr, dayStr, slotStr] = key.split(':');
      const facId = Number(facIdStr);
      const slotNumber = Number(slotStr);
      const dayOfWeek = dayStr as DayOfWeek;
      const meta = facMeta.get(facId);
      for (const a of allocs) affectedSections.add(a.sectionId);
      violations.push({
        id: `FAC:${key}`,
        type: 'FACULTY_DOUBLE_BOOKING',
        dayOfWeek,
        slotNumber,
        slotLabel: slotLabelMap.get(slotNumber) ?? `Slot ${slotNumber}`,
        resourceId: facId,
        resourceCode: meta?.employeeCode ?? `FAC-${facId}`,
        resourceName: meta?.fullName ?? allocs[0]?.facultyName ?? `Faculty #${facId}`,
        allocations: allocs,
      });
    }
  }

  // 2. Classroom Overlaps
  for (const [key, allocs] of roomSlotMap.entries()) {
    if (allocs.length > 1) {
      const [roomIdStr, dayStr, slotStr] = key.split(':');
      const roomId = Number(roomIdStr);
      const slotNumber = Number(slotStr);
      const dayOfWeek = dayStr as DayOfWeek;
      const meta = roomMeta.get(roomId);
      for (const a of allocs) affectedSections.add(a.sectionId);
      violations.push({
        id: `ROOM:${key}`,
        type: 'CLASSROOM_OVERLAP',
        dayOfWeek,
        slotNumber,
        slotLabel: slotLabelMap.get(slotNumber) ?? `Slot ${slotNumber}`,
        resourceId: roomId,
        resourceCode: meta?.roomNumber ?? `ROOM-${roomId}`,
        resourceName: meta ? `${meta.roomNumber} (${meta.building})` : `Room #${roomId}`,
        allocations: allocs,
      });
    }
  }

  // 3. Laboratory Overlaps
  for (const [key, allocs] of labSlotMap.entries()) {
    if (allocs.length > 1) {
      const [labIdStr, dayStr, slotStr] = key.split(':');
      const labId = Number(labIdStr);
      const slotNumber = Number(slotStr);
      const dayOfWeek = dayStr as DayOfWeek;
      const meta = labMeta.get(labId);
      for (const a of allocs) affectedSections.add(a.sectionId);
      violations.push({
        id: `LAB:${key}`,
        type: 'LABORATORY_OVERLAP',
        dayOfWeek,
        slotNumber,
        slotLabel: slotLabelMap.get(slotNumber) ?? `Slot ${slotNumber}`,
        resourceId: labId,
        resourceCode: meta?.labCode ?? `LAB-${labId}`,
        resourceName: meta ? `${meta.labCode} — ${meta.name}` : `Lab #${labId}`,
        allocations: allocs,
      });
    }
  }

  const dayOrder = new Map(input.workingDays.map((d, idx) => [d, idx]));
  violations.sort((a, b) => {
    const dayDiff = (dayOrder.get(a.dayOfWeek) ?? 99) - (dayOrder.get(b.dayOfWeek) ?? 99);
    if (dayDiff !== 0) return dayDiff;
    if (a.slotNumber !== b.slotNumber) return a.slotNumber - b.slotNumber;
    return a.type.localeCompare(b.type);
  });

  // Build weekly heatmap cells
  const slotCells: MatrixSlotCell[] = [];
  let cleanCellCount = 0;

  for (const day of input.workingDays) {
    for (const slot of teachingSlots) {
      const dsKey = `${day}:${slot.slotNumber}`;
      const allocs = slotAllocations.get(dsKey) ?? [];
      const facViolations = violations.filter(
        (v) => v.dayOfWeek === day && v.slotNumber === slot.slotNumber && v.type === 'FACULTY_DOUBLE_BOOKING',
      );
      const roomViolations = violations.filter(
        (v) =>
          v.dayOfWeek === day &&
          v.slotNumber === slot.slotNumber &&
          (v.type === 'CLASSROOM_OVERLAP' || v.type === 'LABORATORY_OVERLAP'),
      );
      const totalViolations = facViolations.length + roomViolations.length;
      if (totalViolations === 0) cleanCellCount++;

      slotCells.push({
        dayOfWeek: day,
        slotNumber: slot.slotNumber,
        slotLabel: slot.label,
        totalScheduledClasses: allocs.length,
        facultyDoubleBookings: facViolations,
        roomOverlaps: roomViolations,
        totalViolations,
        allocations: allocs,
      });
    }
  }

  // Build Faculty × Slot Matrix
  const facultyRows: ResourceMatrixRow[] = input.facultyList.map((f) => {
    const cells: ResourceMatrixRow['cells'] = {};
    let totalAssignedSlots = 0;
    let conflictCount = 0;
    for (const day of input.workingDays) {
      for (const slot of teachingSlots) {
        const dsKey = `${day}:${slot.slotNumber}`;
        const allocs = facSlotMap.get(`${f.id}:${dsKey}`) ?? [];
        const hasConflict = allocs.length > 1;
        totalAssignedSlots += allocs.length;
        if (hasConflict) conflictCount++;
        if (allocs.length > 0) {
          cells[dsKey] = { count: allocs.length, hasConflict, allocations: allocs };
        }
      }
    }
    return {
      resourceId: f.id,
      resourceCode: f.employeeCode,
      resourceName: f.fullName,
      departmentCode: f.departmentCode,
      resourceKind: 'FACULTY',
      totalAssignedSlots,
      conflictCount,
      cells,
    };
  });

  // Sort conflict-bearing rows first
  facultyRows.sort((a, b) => b.conflictCount - a.conflictCount || b.totalAssignedSlots - a.totalAssignedSlots);

  // Build Classroom & Laboratory × Slot Matrix
  const roomRows: ResourceMatrixRow[] = [
    ...input.classroomsList.map((r) => {
      const cells: ResourceMatrixRow['cells'] = {};
      let totalAssignedSlots = 0;
      let conflictCount = 0;
      for (const day of input.workingDays) {
        for (const slot of teachingSlots) {
          const dsKey = `${day}:${slot.slotNumber}`;
          const allocs = roomSlotMap.get(`${r.id}:${dsKey}`) ?? [];
          const hasConflict = allocs.length > 1;
          totalAssignedSlots += allocs.length;
          if (hasConflict) conflictCount++;
          if (allocs.length > 0) {
            cells[dsKey] = { count: allocs.length, hasConflict, allocations: allocs };
          }
        }
      }
      return {
        resourceId: r.id,
        resourceCode: r.roomNumber,
        resourceName: `${r.roomNumber} · ${r.building}`,
        departmentCode: r.isShared ? 'Shared' : r.departmentCode || 'Inst',
        resourceKind: 'CLASSROOM' as const,
        totalAssignedSlots,
        conflictCount,
        cells,
      };
    }),
    ...input.laboratoriesList.map((l) => {
      const cells: ResourceMatrixRow['cells'] = {};
      let totalAssignedSlots = 0;
      let conflictCount = 0;
      for (const day of input.workingDays) {
        for (const slot of teachingSlots) {
          const dsKey = `${day}:${slot.slotNumber}`;
          const allocs = labSlotMap.get(`${l.id}:${dsKey}`) ?? [];
          const hasConflict = allocs.length > 1;
          totalAssignedSlots += allocs.length;
          if (hasConflict) conflictCount++;
          if (allocs.length > 0) {
            cells[dsKey] = { count: allocs.length, hasConflict, allocations: allocs };
          }
        }
      }
      return {
        resourceId: l.id,
        resourceCode: l.labCode,
        resourceName: `${l.labCode} · ${l.name}`,
        departmentCode: l.isShared ? 'Shared' : l.departmentCode || 'Inst',
        resourceKind: 'LABORATORY' as const,
        totalAssignedSlots,
        conflictCount,
        cells,
      };
    }),
  ];

  roomRows.sort((a, b) => b.conflictCount - a.conflictCount || b.totalAssignedSlots - a.totalAssignedSlots);

  const facultyDoubleBookings = violations.filter((v) => v.type === 'FACULTY_DOUBLE_BOOKING').length;
  const classroomOverlaps = violations.filter((v) => v.type === 'CLASSROOM_OVERLAP').length;
  const laboratoryOverlaps = violations.filter((v) => v.type === 'LABORATORY_OVERLAP').length;

  return {
    summary: {
      totalViolations: violations.length,
      facultyDoubleBookings,
      roomOverlaps: classroomOverlaps + laboratoryOverlaps,
      classroomOverlaps,
      laboratoryOverlaps,
      affectedSectionsCount: affectedSections.size,
      sectionsScanned: input.sectionsScanned,
      versionsScanned: input.versionsScanned,
      cleanSlotsPct:
        slotCells.length > 0 ? Math.round((cleanCellCount / slotCells.length) * 100) : 100,
    },
    workingDays: input.workingDays,
    teachingSlots,
    slotCells,
    violations,
    facultyRows,
    roomRows,
  };
}
