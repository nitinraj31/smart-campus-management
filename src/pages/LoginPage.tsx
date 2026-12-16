import { useEffect, useState } from 'react';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  Layers,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';

interface DemoAccount {
  uid: string;
  email: string;
  fullName: string;
  designation: string;
  roleCode: string;
  roleName: string;
  hierarchyLevel: number;
  departmentCode: string | null;
  departmentName: string | null;
}

export function LoginPage() {
  const { signInDemo, signInGoogleAccount, error, loading } = useAuth();
  const [accounts, setAccounts] = useState<DemoAccount[]>([]);
  const [fetchingAccounts, setFetchingAccounts] = useState(true);

  useEffect(() => {
    fetch('/api/auth/demo-accounts')
      .then((r) => r.json())
      .then((d) => setAccounts(d.accounts || []))
      .catch(() => setAccounts([]))
      .finally(() => setFetchingAccounts(false));
  }, []);

  const approvalAuthorities = accounts.filter((a) => a.hierarchyLevel <= 5);
  const portalUsers = accounts.filter((a) => a.hierarchyLevel > 5);

  return (
    <div className="min-h-screen bg-[#F5F7FA] text-[#202A36] flex flex-col">
      {/* Top Institutional Header */}
      <header className="bg-[#142B4A] text-white border-b border-white/10">
        <div className="max-w-[1280px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-md bg-[#168C88] flex items-center justify-center font-bold text-sm tracking-tight">
              ST
            </div>
            <div>
              <span className="text-base font-semibold tracking-tight whitespace-nowrap">
                SmartTime AI
              </span>
            </div>
          </div>
          <nav className="hidden md:flex items-center gap-6 text-sm text-white/80">
            <a href="#workflow" className="hover:text-white whitespace-nowrap">
              Approval Governance
            </a>
            <a href="#capabilities" className="hover:text-white whitespace-nowrap">
              Constraint Engine
            </a>
            <a href="#access" className="hover:text-white whitespace-nowrap">
              Role Portals
            </a>
          </nav>
          <button
            type="button"
            disabled={loading}
            onClick={() => void signInGoogleAccount()}
            className="px-4 py-2 text-xs font-semibold bg-[#168C88] hover:bg-[#137975] text-white rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            Sign in with Google
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-[1280px] w-full mx-auto px-6 py-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left: Institutional Overview */}
        <section className="lg:col-span-5 space-y-6">
          <div className="space-y-3">
            <p className="text-xs font-semibold tracking-wide text-[#168C88] uppercase">
              Institutional Academic Scheduling ERP
            </p>
            <h1 className="text-3xl font-bold text-[#142B4A] leading-tight text-balance">
              Constraint-Verified Timetables with Five-Level Institutional Governance
            </h1>
            <p className="text-sm text-[#667085] leading-relaxed">
              Automate department lecture and laboratory schedules across shared facilities, eliminate cross-department faculty collisions, and enforce sequential sign-off from Department Coordinator to Principal publication.
            </p>
          </div>

          <div
            id="workflow"
            className="bg-white border border-[#E4E7EC] rounded-lg p-5 space-y-4"
          >
            <h2 className="text-sm font-semibold text-[#142B4A]">
              Five-Stage Institutional Sign-Off Chain
            </h2>
            <ol className="space-y-2.5 text-xs">
              {[
                ['01', 'Department Timetable Coordinator', 'Generates schedules & resolves section conflicts'],
                ['02', 'Institute Timetable Coordinator', 'Coordinates shared rooms, labs & cross-dept faculty'],
                ['03', 'Head of Department (HOD)', 'Verifies curriculum hours & faculty workload'],
                ['04', 'Academic Dean', 'Audits calendar compliance & institutional balance'],
                ['05', 'Principal', 'Grants final digital authorization & publishes portals'],
              ].map(([num, role, desc]) => (
                <li
                  key={num}
                  className="flex items-start gap-3 pb-2.5 border-b border-[#E4E7EC] last:border-b-0 last:pb-0"
                >
                  <span className="font-mono tabular-nums text-[11px] font-semibold text-[#355C7D] pt-0.5">
                    {num}
                  </span>
                  <div>
                    <div className="font-semibold text-[#202A36]">{role}</div>
                    <div className="text-[#667085] mt-0.5">{desc}</div>
                  </div>
                </li>
              ))}
            </ol>
          </div>

          <div
            id="capabilities"
            className="grid grid-cols-1 sm:grid-cols-2 gap-3"
          >
            <div className="bg-white border border-[#E4E7EC] rounded-lg p-4 space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#142B4A]">
                <Layers className="w-4 h-4 text-[#168C88]" />
                <span>Hard & Soft Constraints</span>
              </div>
              <p className="text-xs text-[#667085] leading-relaxed">
                Zero faculty, room, lab, or section double-booking with automated soft-score optimization.
              </p>
            </div>
            <div className="bg-white border border-[#E4E7EC] rounded-lg p-4 space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#142B4A]">
                <ShieldCheck className="w-4 h-4 text-[#355C7D]" />
                <span>Immutable Audit Trail</span>
              </div>
              <p className="text-xs text-[#667085] leading-relaxed">
                Cryptographic approval signatures, version tracking, and published-only student/faculty views.
              </p>
            </div>
          </div>
        </section>

        {/* Right: Role-Based Sign-In Workspace */}
        <section
          id="access"
          className="lg:col-span-7 bg-white border border-[#E4E7EC] rounded-lg p-6 space-y-6"
        >
          <div className="flex items-start justify-between gap-4 pb-4 border-b border-[#E4E7EC]">
            <div className="min-w-0">
              <h2 className="text-lg font-semibold text-[#142B4A]">
                Sign In to SmartTime AI
              </h2>
              <p className="text-xs text-[#667085] mt-0.5">
                Authenticate with Google Workspace or select an institutional authority workspace below.
              </p>
            </div>
          </div>

          {error && (
            <div className="p-3 rounded-md bg-[#FEF3F2] border border-[#FECDCA] text-xs text-[#B42318]">
              {error}
            </div>
          )}

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-[#142B4A] uppercase tracking-wide">
                Five Institutional Approval Authorities
              </h3>
              <span className="text-xs text-[#667085]">NIET · Session 2026-27</span>
            </div>

            {fetchingAccounts ? (
              <div className="py-8 text-center text-xs text-[#667085]">
                Loading institutional directory...
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {approvalAuthorities.map((acc) => (
                  <button
                    key={acc.uid}
                    type="button"
                    disabled={loading}
                    onClick={() => void signInDemo(acc.uid)}
                    className="text-left p-3.5 rounded-md border border-[#E4E7EC] hover:border-[#168C88] hover:bg-[#F8FAFC] transition-colors flex items-center justify-between gap-3 group"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#142B4A] truncate">
                        {acc.roleName}
                      </div>
                      <div className="text-xs text-[#202A36] truncate mt-0.5">
                        {acc.fullName}
                        {acc.departmentCode ? ` · ${acc.departmentCode}` : ''}
                      </div>
                      <div className="text-[11px] font-mono text-[#667085] truncate mt-0.5">
                        {acc.email}
                      </div>
                    </div>
                    <ArrowRight className="w-4 h-4 text-[#667085] group-hover:text-[#168C88] shrink-0" />
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-3 pt-2 border-t border-[#E4E7EC]">
            <h3 className="text-xs font-semibold text-[#142B4A] uppercase tracking-wide">
              Published Timetable Portals
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {portalUsers.map((acc) => (
                <button
                  key={acc.uid}
                  type="button"
                  disabled={loading}
                  onClick={() => void signInDemo(acc.uid)}
                  className="text-left p-3.5 rounded-md border border-[#E4E7EC] hover:border-[#355C7D] hover:bg-[#F8FAFC] transition-colors flex items-center justify-between gap-3 group"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#355C7D] truncate">
                      {acc.roleName}
                    </div>
                    <div className="text-xs text-[#202A36] truncate mt-0.5">
                      {acc.fullName}
                    </div>
                    <div className="text-[11px] text-[#667085] truncate mt-0.5">
                      {acc.designation}
                    </div>
                  </div>
                  <CheckCircle2 className="w-4 h-4 text-[#667085] group-hover:text-[#355C7D] shrink-0" />
                </button>
              ))}
            </div>
          </div>
        </section>
      </main>

      <footer className="bg-white border-t border-[#E4E7EC] py-4 px-6">
        <div className="max-w-[1280px] mx-auto flex flex-wrap items-center justify-between gap-4 text-xs text-[#667085]">
          <div className="flex items-center gap-2">
            <Building2 className="w-3.5 h-3.5 text-[#355C7D]" />
            <span>National Institute of Engineering & Technology · Academic Operations</span>
          </div>
          <span>SmartTime AI Institutional Scheduling Platform</span>
        </div>
      </footer>
    </div>
  );
}
