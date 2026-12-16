import { useEffect, useMemo, useState } from 'react';
import { Building2, Clock, FlaskConical, Layers } from 'lucide-react';
import type {
  HeatmapBookingRef,
  HeatmapRow,
  RoomUtilizationHeatmapResult,
} from '../domain/roomUtilizationHeatmap.ts';
import type { DayOfWeek } from '../domain/types.ts';

interface RoomUtilizationHeatmapProps {
  heatmap: RoomUtilizationHeatmapResult;
}

type DayScope = 'ALL_WEEK' | DayOfWeek;
type ViewGranularity = 'OVERVIEW' | 'DETAILED';

const DAY_LABELS: Record<DayOfWeek, string> = {
  MON: 'Monday',
  TUE: 'Tuesday',
  WED: 'Wednesday',
  THU: 'Thursday',
  FRI: 'Friday',
  SAT: 'Saturday',
};

function getHeatCellClasses(pct: number, isSelected: boolean): string {
  const ring = isSelected ? 'ring-2 ring-[#175CD3] ring-offset-1' : '';
  if (pct >= 90) {
    return `bg-[#142B4A] text-white border-[#0F213A] hover:bg-[#1E3D66] ${ring}`;
  }
  if (pct >= 70) {
    return `bg-[#168C88] text-white border-[#137975] hover:bg-[#137975] ${ring}`;
  }
  if (pct >= 40) {
    return `bg-[#CCFBF1] text-[#115E59] border-[#99F6E4] hover:bg-[#99F6E4] ${ring}`;
  }
  if (pct > 0) {
    return `bg-[#F0FDF9] text-[#0E7490] border-[#CCFBF1] hover:bg-[#CCFBF1] ${ring}`;
  }
  return `bg-[#F9FAFB] text-[#98A2B3] border-[#E4E7EC] hover:border-[#CBD5E1] ${ring}`;
}

export function RoomUtilizationHeatmap({ heatmap }: RoomUtilizationHeatmapProps) {
  const [granularity, setGranularity] = useState<ViewGranularity>('OVERVIEW');
  const [dayScope, setDayScope] = useState<DayScope>('ALL_WEEK');
  const [facilityFilter, setFacilityFilter] = useState<string>('ALL');

  const baseRows = granularity === 'OVERVIEW' ? heatmap.overviewRows : heatmap.detailRows;

  const filteredRows = useMemo(() => {
    return baseRows.filter((row) => {
      if (facilityFilter === 'ALL') return true;
      if (facilityFilter === 'BUILDINGS_ONLY') return row.category === 'BUILDING';
      if (facilityFilter === 'LABS_ONLY') return row.category === 'LABORATORY';
      if (facilityFilter === 'CLASSROOMS_ONLY') return row.category === 'CLASSROOM';
      return row.building === facilityFilter;
    });
  }, [baseRows, facilityFilter]);

  const [selectedCell, setSelectedCell] = useState<{
    rowId: string;
    slotNumber: number;
  }>({
    rowId: heatmap.overviewRows[0]?.id ?? '',
    slotNumber: heatmap.summary.peakSlotNumber || heatmap.teachingSlots[0]?.slotNumber || 1,
  });

  useEffect(() => {
    if (!filteredRows.some((r) => r.id === selectedCell.rowId)) {
      if (filteredRows[0]) {
        setSelectedCell((prev) => ({ ...prev, rowId: filteredRows[0].id }));
      }
    }
  }, [filteredRows, selectedCell.rowId]);

  const selectedRow: HeatmapRow | undefined =
    filteredRows.find((r) => r.id === selectedCell.rowId) ?? filteredRows[0];
  const selectedSlot =
    heatmap.teachingSlots.find((s) => s.slotNumber === selectedCell.slotNumber) ??
    heatmap.teachingSlots[0];
  const selectedSlotData =
    selectedRow && selectedSlot ? selectedRow.cells[selectedSlot.slotNumber] : undefined;

  const selectedBookings: HeatmapBookingRef[] = useMemo(() => {
    if (!selectedSlotData) return [];
    if (dayScope !== 'ALL_WEEK') {
      return selectedSlotData.byDay[dayScope]?.bookings ?? [];
    }
    return heatmap.workingDays.flatMap(
      (d) => selectedSlotData.byDay[d]?.bookings ?? [],
    );
  }, [selectedSlotData, dayScope, heatmap.workingDays]);

  return (
    <div className="bg-white border border-[#E4E7EC] rounded-lg p-5 space-y-5">
      {/* Section Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-[#142B4A]">
            Campus Buildings &amp; Laboratories Hourly Occupancy Heatmap
          </h2>
          <p className="text-xs text-[#667085] mt-0.5">
            Hour-by-hour space utilization across academic blocks and specialized labs. Click any time cell to inspect room-level bookings.
          </p>
        </div>

        {/* Granularity & Facility Filters */}
        <div className="flex flex-wrap items-center gap-2 no-print">
          <div className="flex items-center gap-1 p-1 bg-[#F5F7FA] border border-[#E4E7EC] rounded-md">
            <button
              type="button"
              onClick={() => setGranularity('OVERVIEW')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                granularity === 'OVERVIEW'
                  ? 'bg-[#142B4A] text-white'
                  : 'text-[#667085] hover:text-[#142B4A]'
              }`}
            >
              <Building2 className="w-3.5 h-3.5" />
              <span>Buildings &amp; Labs</span>
            </button>
            <button
              type="button"
              onClick={() => setGranularity('DETAILED')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                granularity === 'DETAILED'
                  ? 'bg-[#142B4A] text-white'
                  : 'text-[#667085] hover:text-[#142B4A]'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Individual Rooms &amp; Labs</span>
            </button>
          </div>

          <select
            aria-label="Filter heatmap by building or facility type"
            value={facilityFilter}
            onChange={(e) => setFacilityFilter(e.target.value)}
            className="px-3 py-1.5 text-xs font-medium bg-white border border-[#D0D5DD] rounded-md text-[#202A36]"
          >
            <option value="ALL">All Campus Facilities</option>
            {granularity === 'OVERVIEW' ? (
              <option value="BUILDINGS_ONLY">Campus Buildings Only</option>
            ) : (
              <option value="CLASSROOMS_ONLY">Lecture Classrooms Only</option>
            )}
            <option value="LABS_ONLY">Laboratories Only</option>
            {heatmap.buildings.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-3.5 rounded-md bg-[#F9FAFB] border border-[#E4E7EC]">
          <div className="text-[11px] font-medium text-[#667085]">Overall Campus Occupancy</div>
          <div className="text-xl font-bold font-mono text-[#142B4A] tabular-nums mt-0.5">
            {heatmap.summary.overallCampusPct}%
          </div>
          <div className="text-[11px] text-[#667085] mt-0.5">
            {heatmap.summary.totalBuildings} buildings · {heatmap.summary.totalClassrooms + heatmap.summary.totalLaboratories} spaces
          </div>
        </div>

        <div className="p-3.5 rounded-md bg-[#F9FAFB] border border-[#E4E7EC]">
          <div className="text-[11px] font-medium text-[#667085]">Lecture Classrooms</div>
          <div className="text-xl font-bold font-mono text-[#355C7D] tabular-nums mt-0.5">
            {heatmap.summary.classroomsPct}%
          </div>
          <div className="text-[11px] text-[#667085] mt-0.5">
            Across {heatmap.summary.totalClassrooms} lecture halls
          </div>
        </div>

        <div className="p-3.5 rounded-md bg-[#F9FAFB] border border-[#E4E7EC]">
          <div className="text-[11px] font-medium text-[#667085]">Campus Laboratories</div>
          <div className="text-xl font-bold font-mono text-[#168C88] tabular-nums mt-0.5">
            {heatmap.summary.laboratoriesPct}%
          </div>
          <div className="text-[11px] text-[#667085] mt-0.5">
            Across {heatmap.summary.totalLaboratories} specialized labs
          </div>
        </div>

        <div className="p-3.5 rounded-md bg-[#F9FAFB] border border-[#E4E7EC]">
          <div className="text-[11px] font-medium text-[#667085]">Peak Occupancy Window</div>
          <div className="text-xl font-bold font-mono text-[#142B4A] tabular-nums mt-0.5">
            Slot {heatmap.summary.peakSlotNumber} ({heatmap.summary.peakSlotPct}%)
          </div>
          <div className="text-[11px] text-[#667085] truncate mt-0.5">
            {heatmap.summary.peakSlotLabel} · Peak: {heatmap.summary.peakBuilding}
          </div>
        </div>
      </div>

      {/* Day Scope Tabs + Intensity Legend */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F5F7FA] border border-[#E4E7EC] rounded-md no-print">
          <button
            type="button"
            onClick={() => setDayScope('ALL_WEEK')}
            className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
              dayScope === 'ALL_WEEK'
                ? 'bg-white text-[#142B4A] shadow-xs border border-[#E4E7EC]'
                : 'text-[#667085] hover:text-[#142B4A]'
            }`}
          >
            Weekly Avg (Mon–Fri)
          </button>
          {heatmap.workingDays.map((day) => (
            <button
              key={day}
              type="button"
              onClick={() => setDayScope(day)}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                dayScope === day
                  ? 'bg-white text-[#142B4A] shadow-xs border border-[#E4E7EC]'
                  : 'text-[#667085] hover:text-[#142B4A]'
              }`}
            >
              {day}
            </button>
          ))}
        </div>

        {/* Occupancy Intensity Scale */}
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#475467]">
          <span className="font-medium text-[#667085]">Occupancy Scale:</span>
          <span className="inline-flex items-center gap-1">
            <span className="w-3 h-3 rounded-xs bg-[#F9FAFB] border border-[#E4E7EC]" />
            <span>0%</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-3 h-3 rounded-xs bg-[#F0FDF9] border border-[#CCFBF1]" />
            <span>1–39%</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-3 h-3 rounded-xs bg-[#CCFBF1] border border-[#99F6E4]" />
            <span>40–69%</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-3 h-3 rounded-xs bg-[#168C88]" />
            <span>70–89%</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-3 h-3 rounded-xs bg-[#142B4A]" />
            <span>90–100%</span>
          </span>
        </div>
      </div>

      {/* Heatmap Matrix Grid */}
      <div className="overflow-x-auto border border-[#E4E7EC] rounded-lg">
        <table className="w-full border-collapse min-w-[820px] text-left">
          <thead>
            <tr className="bg-[#142B4A] text-white text-xs">
              <th className="px-3.5 py-2.5 font-semibold w-64 border-r border-white/15">
                {granularity === 'OVERVIEW'
                  ? 'Campus Building / Laboratory'
                  : 'Room / Laboratory Facility'}
              </th>
              <th className="px-3 py-2.5 font-semibold w-24 text-right border-r border-white/15">
                {dayScope === 'ALL_WEEK' ? 'Avg Rate' : `${dayScope} Rate`}
              </th>
              {heatmap.teachingSlots.map((slot) => (
                <th
                  key={slot.slotNumber}
                  className="px-2 py-2.5 font-semibold text-center border-r border-white/15 last:border-r-0"
                >
                  <div>Slot {slot.slotNumber}</div>
                  <div className="text-[10px] font-normal text-white/80 font-mono tabular-nums">
                    {slot.startTime}–{slot.endTime}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E4E7EC] text-xs">
            {filteredRows.length === 0 ? (
              <tr>
                <td
                  colSpan={2 + heatmap.teachingSlots.length}
                  className="px-4 py-8 text-center text-xs text-[#667085]"
                >
                  No campus buildings or laboratories match the active filter.
                </td>
              </tr>
            ) : (
              filteredRows.map((row) => {
                // Compute row rate for chosen dayScope
                const rowRate =
                  dayScope === 'ALL_WEEK'
                    ? row.overallPct
                    : (() => {
                        let occ = 0;
                        let tot = 0;
                        for (const s of heatmap.teachingSlots) {
                          const dc = row.cells[s.slotNumber]?.byDay[dayScope];
                          if (dc) {
                            occ += dc.occupiedUnits;
                            tot += dc.totalUnits;
                          }
                        }
                        return tot > 0 ? Math.min(100, Math.round((occ / tot) * 100)) : 0;
                      })();

                return (
                  <tr key={row.id} className="hover:bg-[#FCFCFD]">
                    <td className="px-3.5 py-2.5 border-r border-[#E4E7EC] bg-[#FCFCFD]">
                      <div className="flex items-center gap-2">
                        {row.category === 'LABORATORY' ? (
                          <FlaskConical className="w-3.5 h-3.5 text-[#168C88] shrink-0" />
                        ) : (
                          <Building2 className="w-3.5 h-3.5 text-[#355C7D] shrink-0" />
                        )}
                        <div className="min-w-0">
                          <div className="font-semibold text-[#142B4A] truncate max-w-[210px]">
                            {row.label}
                          </div>
                          <div className="text-[11px] text-[#667085] truncate max-w-[210px]">
                            {row.sublabel}
                          </div>
                        </div>
                      </div>
                    </td>

                    <td className="px-3 py-2.5 border-r border-[#E4E7EC] text-right font-mono font-bold tabular-nums text-[#142B4A]">
                      {rowRate}%
                    </td>

                    {heatmap.teachingSlots.map((slot) => {
                      const slotCell = row.cells[slot.slotNumber];
                      const pct =
                        dayScope === 'ALL_WEEK'
                          ? slotCell?.weeklyAvgPct ?? 0
                          : slotCell?.byDay[dayScope]?.pct ?? 0;
                      const ratioText =
                        dayScope === 'ALL_WEEK'
                          ? `${slotCell?.occupiedUnitDays ?? 0}/${slotCell?.totalUnitDays ?? 0}`
                          : `${slotCell?.byDay[dayScope]?.occupiedUnits ?? 0}/${slotCell?.byDay[dayScope]?.totalUnits ?? 0}`;

                      const isSelected =
                        selectedRow?.id === row.id &&
                        selectedSlot?.slotNumber === slot.slotNumber;

                      return (
                        <td
                          key={slot.slotNumber}
                          className="p-1.5 border-r border-[#E4E7EC] last:border-r-0"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedCell({ rowId: row.id, slotNumber: slot.slotNumber })
                            }
                            aria-label={`${row.label} Slot ${slot.slotNumber} (${slot.label}): ${pct}% occupancy`}
                            className={`w-full py-2 px-1.5 rounded border text-center transition-all ${getHeatCellClasses(pct, isSelected)}`}
                          >
                            <div className="text-xs font-mono font-bold tabular-nums leading-tight">
                              {pct}%
                            </div>
                            <div className="text-[10px] font-mono tabular-nums opacity-85 mt-0.5">
                              {ratioText}
                            </div>
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Hourly Cell Occupancy Inspector */}
      {selectedRow && selectedSlot && selectedSlotData && (
        <div className="p-4 rounded-lg bg-[#F9FAFB] border border-[#E4E7EC] space-y-3.5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-1.5 text-[11px] font-mono font-bold uppercase tracking-wider text-[#355C7D]">
                <Clock className="w-3.5 h-3.5" />
                <span>Hourly Occupancy Inspector</span>
              </div>
              <h3 className="text-sm font-bold text-[#142B4A] mt-0.5">
                {selectedRow.label} · Slot {selectedSlot.slotNumber} ({selectedSlot.label})
              </h3>
              <p className="text-xs text-[#667085]">
                {dayScope === 'ALL_WEEK'
                  ? `Weekly average occupancy: ${selectedSlotData.weeklyAvgPct}% (${selectedSlotData.occupiedUnitDays} of ${selectedSlotData.totalUnitDays} room-periods booked)`
                  : `${DAY_LABELS[dayScope]} occupancy: ${selectedSlotData.byDay[dayScope]?.pct ?? 0}% (${selectedSlotData.byDay[dayScope]?.occupiedUnits ?? 0} of ${selectedSlotData.byDay[dayScope]?.totalUnits ?? 0} spaces booked)`}
              </p>
            </div>
          </div>

          {/* Mon-Fri Weekday Occupancy Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {heatmap.workingDays.map((day) => {
              const dc = selectedSlotData.byDay[day];
              return (
                <div
                  key={day}
                  className={`p-2.5 rounded-md border bg-white ${
                    dayScope === day ? 'border-[#142B4A] ring-1 ring-[#142B4A]/20' : 'border-[#E4E7EC]'
                  }`}
                >
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-[#142B4A]">{DAY_LABELS[day]}</span>
                    <span className="font-mono font-bold text-[#168C88] tabular-nums">
                      {dc?.pct ?? 0}%
                    </span>
                  </div>
                  <div className="w-full h-1.5 bg-[#F2F4F7] rounded-full overflow-hidden mt-1.5">
                    <div
                      className="h-full bg-[#168C88]"
                      style={{ width: `${dc?.pct ?? 0}%` }}
                    />
                  </div>
                  <div className="text-[10px] font-mono text-[#667085] tabular-nums mt-1">
                    {dc?.occupiedUnits ?? 0}/{dc?.totalUnits ?? 0} occupied
                  </div>
                </div>
              );
            })}
          </div>

          {/* Booked Sessions List */}
          <div className="space-y-1.5">
            <div className="text-xs font-semibold text-[#142B4A]">
              Active Room &amp; Lab Allocations ({selectedBookings.length})
            </div>
            {selectedBookings.length === 0 ? (
              <p className="text-xs text-[#667085] bg-white border border-[#E4E7EC] rounded-md p-3">
                No classes or lab sessions scheduled in {selectedRow.label} during Slot {selectedSlot.slotNumber}
                {dayScope === 'ALL_WEEK' ? ' across Monday–Friday.' : ` on ${DAY_LABELS[dayScope]}.`}
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {selectedBookings.map((b, idx) => (
                  <div
                    key={`${b.unitCode}-${b.dayOfWeek}-${idx}`}
                    className="p-2.5 rounded-md bg-white border border-[#E4E7EC] flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-[#142B4A] truncate">
                        <span className="font-mono text-[#168C88]">{b.unitCode}</span> · {b.sectionName} ({b.subjectCode})
                      </div>
                      <div className="text-[11px] text-[#667085] truncate">
                        {b.facultyName || 'Staff'} · {b.departmentCode}
                      </div>
                    </div>
                    <span className="px-1.5 py-0.5 text-[10px] font-mono font-semibold bg-[#F2F4F7] text-[#344054] rounded border border-[#E4E7EC] shrink-0">
                      {b.dayOfWeek}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
