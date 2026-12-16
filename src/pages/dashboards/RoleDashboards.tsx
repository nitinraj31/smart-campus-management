import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  FileCheck2,
  GitBranch,
  Layers,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../../context/AuthContext.tsx';
import { apiFetch } from '../../services/api.ts';
import { StatusLabel } from '../../components/StatusLabel.tsx';

interface DashboardData {
  roleCode: string;
  metrics: {
    departmentsCount: number;
    facultyCount: number;
    subjectsCount: number;
    sectionsCount: number;
    classroomsCount: number;
    laboratoriesCount: number;
    sharedResourcesCount: number;
    crossDepartmentConflicts: number;
    publishedCount: number;
  };
  versions: Array<{
    id: number;
    title: string;
    departmentCode: string;
    departmentName: string;
    sectionName: string;
    versionNumber: number;
    status: string;
    qualityScore: number;
    conflictCount: number;
    updatedAt: string;
  }>;
  deptSummaries: Array<{
    id: number;
    code: string;
    name: string;
    headName: string;
    sectionsCount: number;
    facultyCount: number;
    subjectsCount: number;
    published: number;
    inReview: number;
    drafts: number;
    avgQuality: number;
  }>;
  facultyWorkloads: Array<{
    id: number;
    name: string;
    designation: string;
    departmentCode: string;
    assignedHours: number;
    maxWeeklyHours: number;
    utilizationPct: number;
  }>;
  crossConflicts: Array<{ type: string; key: string; sections: string[] }>;
}

function MetricCard({
  label,
  value,
  subtext,
}: {
  label: string;
  value: string | number;
  subtext: string;
}) {
  return (
    <div className="bg-white border border-[#E4E7EC] rounded-lg p-4">
      <div className="text-xs font-medium text-[#667085]">{label}</div>
      <div className="text-2xl font-bold text-[#142B4A] font-mono tabular-nums mt-1">
        {value}
      </div>
      <div className="text-xs text-[#667085] mt-1">{subtext}</div>
    </div>
  );
}

export function RoleDashboards() {
  const { session } = useAuth();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    apiFetch<DashboardData>('/api/dashboard')
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load dashboard'))
      .finally(() => setLoading(false));
  }, [session?.user.roleCode]);

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-8 w-64 bg-[#E4E7EC] rounded animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 bg-white border border-[#E4E7EC] rounded-lg" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="p-4 rounded-lg bg-[#FEF3F2] border border-[#FECDCA] text-sm text-[#B42318]">
        {error || 'Unable to load dashboard data.'}
      </div>
    );
  }

  const role = session!.user.roleCode;

  // 1. DEPARTMENT TIMETABLE COORDINATOR DASHBOARD
  if (role === 'DEPT_COORDINATOR') {
    const corrections = data.versions.filter(
      (v) => v.status === 'RETURNED_FOR_CORRECTION' || v.status === 'REJECTED',
    );
    const totalConflicts = data.versions.reduce((a, v) => a + v.conflictCount, 0);

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-[#142B4A]">
              Department Timetable Workspace · {session!.user.departmentCode}
            </h1>
            <p className="text-xs text-[#667085] mt-0.5">
              Manage curriculum subjects, faculty allocations, constraint optimization, and submissions.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Link
              to="/resources"
              className="px-3.5 py-2 text-xs font-medium bg-white border border-[#D0D5DD] text-[#202A36] rounded-md hover:bg-[#F5F7FA]"
            >
              Manage Faculty & Subjects
            </Link>
            <Link
              to="/workspace"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#142B4A] text-white rounded-md hover:bg-[#1E3D66]"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Open AI Timetable Studio</span>
            </Link>
          </div>
        </div>

        {corrections.length > 0 && (
          <div className="p-4 bg-[#FEF3F2] border border-[#FECDCA] rounded-lg flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <AlertTriangle className="w-4 h-4 text-[#B42318]" />
              <div className="text-xs text-[#B42318]">
                <span className="font-semibold">{corrections.length} submission(s) returned</span> for revision. Review remarks and resubmit through Stage 1.
              </div>
            </div>
            <Link
              to={`/workspace?versionId=${corrections[0].id}`}
              className="text-xs font-semibold text-[#B42318] underline"
            >
              Revise Now
            </Link>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <MetricCard label="Department Subjects" value={data.metrics.subjectsCount} subtext="Theory & practical courses" />
          <MetricCard label="Department Faculty" value={data.metrics.facultyCount} subtext="Active teaching staff" />
          <MetricCard label="Active Sections" value={data.metrics.sectionsCount} subtext="Odd Semester 2026-27" />
          <MetricCard label="Detected Conflicts" value={totalConflicts} subtext="Across department versions" />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 bg-white border border-[#E4E7EC] rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E4E7EC] flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#142B4A]">
                Department Timetable Versions & Submission Status
              </h2>
              <Link to="/workspace" className="text-xs font-medium text-[#168C88] hover:underline">
                Edit Schedules
              </Link>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#F9FAFB] border-b border-[#E4E7EC] text-[11px] font-semibold text-[#667085] uppercase">
                    <th className="px-4 py-2.5">Section / Title</th>
                    <th className="px-4 py-2.5">Ver</th>
                    <th className="px-4 py-2.5">Quality</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E7EC] text-xs">
                  {data.versions.map((v) => (
                    <tr key={v.id} className="hover:bg-[#F9FAFB]">
                      <td className="px-4 py-3 font-medium text-[#202A36]">
                        <div>{v.sectionName}</div>
                        <div className="text-[11px] text-[#667085]">{v.title}</div>
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums">v{v.versionNumber}</td>
                      <td className="px-4 py-3 font-mono tabular-nums font-semibold text-[#142B4A]">
                        {v.qualityScore}/100
                      </td>
                      <td className="px-4 py-3">
                        <StatusLabel status={v.status} />
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Link
                          to={`/workspace?versionId=${v.id}`}
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#355C7D] hover:text-[#142B4A]"
                        >
                          <span>Open</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white border border-[#E4E7EC] rounded-lg p-4 space-y-3">
            <h2 className="text-sm font-semibold text-[#142B4A]">
              Department Faculty Load Summary
            </h2>
            <div className="space-y-3">
              {data.facultyWorkloads.map((fw) => (
                <div key={fw.id} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[#202A36] truncate">{fw.name}</span>
                    <span className="font-mono tabular-nums text-[#667085]">
                      {fw.assignedHours}/{fw.maxWeeklyHours} hrs
                    </span>
                  </div>
                  <div className="h-2 bg-[#F2F4F7] rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        fw.utilizationPct > 100 ? 'bg-[#D92D20]' : 'bg-[#168C88]'
                      }`}
                      style={{ width: `${Math.min(100, fw.utilizationPct)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 2. INSTITUTE TIMETABLE COORDINATOR DASHBOARD
  if (role === 'INSTITUTE_COORDINATOR') {
    const pendingReview = data.versions.filter(
      (v) => v.status === 'SUBMITTED_TO_INSTITUTE' || v.status === 'INSTITUTE_REVIEW',
    );

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-[#142B4A]">
              Institute-Wide Coordination Desk
            </h1>
            <p className="text-xs text-[#667085] mt-0.5">
              Coordinate shared lecture halls, central laboratories, cross-department faculty, and Stage 2 verification.
            </p>
          </div>
          <Link
            to="/approvals"
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#142B4A] text-white rounded-md hover:bg-[#1E3D66]"
          >
            <FileCheck2 className="w-3.5 h-3.5" />
            <span>Review Pending Submissions ({pendingReview.length})</span>
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <MetricCard label="Pending Institute Review" value={pendingReview.length} subtext="Awaiting coordination sign-off" />
          <MetricCard label="Shared Rooms & Labs" value={data.metrics.sharedResourcesCount} subtext="Cross-department facilities" />
          <MetricCard label="Cross-Dept Conflicts" value={data.metrics.crossDepartmentConflicts} subtext="Active collision monitor" />
          <MetricCard label="Academic Departments" value={data.metrics.departmentsCount} subtext="All active engineering units" />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white border border-[#E4E7EC] rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E4E7EC] flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#142B4A]">
                Department Submission Pipeline
              </h2>
              <Link to="/explorer" className="text-xs font-medium text-[#168C88] hover:underline">
                Resource Views
              </Link>
            </div>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F9FAFB] border-b border-[#E4E7EC] text-[11px] font-semibold text-[#667085] uppercase">
                  <th className="px-4 py-2.5">Department</th>
                  <th className="px-4 py-2.5">Sections</th>
                  <th className="px-4 py-2.5">In Review</th>
                  <th className="px-4 py-2.5">Published</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E7EC]">
                {data.deptSummaries.map((d) => (
                  <tr key={d.id}>
                    <td className="px-4 py-3 font-medium text-[#202A36]">
                      {d.code} — {d.name}
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums">{d.sectionsCount}</td>
                    <td className="px-4 py-3 font-mono tabular-nums text-[#B54708]">{d.inReview}</td>
                    <td className="px-4 py-3 font-mono tabular-nums text-[#175CD3]">{d.published}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="bg-white border border-[#E4E7EC] rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[#142B4A]">
                Cross-Department Conflict Diagnostic
              </h2>
              <Link
                to="/conflicts"
                className="text-xs font-medium text-[#168C88] hover:underline font-mono tabular-nums"
              >
                {data.crossConflicts.length} collisions · Matrix
              </Link>
            </div>
            {data.crossConflicts.length === 0 ? (
              <div className="p-6 rounded-md bg-[#ECFDF3] border border-[#ABEFC6] flex items-center gap-3 text-xs text-[#027A48]">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  Zero cross-department faculty, classroom, or laboratory collisions detected across active schedules.
                </span>
              </div>
            ) : (
              <div className="space-y-2">
                {data.crossConflicts.map((c, idx) => (
                  <div key={idx} className="p-3 rounded-md bg-[#FEF3F2] border border-[#FECDCA] text-xs text-[#B42318]">
                    {c.type} overlap ({c.key}) across: {c.sections.join(', ')}
                  </div>
                ))}
              </div>
            )}

            <div className="pt-2 border-t border-[#E4E7EC]">
              <h3 className="text-xs font-semibold text-[#202A36] mb-2">
                Awaiting Your Review
              </h3>
              {pendingReview.length === 0 ? (
                <p className="text-xs text-[#667085]">No pending submissions in Stage 2 queue.</p>
              ) : (
                <div className="space-y-2">
                  {pendingReview.map((v) => (
                    <Link
                      key={v.id}
                      to={`/approvals?versionId=${v.id}`}
                      className="flex items-center justify-between p-2.5 rounded-md border border-[#E4E7EC] hover:border-[#168C88]"
                    >
                      <div>
                        <div className="text-xs font-semibold text-[#142B4A]">{v.title}</div>
                        <div className="text-[11px] text-[#667085]">{v.departmentName}</div>
                      </div>
                      <StatusLabel status={v.status} />
                    </Link>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 3. HEAD OF DEPARTMENT (HOD) DASHBOARD
  if (role === 'HOD') {
    const pendingHod = data.versions.filter(
      (v) => v.status === 'FORWARDED_TO_HOD' || v.status === 'HOD_REVIEW',
    );

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-[#142B4A]">
              Head of Department Verification · {session!.user.departmentCode}
            </h1>
            <p className="text-xs text-[#667085] mt-0.5">
              Audit department subject hour distribution, faculty workload balance, and authorize Stage 3 approvals.
            </p>
          </div>
          <Link
            to="/approvals"
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#142B4A] text-white rounded-md hover:bg-[#1E3D66]"
          >
            <FileCheck2 className="w-3.5 h-3.5" />
            <span>HOD Approval Queue ({pendingHod.length})</span>
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <MetricCard label="Pending HOD Sign-Off" value={pendingHod.length} subtext="Forwarded by Institute Coord" />
          <MetricCard label="Department Faculty" value={data.metrics.facultyCount} subtext="Workload monitored" />
          <MetricCard label="Department Subjects" value={data.metrics.subjectsCount} subtext="Mandatory credit coverage" />
          <MetricCard label="Published Sections" value={data.versions.filter((v) => v.status === 'PUBLISHED').length} subtext="Authorized schedules" />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white border border-[#E4E7EC] rounded-lg p-4 space-y-3">
            <h2 className="text-sm font-semibold text-[#142B4A]">
              Faculty Weekly Workload Verification
            </h2>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.facultyWorkloads} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E4E7EC" />
                  <XAxis dataKey="name" interval={0} tick={{ fontSize: 10 }} tickFormatter={(v: string) => v.split(' ').slice(-1)[0]} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="assignedHours" name="Assigned Hrs" fill="#142B4A" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="maxWeeklyHours" name="Max Limit" fill="#CBD5E1" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="bg-white border border-[#E4E7EC] rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E4E7EC]">
              <h2 className="text-sm font-semibold text-[#142B4A]">
                Department Timetable Verification Queue
              </h2>
            </div>
            <div className="divide-y divide-[#E4E7EC]">
              {data.versions.map((v) => (
                <div key={v.id} className="p-4 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold text-[#142B4A]">{v.title}</div>
                    <div className="text-[11px] text-[#667085] mt-0.5 font-mono tabular-nums">
                      v{v.versionNumber} · Score {v.qualityScore}/100 · Conflicts: {v.conflictCount}
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <StatusLabel status={v.status} />
                    <Link
                      to={`/approvals?versionId=${v.id}`}
                      className="text-xs font-semibold text-[#168C88] hover:underline"
                    >
                      Review
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 4. ACADEMIC DEAN DASHBOARD
  if (role === 'ACADEMIC_DEAN') {
    const pendingDean = data.versions.filter(
      (v) => v.status === 'FORWARDED_TO_DEAN' || v.status === 'DEAN_REVIEW',
    );

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-[#142B4A]">
              Academic Dean · Compliance & Quality Oversight
            </h1>
            <p className="text-xs text-[#667085] mt-0.5">
              Compare departmental scheduling quality, verify academic calendar compliance, and endorse schedules for Principal sign-off.
            </p>
          </div>
          <Link
            to="/approvals"
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#142B4A] text-white rounded-md hover:bg-[#1E3D66]"
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Dean Compliance Queue ({pendingDean.length})</span>
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <MetricCard label="Awaiting Dean Endorsement" value={pendingDean.length} subtext="Forwarded by HODs" />
          <MetricCard label="Departments Tracked" value={data.metrics.departmentsCount} subtext="Institution-wide scope" />
          <MetricCard label="Total Active Sections" value={data.metrics.sectionsCount} subtext="Across all semesters" />
          <MetricCard label="Cross-Dept Conflicts" value={data.metrics.crossDepartmentConflicts} subtext="Shared resource status" />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white border border-[#E4E7EC] rounded-lg p-4 space-y-3">
            <h2 className="text-sm font-semibold text-[#142B4A]">
              Department Timetable Quality Comparison
            </h2>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.deptSummaries} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E4E7EC" />
                  <XAxis dataKey="code" interval={0} tick={{ fontSize: 11 }} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="avgQuality" name="Avg Optimization Score" fill="#168C88" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="bg-white border border-[#E4E7EC] rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E4E7EC]">
              <h2 className="text-sm font-semibold text-[#142B4A]">
                Department Academic Compliance Matrix
              </h2>
            </div>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F9FAFB] border-b border-[#E4E7EC] text-[11px] font-semibold text-[#667085] uppercase">
                  <th className="px-4 py-2.5">Dept</th>
                  <th className="px-4 py-2.5">Faculty</th>
                  <th className="px-4 py-2.5">Subjects</th>
                  <th className="px-4 py-2.5">Avg Score</th>
                  <th className="px-4 py-2.5">Published</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E7EC]">
                {data.deptSummaries.map((d) => (
                  <tr key={d.id}>
                    <td className="px-4 py-3 font-semibold text-[#142B4A]">{d.code}</td>
                    <td className="px-4 py-3 font-mono tabular-nums">{d.facultyCount}</td>
                    <td className="px-4 py-3 font-mono tabular-nums">{d.subjectsCount}</td>
                    <td className="px-4 py-3 font-mono tabular-nums font-semibold text-[#168C88]">
                      {d.avgQuality}/100
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums">{d.published}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // 5. PRINCIPAL EXECUTIVE DASHBOARD
  const pendingPrincipal = data.versions.filter(
    (v) =>
      v.status === 'FORWARDED_TO_PRINCIPAL' ||
      v.status === 'PRINCIPAL_REVIEW' ||
      v.status === 'APPROVED',
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#142B4A]">
            Principal Executive Governance & Publication Control
          </h1>
          <p className="text-xs text-[#667085] mt-0.5">
            Institution-wide academic analytics, final digital authorization, and official student/faculty portal publication.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            to="/analytics"
            className="px-3.5 py-2 text-xs font-medium bg-white border border-[#D0D5DD] text-[#202A36] rounded-md hover:bg-[#F5F7FA]"
          >
            Institutional Reports
          </Link>
          <Link
            to="/approvals"
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#142B4A] text-white rounded-md hover:bg-[#1E3D66]"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Final Authorization ({pendingPrincipal.length})</span>
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard label="Departments" value={data.metrics.departmentsCount} subtext="Engineering faculties" />
        <MetricCard label="Total Faculty" value={data.metrics.facultyCount} subtext="Across all departments" />
        <MetricCard
          label="Rooms & Laboratories"
          value={data.metrics.classroomsCount + data.metrics.laboratoriesCount}
          subtext={`${data.metrics.classroomsCount} halls · ${data.metrics.laboratoriesCount} labs`}
        />
        <MetricCard
          label="Published Timetables"
          value={`${data.metrics.publishedCount}/${data.metrics.sectionsCount}`}
          subtext="Live on student & faculty portals"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white border border-[#E4E7EC] rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-[#E4E7EC] flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#142B4A]">
              Final Authorization & Publication Queue
            </h2>
            <span className="text-xs text-[#667085]">Principal exclusive authority</span>
          </div>
          <div className="divide-y divide-[#E4E7EC]">
            {data.versions.map((v) => (
              <div key={v.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold text-[#142B4A]">{v.title}</div>
                  <div className="text-[11px] text-[#667085] mt-0.5 font-mono tabular-nums">
                    {v.departmentCode} · v{v.versionNumber} · Quality {v.qualityScore}/100
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <StatusLabel status={v.status} />
                  <Link
                    to={`/approvals?versionId=${v.id}`}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#142B4A] hover:text-[#168C88]"
                  >
                    <span>Inspect</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white border border-[#E4E7EC] rounded-lg p-4 space-y-4">
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-[#142B4A]" />
            <h2 className="text-sm font-semibold text-[#142B4A]">
              Department Completion Progress
            </h2>
          </div>
          <div className="space-y-3">
            {data.deptSummaries.map((d) => {
              const pct =
                d.sectionsCount > 0 ? Math.round((d.published / d.sectionsCount) * 100) : 0;
              return (
                <div key={d.id} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[#202A36]">{d.code}</span>
                    <span className="font-mono tabular-nums text-[#667085]">
                      {d.published}/{d.sectionsCount} published ({pct}%)
                    </span>
                  </div>
                  <div className="h-2 bg-[#F2F4F7] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#142B4A] rounded-full"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
          <div className="pt-3 border-t border-[#E4E7EC] flex items-center justify-between text-xs text-[#667085]">
            <span className="inline-flex items-center gap-1.5">
              <GitBranch className="w-3.5 h-3.5 text-[#168C88]" />
              <span>5-Stage Governance Active</span>
            </span>
            <Link to="/audit" className="font-medium text-[#355C7D] hover:underline">
              Audit Logs
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
