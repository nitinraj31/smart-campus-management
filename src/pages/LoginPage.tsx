import { useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  Building2,
  CheckCircle2,
  DoorOpen,
  FileUp,
  QrCode,
  ShieldCheck,
  Sparkles,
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

const SUITE_MODULES = [
  {
    icon: Sparkles,
    accent: 'text-[#168C88] bg-[#F0FDFA] border-[#99F6E4]',
    title: 'AI Timetable Studio & Solver',
    description:
      'Generate clash-free weekly lecture and lab schedules, drag-and-drop slots with live room availability chips, and run What-If impact simulations.',
  },
  {
    icon: ShieldCheck,
    accent: 'text-[#142B4A] bg-[#F0F9FF] border-[#B2DDFF]',
    title: 'Five-Level Approval Governance',
    description:
      'Enforce strict sequential sign-off from Department Coordinator through Principal publication with immutable audit trails and version history.',
  },
  {
    icon: ArrowLeftRight,
    accent: 'text-[#0F766E] bg-[#ECFDF3] border-[#ABEFC6]',
    title: 'Substitutions, Leave & Duty Balance',
    description:
      'Self-service faculty leave requests, interactive Gantt coverage timelines, fair cover duty balancing, and printable signed duty slips.',
  },
  {
    icon: DoorOpen,
    accent: 'text-[#355C7D] bg-[#F5F7FA] border-[#D0D5DD]',
    title: 'Live Free-Room Finder & Bookings',
    description:
      'Check real-time classroom and lab occupancy synced with active timetables, swaps, and ad-hoc bookings with hard double-booking prevention.',
  },
  {
    icon: QrCode,
    accent: 'text-[#142B4A] bg-[#F0F9FF] border-[#B2DDFF]',
    title: 'Door QR Posters & Live Portals',
    description:
      'Print formatted room door schedules with scannable QR links to public live views, plus role-scoped Faculty and Student portals with .ics feeds.',
  },
  {
    icon: FileUp,
    accent: 'text-[#168C88] bg-[#F0FDFA] border-[#99F6E4]',
    title: 'Bulk CSV/Excel Import & Rollover',
    description:
      'Dry-run validate and upsert faculty, rooms, labs, subjects, and sections via CSV/Excel, then clone schedules into new academic terms safely.',
  },
];

const SIGN_OFF_STAGES = [
  ['01', 'Dept Coordinator', 'Generates drafts & resolves section clashes'],
  ['02', 'Institute Coordinator', 'Audits shared rooms, labs & cross-dept staff'],
  ['03', 'Head of Department', 'Verifies curriculum hours & faculty ceilings'],
  ['04', 'Academic Dean', 'Reviews calendar compliance & balance'],
  ['05', 'Principal', 'Signs off & publishes official live portals'],
];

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
      <header className="bg-[#142B4A] text-white border-b border-white/10 sticky top-0 z-30">
        <div className="max-w-[1280px] mx-auto px-6 h-16 flex items-center justify-between gap-6">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-md bg-[#168C88] flex items-center justify-center font-bold text-sm tracking-tight shrink-0">
              ST
            </div>
            <div className="leading-tight">
              <div className="text-base font-semibold tracking-tight whitespace-nowrap">
                SmartTime AI
              </div>
              <div className="text-[10px] text-white/65 tracking-wide uppercase hidden sm:block">
                NIET Academic ERP
              </div>
            </div>
          </div>

          <nav className="hidden md:flex items-center gap-6 text-xs font-medium text-white/80">
            <a href="#access" className="hover:text-white transition-colors whitespace-nowrap">
              Workspace Access
            </a>
            <a href="#suite" className="hover:text-white transition-colors whitespace-nowrap">
              Platform Modules
            </a>
            <a href="#workflow" className="hover:text-white transition-colors whitespace-nowrap">
              Sign-Off Chain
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

      {/* Main Content */}
      <main className="flex-1 w-full">
        {/* Hero + Interactive Role Access */}
        <section className="max-w-[1280px] mx-auto px-6 py-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left: Executive Value Proposition */}
          <div className="lg:col-span-5 space-y-6 lg:pt-2">
            <div className="space-y-3">
              <p className="text-xs font-semibold tracking-wider text-[#168C88] uppercase">
                Institutional Academic Scheduling ERP
              </p>
              <h1 className="text-3xl sm:text-4xl font-bold text-[#142B4A] leading-[1.15] text-balance">
                Constraint-Verified Timetables Built for Live Campus Operations
              </h1>
              <p className="text-sm text-[#667085] leading-relaxed">
                From automated schedule generation and five-stage Principal governance to live faculty leave coverage, room bookings, door QR posters, and seamless semester rollovers — all in one unified workspace.
              </p>
            </div>

            {/* Key Platform Facts */}
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-white border border-[#E4E7EC] rounded-lg p-3.5">
                <div className="text-base sm:text-xl font-bold font-mono tabular-nums text-[#142B4A] whitespace-nowrap">
                  5 Levels
                </div>
                <div className="text-[11px] text-[#667085] mt-0.5">
                  Sequential approval governance
                </div>
              </div>
              <div className="bg-white border border-[#E4E7EC] rounded-lg p-3.5">
                <div className="text-base sm:text-xl font-bold font-mono tabular-nums text-[#168C88] whitespace-nowrap">
                  Zero Clashes
                </div>
                <div className="text-[11px] text-[#667085] mt-0.5">
                  Faculty, room, lab &amp; section checks
                </div>
              </div>
              <div className="bg-white border border-[#E4E7EC] rounded-lg p-3.5">
                <div className="text-base sm:text-xl font-bold font-mono tabular-nums text-[#355C7D] whitespace-nowrap">
                  Live Sync
                </div>
                <div className="text-[11px] text-[#667085] mt-0.5">
                  Substitutions, bookings &amp; QR doors
                </div>
              </div>
              <div className="bg-white border border-[#E4E7EC] rounded-lg p-3.5">
                <div className="text-base sm:text-xl font-bold font-mono tabular-nums text-[#142B4A] whitespace-nowrap">
                  CSV / PDF
                </div>
                <div className="text-[11px] text-[#667085] mt-0.5">
                  Bulk imports, reports &amp; duty slips
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <a
                href="#suite"
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#142B4A] bg-white border border-[#D0D5DD] rounded-md hover:bg-[#F8FAFC] transition-colors"
              >
                <span>Explore All 6 Modules</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </a>
              <span className="text-xs text-[#667085]">
                Session <span className="font-mono font-medium text-[#202A36]">2026-27 · Odd Semester</span>
              </span>
            </div>
          </div>

          {/* Right: Role-Based Sign-In Card */}
          <div
            id="access"
            className="lg:col-span-7 bg-white border border-[#E4E7EC] rounded-xl p-6 shadow-xs space-y-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-[#E4E7EC]">
              <div className="min-w-0">
                <h2 className="text-lg font-bold text-[#142B4A]">
                  Sign In to SmartTime AI
                </h2>
                <p className="text-xs text-[#667085] mt-0.5">
                  Authenticate with Google Workspace or launch a role workspace directly below.
                </p>
              </div>
              <span className="px-2.5 py-1 rounded-md bg-[#F0FDFA] border border-[#99F6E4] text-[11px] font-semibold text-[#0F766E]">
                NIET Live Sandbox
              </span>
            </div>

            {error && (
              <div className="p-3 rounded-md bg-[#FEF3F2] border border-[#FECDCA] text-xs text-[#B42318]">
                {error}
              </div>
            )}

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-[11px] font-bold text-[#142B4A] uppercase tracking-wider">
                  Institutional Approval Authorities (Levels 1–5)
                </h3>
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
                      className="text-left p-3.5 rounded-lg border border-[#E4E7EC] hover:border-[#168C88] hover:bg-[#F8FAFC] transition-colors flex items-center justify-between gap-3 group"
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
                      <ArrowRight className="w-4 h-4 text-[#98A2B3] group-hover:text-[#168C88] shrink-0 transition-colors" />
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-3 pt-3 border-t border-[#E4E7EC]">
              <h3 className="text-[11px] font-bold text-[#142B4A] uppercase tracking-wider">
                Published Faculty &amp; Student Portals
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {portalUsers.map((acc) => (
                  <button
                    key={acc.uid}
                    type="button"
                    disabled={loading}
                    onClick={() => void signInDemo(acc.uid)}
                    className="text-left p-3.5 rounded-lg border border-[#E4E7EC] hover:border-[#355C7D] hover:bg-[#F8FAFC] transition-colors flex items-center justify-between gap-3 group"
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
                    <CheckCircle2 className="w-4 h-4 text-[#98A2B3] group-hover:text-[#355C7D] shrink-0 transition-colors" />
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Platform Capabilities Showcase */}
        <section id="suite" className="bg-white border-y border-[#E4E7EC] py-12">
          <div className="max-w-[1280px] mx-auto px-6 space-y-6">
            <div className="max-w-2xl">
              <p className="text-xs font-semibold tracking-wider text-[#168C88] uppercase">
                Integrated Operations Suite
              </p>
              <h2 className="text-2xl font-bold text-[#142B4A] mt-1">
                Everything Needed to Schedule, Govern &amp; Run an Academic Term
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {SUITE_MODULES.map((mod) => {
                const Icon = mod.icon;
                return (
                  <div
                    key={mod.title}
                    className="bg-[#F9FAFB] border border-[#E4E7EC] rounded-lg p-5 space-y-2.5"
                  >
                    <div
                      className={`w-9 h-9 rounded-md border flex items-center justify-center ${mod.accent}`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <h3 className="text-sm font-bold text-[#142B4A]">{mod.title}</h3>
                    <p className="text-xs text-[#667085] leading-relaxed">{mod.description}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Horizontal 5-Stage Sign-Off Chain */}
        <section id="workflow" className="max-w-[1280px] mx-auto px-6 py-12 space-y-5">
          <div>
            <p className="text-xs font-semibold tracking-wider text-[#355C7D] uppercase">
              Sequential Governance Chain
            </p>
            <h2 className="text-xl font-bold text-[#142B4A] mt-1">
              Five-Stage Institutional Sign-Off Before Publication
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            {SIGN_OFF_STAGES.map(([num, role, desc]) => (
              <div
                key={num}
                className="bg-white border border-[#E4E7EC] rounded-lg p-4 space-y-1.5"
              >
                <div className="font-mono tabular-nums text-xs font-bold text-[#168C88]">
                  STAGE {num}
                </div>
                <div className="text-xs font-bold text-[#142B4A]">{role}</div>
                <div className="text-[11px] text-[#667085] leading-relaxed">{desc}</div>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="bg-white border-t border-[#E4E7EC] py-5 px-6">
        <div className="max-w-[1280px] mx-auto flex flex-wrap items-center justify-between gap-4 text-xs text-[#667085]">
          <div className="flex items-center gap-2">
            <Building2 className="w-3.5 h-3.5 text-[#355C7D]" />
            <span>National Institute of Engineering &amp; Technology · Academic Operations</span>
          </div>
          <div className="flex items-center gap-5">
            <a href="#access" className="hover:text-[#142B4A]">
              Role Access
            </a>
            <a href="#suite" className="hover:text-[#142B4A]">
              Modules
            </a>
            <a href="#workflow" className="hover:text-[#142B4A]">
              Governance
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
