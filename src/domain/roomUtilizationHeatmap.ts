import type { DayOfWeek, SchedulerTimeSlot, TimetableStatus } from './types.ts';

export interface HeatmapClassroomInput {
  id: number;
  roomNumber: string;
  building: string;
  capacity: number;
  roomType: string;
  isShared: boolean;
}

export interface HeatmapLaboratoryInput {
  id: number;
  labCode: string;
  name: string;
  building: string;
  capacity: number;
  labType: string;
  isShared: boolean;
}

export interface HeatmapEntryInput {
  timetableVersionId: number;
  sectionName: string;
  departmentCode: string;
  dayOfWeek: DayOfWeek;
  slotNumber: number;
  durationSlots: number;
  classroomId: number | null;
  laboratoryId: number | null;
  subjectCode: string;
  subjectName: string;
  facultyName: string;
  entryType: string;
}

export interface HeatmapVersionInput {
  id: number;
  sectionId: number;
  versionNumber: number;
  status: TimetableStatus;
}

export interface HeatmapBookingRef {
  unitCode: string;
  unitName: string;
  sectionName: string;
  departmentCode: string;
  subjectCode: string;
  facultyName: string;
  dayOfWeek: DayOfWeek;
  entryType: string;
}

export interface HeatmapDayCell {
  pct: number;
  occupiedUnits: number;
  totalUnits: number;
  bookings: HeatmapBookingRef[];
}

export interface HeatmapSlotCell {
  slotNumber: number;
  weeklyAvgPct: number;
  occupiedUnitDays: number;
  totalUnitDays: number;
  byDay: Record<DayOfWeek, HeatmapDayCell>;
}

export interface HeatmapRow {
  id: string;
  category: 'BUILDING' | 'LABORATORY' | 'CLASSROOM';
  label: string;
  sublabel: string;
  building: string;
  unitCount: number;
  totalCapacity: number;
  overallPct: number;
  cells: Record<number, HeatmapSlotCell>;
}

export interface RoomHeatmapSummary {
  overallCampusPct: number;
  classroomsPct: number;
  laboratoriesPct: number;
  peakSlotNumber: number;
  peakSlotLabel: string;
  peakSlotPct: number;
  peakBuilding: string;
  peakBuildingPct: number;
  totalBuildings: number;
  totalClassrooms: number;
  totalLaboratories: number;
}

export interface RoomUtilizationHeatmapResult {
  workingDays: DayOfWeek[];
  teachingSlots: Array<{
    slotNumber: number;
    label: string;
    startTime: string;
    endTime: string;
  }>;
  buildings: string[];
  overviewRows: HeatmapRow[];
  detailRows: HeatmapRow[];
  summary: RoomHeatmapSummary;
}

export function selectLatestActiveVersionIds(versions: HeatmapVersionInput[]): Set<number> {
  const latestBySection = new Map<number, HeatmapVersionInput>();
  for (const v of versions) {
    if (v.status === 'REJECTED' || v.status === 'SUPERSEDED') continue;
    const prev = latestBySection.get(v.sectionId);
    if (!prev || v.versionNumber > prev.versionNumber) {
      latestBySection.set(v.sectionId, v);
    }
  }
  return new Set(Array.from(latestBySection.values()).map((v) => v.id));
}

interface UnitSpec {
  key: string;
  kind: 'CLASSROOM' | 'LABORATORY';
  id: number;
  code: string;
  name: string;
  building: string;
  capacity: number;
}

export function buildRoomUtilizationHeatmap(params: {
  classrooms: HeatmapClassroomInput[];
  laboratories: HeatmapLaboratoryInput[];
  timeSlots: SchedulerTimeSlot[];
  entries: HeatmapEntryInput[];
  workingDays?: DayOfWeek[];
}): RoomUtilizationHeatmapResult {
  const workingDays: DayOfWeek[] = params.workingDays?.length
    ? params.workingDays
    : ['MON', 'TUE', 'WED', 'THU', 'FRI'];

  const teachingSlots = params.timeSlots
    .filter((s) => !s.isBreak)
    .slice()
    .sort((a, b) => a.slotNumber - b.slotNumber)
    .map((s) => ({
      slotNumber: s.slotNumber,
      label: s.label,
      startTime: s.startTime,
      endTime: s.endTime,
    }));

  const units: UnitSpec[] = [
    ...params.classrooms.map((c) => ({
      key: `C:${c.id}`,
      kind: 'CLASSROOM' as const,
      id: c.id,
      code: c.roomNumber,
      name: `${c.roomType.replace(/_/g, ' ')} (${c.roomNumber})`,
      building: c.building,
      capacity: c.capacity,
    })),
    ...params.laboratories.map((l) => ({
      key: `L:${l.id}`,
      kind: 'LABORATORY' as const,
      id: l.id,
      code: l.labCode,
      name: l.name,
      building: l.building,
      capacity: l.capacity,
    })),
  ];

  // Index bookings by unitKey -> day -> slotNumber -> HeatmapBookingRef[]
  const occupancyIndex = new Map<string, HeatmapBookingRef[]>();

  for (const entry of params.entries) {
    if (!workingDays.includes(entry.dayOfWeek)) continue;
    const duration = Math.max(1, entry.durationSlots || 1);

    const matchedUnit = entry.laboratoryId
      ? units.find((u) => u.kind === 'LABORATORY' && u.id === entry.laboratoryId)
      : entry.classroomId
        ? units.find((u) => u.kind === 'CLASSROOM' && u.id === entry.classroomId)
        : undefined;

    if (!matchedUnit) continue;

    for (let offset = 0; offset < duration; offset++) {
      const slotNum = entry.slotNumber + offset;
      const idxKey = `${matchedUnit.key}|${entry.dayOfWeek}|${slotNum}`;
      const list = occupancyIndex.get(idxKey) ?? [];
      list.push({
        unitCode: matchedUnit.code,
        unitName: matchedUnit.name,
        sectionName: entry.sectionName,
        departmentCode: entry.departmentCode,
        subjectCode: entry.subjectCode,
        facultyName: entry.facultyName,
        dayOfWeek: entry.dayOfWeek,
        entryType: entry.entryType,
      });
      occupancyIndex.set(idxKey, list);
    }
  }

  function buildRow(
    id: string,
    category: HeatmapRow['category'],
    label: string,
    sublabel: string,
    building: string,
    groupUnits: UnitSpec[],
  ): HeatmapRow {
    const unitCount = groupUnits.length;
    const totalCapacity = groupUnits.reduce((sum, u) => sum + u.capacity, 0);
    const cells: Record<number, HeatmapSlotCell> = {};

    let rowOccupiedUnitDays = 0;
    let rowTotalUnitDays = 0;

    for (const slot of teachingSlots) {
      const byDay = {} as Record<DayOfWeek, HeatmapDayCell>;
      let slotOccupiedUnitDays = 0;

      for (const day of workingDays) {
        let dayOccupiedCount = 0;
        const dayBookings: HeatmapBookingRef[] = [];

        for (const u of groupUnits) {
          const hits = occupancyIndex.get(`${u.key}|${day}|${slot.slotNumber}`) ?? [];
          if (hits.length > 0) {
            dayOccupiedCount += 1;
            dayBookings.push(...hits);
          }
        }

        const dayPct = unitCount > 0 ? Math.min(100, Math.round((dayOccupiedCount / unitCount) * 100)) : 0;
        byDay[day] = {
          pct: dayPct,
          occupiedUnits: dayOccupiedCount,
          totalUnits: unitCount,
          bookings: dayBookings,
        };

        slotOccupiedUnitDays += dayOccupiedCount;
      }

      const slotTotalUnitDays = unitCount * workingDays.length;
      const weeklyAvgPct =
        slotTotalUnitDays > 0
          ? Math.min(100, Math.round((slotOccupiedUnitDays / slotTotalUnitDays) * 100))
          : 0;

      cells[slot.slotNumber] = {
        slotNumber: slot.slotNumber,
        weeklyAvgPct,
        occupiedUnitDays: slotOccupiedUnitDays,
        totalUnitDays: slotTotalUnitDays,
        byDay,
      };

      rowOccupiedUnitDays += slotOccupiedUnitDays;
      rowTotalUnitDays += slotTotalUnitDays;
    }

    const overallPct =
      rowTotalUnitDays > 0
        ? Math.min(100, Math.round((rowOccupiedUnitDays / rowTotalUnitDays) * 100))
        : 0;

    return {
      id,
      category,
      label,
      sublabel,
      building,
      unitCount,
      totalCapacity,
      overallPct,
      cells,
    };
  }

  const buildingNames = Array.from(new Set(units.map((u) => u.building))).sort();

  const buildingRows: HeatmapRow[] = buildingNames.map((bName) => {
    const bClassrooms = units.filter((u) => u.kind === 'CLASSROOM' && u.building === bName);
    const bLabs = units.filter((u) => u.kind === 'LABORATORY' && u.building === bName);
    const bAll = [...bClassrooms, ...bLabs];
    const parts: string[] = [];
    if (bClassrooms.length > 0) {
      parts.push(`${bClassrooms.length} classroom${bClassrooms.length > 1 ? 's' : ''}`);
    }
    if (bLabs.length > 0) {
      parts.push(`${bLabs.length} lab${bLabs.length > 1 ? 's' : ''}`);
    }
    return buildRow(
      `BLDG:${bName}`,
      'BUILDING',
      bName,
      `${parts.join(' · ')} · ${bAll.reduce((s, u) => s + u.capacity, 0)} seats`,
      bName,
      bAll,
    );
  });

  const labUnits = units.filter((u) => u.kind === 'LABORATORY');
  const labDetailRows: HeatmapRow[] = labUnits.map((l) =>
    buildRow(
      `LAB:${l.id}`,
      'LABORATORY',
      `${l.code} · ${l.name}`,
      `${l.building} · Capacity ${l.capacity}`,
      l.building,
      [l],
    ),
  );

  const classroomDetailRows: HeatmapRow[] = units
    .filter((u) => u.kind === 'CLASSROOM')
    .map((c) =>
      buildRow(
        `ROOM:${c.id}`,
        'CLASSROOM',
        c.code,
        `${c.building} · Capacity ${c.capacity}`,
        c.building,
        [c],
      ),
    );

  const overviewRows: HeatmapRow[] = [...buildingRows, ...labDetailRows];
  const detailRows: HeatmapRow[] = [...classroomDetailRows, ...labDetailRows];

  // Summary computations
  const classroomUnits = units.filter((u) => u.kind === 'CLASSROOM');
  const allClassroomsAggregate = buildRow('ALL_CLASSROOMS', 'CLASSROOM', 'All Classrooms', '', 'Campus', classroomUnits);
  const allLabsAggregate = buildRow('ALL_LABS', 'LABORATORY', 'All Laboratories', '', 'Campus', labUnits);
  const allCampusAggregate = buildRow('ALL_CAMPUS', 'BUILDING', 'All Campus Facilities', '', 'Campus', units);

  let peakSlotNumber = teachingSlots[0]?.slotNumber ?? 1;
  let peakSlotLabel = teachingSlots[0]?.label ?? '';
  let peakSlotPct = -1;

  for (const slot of teachingSlots) {
    const pct = allCampusAggregate.cells[slot.slotNumber]?.weeklyAvgPct ?? 0;
    if (pct > peakSlotPct) {
      peakSlotPct = pct;
      peakSlotNumber = slot.slotNumber;
      peakSlotLabel = slot.label;
    }
  }

  let peakBuilding = buildingRows[0]?.label ?? 'Campus';
  let peakBuildingPct = -1;
  for (const b of buildingRows) {
    if (b.overallPct > peakBuildingPct) {
      peakBuildingPct = b.overallPct;
      peakBuilding = b.label;
    }
  }

  return {
    workingDays,
    teachingSlots,
    buildings: buildingNames,
    overviewRows,
    detailRows,
    summary: {
      overallCampusPct: allCampusAggregate.overallPct,
      classroomsPct: allClassroomsAggregate.overallPct,
      laboratoriesPct: allLabsAggregate.overallPct,
      peakSlotNumber,
      peakSlotLabel,
      peakSlotPct: Math.max(0, peakSlotPct),
      peakBuilding,
      peakBuildingPct: Math.max(0, peakBuildingPct),
      totalBuildings: buildingNames.length,
      totalClassrooms: classroomUnits.length,
      totalLaboratories: labUnits.length,
    },
  };
}
