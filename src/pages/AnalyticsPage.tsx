import { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiFetch } from '../services/api.ts';
import {
  exportAnalyticsCsv,
  exportAnalyticsExcel,
  exportAnalyticsPdf,
} from '../services/exportService.ts';
import { ExportToolbar } from '../components/ExportToolbar.tsx';
import { RoomUtilizationHeatmap } from '../components/RoomUtilizationHeatmap.tsx';
import type { RoomUtilizationHeatmapResult } from '../domain/roomUtilizationHeatmap.ts';

interface AnalyticsData {
  facultyWorkload: Array<{
    name: string;
    employeeCode: string;
    assignedHours: number;
    maxWeeklyHours: number;
    utilizationPct: number;
  }>;
  classroomUtilization: Array<{
    roomNumber: string;
    building: string;
    capacity: number;
    usedHours: number;
    availableHours: number;
    utilizationPct: number;
  }>;
  labUtilization: Array<{
    labCode: string;
    name: string;
    capacity: number;
    usedHours: number;
    availableHours: number;
    utilizationPct: number;
  }>;
  roomHeatmap?: RoomUtilizationHeatmapResult;
  approvalFunnel: Array<{ stage: string; count: number }>;
  subjectDistribution: Array<{ category: string; subjectsCount: number; weeklyHours: number }>;
  deptComparison: Array<{ department: string; versions: number; avgQuality: number; published: number }>;
}

export function AnalyticsPage() {
  const [data, setData] = useState<AnalyticsData | null>(null);

  useEffect(() => {
    apiFetch<AnalyticsData>('/api/reports/analytics').then(setData);
  }, []);

  if (!data) {
    return <div className="p-6 text-xs text-[#667085]">Computing institutional analytics...</div>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#142B4A]">
            Institutional Reports & Scheduling Analytics
          </h1>
          <p className="text-xs text-[#667085] mt-0.5">
            Live database metrics covering faculty workloads, room utilization, subject distribution, and approval pipeline velocity.
          </p>
        </div>
      </div>

      <ExportToolbar
        label="Export Institutional Analytics Report"
        contextText={`${data.facultyWorkload.length} faculty · ${data.classroomUtilization.length} classrooms · ${data.labUtilization.length} laboratories`}
        onExportPdf={() =>
          exportAnalyticsPdf(
            'Institutional Reports & Scheduling Analytics',
            'Faculty Workload, Room & Laboratory Utilization, and Department Summary',
            data,
          )
        }
        onExportExcel={() =>
          exportAnalyticsExcel(
            'smarttime_institutional_analytics',
            'Institutional Reports & Scheduling Analytics',
            'Faculty Workload, Room & Laboratory Utilization, and Department Summary',
            data,
          )
        }
        onExportCsv={() => exportAnalyticsCsv('smarttime_institutional_analytics', data)}
        onPrint={() => window.print()}
      />

      {data.roomHeatmap && <RoomUtilizationHeatmap heatmap={data.roomHeatmap} />}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-[#E4E7EC] rounded-lg p-5 space-y-3">
          <h2 className="text-sm font-semibold text-[#142B4A]">
            Faculty Workload vs Policy Ceiling (Hours/Week)
          </h2>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.facultyWorkload} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E4E7EC" />
                <XAxis
                  dataKey="name"
                  interval={0}
                  tick={{ fontSize: 10 }}
                  tickFormatter={(v: string) => v.split(' ').slice(-1)[0]}
                />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="assignedHours" name="Assigned Hrs" fill="#142B4A" radius={[4, 4, 0, 0]} />
                <Bar dataKey="maxWeeklyHours" name="Max Weekly Hrs" fill="#CBD5E1" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white border border-[#E4E7EC] rounded-lg p-5 space-y-3">
          <h2 className="text-sm font-semibold text-[#142B4A]">
            Five-Stage Approval Pipeline Distribution
          </h2>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.approvalFunnel} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E4E7EC" />
                <XAxis
                  dataKey="stage"
                  interval={0}
                  tick={{ fontSize: 10 }}
                  tickFormatter={(v: string) => v.replace('Draft / Correction', 'Draft')}
                />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="count" name="Timetable Versions" fill="#168C88" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-[#E4E7EC] rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-[#E4E7EC]">
            <h2 className="text-sm font-semibold text-[#142B4A]">
              Classroom Utilization Report
            </h2>
          </div>
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#F9FAFB] border-b border-[#E4E7EC] text-[11px] font-semibold text-[#667085] uppercase">
                <th className="px-4 py-2.5">Room</th>
                <th className="px-4 py-2.5">Capacity</th>
                <th className="px-4 py-2.5">Used / Avail Hrs</th>
                <th className="px-4 py-2.5">Utilization</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E7EC]">
              {data.classroomUtilization.map((r) => (
                <tr key={r.roomNumber}>
                  <td className="px-4 py-2.5 font-mono font-semibold text-[#142B4A]">{r.roomNumber}</td>
                  <td className="px-4 py-2.5 font-mono tabular-nums">{r.capacity}</td>
                  <td className="px-4 py-2.5 font-mono tabular-nums">
                    {r.usedHours} / {r.availableHours}
                  </td>
                  <td className="px-4 py-2.5 font-mono tabular-nums text-[#355C7D] font-semibold">
                    {r.utilizationPct}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="bg-white border border-[#E4E7EC] rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-[#E4E7EC]">
            <h2 className="text-sm font-semibold text-[#142B4A]">
              Laboratory Utilization & Subject Mix
            </h2>
          </div>
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#F9FAFB] border-b border-[#E4E7EC] text-[11px] font-semibold text-[#667085] uppercase">
                <th className="px-4 py-2.5">Lab Code</th>
                <th className="px-4 py-2.5">Facility</th>
                <th className="px-4 py-2.5">Used Hrs</th>
                <th className="px-4 py-2.5">Utilization</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E7EC]">
              {data.labUtilization.map((l) => (
                <tr key={l.labCode}>
                  <td className="px-4 py-2.5 font-mono font-semibold text-[#168C88]">{l.labCode}</td>
                  <td className="px-4 py-2.5">{l.name}</td>
                  <td className="px-4 py-2.5 font-mono tabular-nums">{l.usedHours}</td>
                  <td className="px-4 py-2.5 font-mono tabular-nums text-[#142B4A] font-semibold">
                    {l.utilizationPct}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
