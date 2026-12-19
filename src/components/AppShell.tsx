import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeftRight,
  BarChart3,
  Bell,
  Building2,
  Calendar,
  CheckCheck,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Compass,
  DoorOpen,
  FileSpreadsheet,
  FileUp,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Menu,
  Search,
  Settings,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { apiFetch } from '../services/api.ts';
import type { RoleCode } from '../domain/types.ts';

interface NavItem {
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  roles: RoleCode[];
}

const NAV_ITEMS: NavItem[] = [
  {
    to: '/',
    label: 'Dashboard',
    icon: LayoutDashboard,
    roles: ['DEPT_COORDINATOR', 'INSTITUTE_COORDINATOR', 'HOD', 'ACADEMIC_DEAN', 'PRINCIPAL'],
  },
  {
    to: '/workspace',
    label: 'Timetable Studio',
    icon: FileSpreadsheet,
    roles: ['DEPT_COORDINATOR', 'INSTITUTE_COORDINATOR', 'PRINCIPAL'],
  },
  {
    to: '/approvals',
    label: 'Approvals & Review',
    icon: CheckSquare,
    roles: ['DEPT_COORDINATOR', 'INSTITUTE_COORDINATOR', 'HOD', 'ACADEMIC_DEAN', 'PRINCIPAL'],
  },
  {
    to: '/explorer',
    label: 'Schedule Views',
    icon: Compass,
    roles: ['DEPT_COORDINATOR', 'INSTITUTE_COORDINATOR', 'HOD', 'ACADEMIC_DEAN', 'PRINCIPAL'],
  },
  {
    to: '/conflicts',
    label: 'Conflict Matrix',
    icon: AlertTriangle,
    roles: ['DEPT_COORDINATOR', 'INSTITUTE_COORDINATOR', 'HOD', 'ACADEMIC_DEAN', 'PRINCIPAL'],
  },
  {
    to: '/substitutions',
    label: 'Substitutions & Leave',
    icon: ArrowLeftRight,
    roles: ['DEPT_COORDINATOR', 'INSTITUTE_COORDINATOR', 'HOD', 'ACADEMIC_DEAN', 'PRINCIPAL', 'FACULTY'],
  },
  {
    to: '/room-finder',
    label: 'Room Finder',
    icon: DoorOpen,
    roles: ['DEPT_COORDINATOR', 'INSTITUTE_COORDINATOR', 'HOD', 'ACADEMIC_DEAN', 'PRINCIPAL', 'FACULTY'],
  },
  {
    to: '/resources',
    label: 'Academic Resources',
    icon: Building2,
    roles: ['DEPT_COORDINATOR', 'INSTITUTE_COORDINATOR', 'HOD', 'ACADEMIC_DEAN', 'PRINCIPAL'],
  },
  {
    to: '/rollover',
    label: 'Import & Rollover',
    icon: FileUp,
    roles: ['DEPT_COORDINATOR', 'INSTITUTE_COORDINATOR', 'HOD', 'ACADEMIC_DEAN', 'PRINCIPAL'],
  },
  {
    to: '/portal/faculty',
    label: 'Faculty Portal',
    icon: Users,
    roles: ['FACULTY', 'DEPT_COORDINATOR', 'HOD', 'ACADEMIC_DEAN', 'PRINCIPAL'],
  },
  {
    to: '/portal/student',
    label: 'Student Portal',
    icon: GraduationCap,
    roles: ['STUDENT', 'DEPT_COORDINATOR', 'HOD', 'ACADEMIC_DEAN', 'PRINCIPAL'],
  },
  {
    to: '/analytics',
    label: 'Reports & Analytics',
    icon: BarChart3,
    roles: ['DEPT_COORDINATOR', 'INSTITUTE_COORDINATOR', 'HOD', 'ACADEMIC_DEAN', 'PRINCIPAL'],
  },
  {
    to: '/audit',
    label: 'Audit & Settings',
    icon: ShieldCheck,
    roles: ['INSTITUTE_COORDINATOR', 'HOD', 'ACADEMIC_DEAN', 'PRINCIPAL'],
  },
];

interface NotificationRow {
  id: number;
  title: string;
  message: string;
  category: string;
  isRead: boolean;
  createdAt: string;
}

const ROUTE_TITLES: Record<string, string> = {
  '/': 'Executive Overview',
  '/workspace': 'AI Timetable Studio',
  '/approvals': 'Institutional Approval Queue',
  '/explorer': 'Multi-View Schedule Explorer',
  '/conflicts': 'Institutional Conflict Matrix',
  '/substitutions': 'Substitutions, Leave & Duty Balance',
  '/room-finder': 'Live Free-Room Finder',
  '/resources': 'Academic & Infrastructure Resources',
  '/rollover': 'Data Import & Semester Rollover',
  '/portal/faculty': 'Faculty Teaching Portal',
  '/portal/student': 'Student Timetable Portal',
  '/analytics': 'Institutional Reports & Analytics',
  '/audit': 'Governance Audit & System Settings',
};

export function AppShell({ children }: { children: ReactNode }) {
  const { session, logout, refreshSession } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationRow[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);

  const user = session!.user;
  const navItems = NAV_ITEMS.filter((item) => item.roles.includes(user.roleCode));

  const loadNotifications = async () => {
    try {
      const data = await apiFetch<{ notifications: NotificationRow[] }>('/api/notifications');
      setNotifications(data.notifications);
    } catch {
      // handled silently in drawer
    }
  };

  useEffect(() => {
    if (notifOpen) {
      void loadNotifications();
    }
  }, [notifOpen]);

  const markRead = async (id: number) => {
    await apiFetch(`/api/notifications/${id}/read`, { method: 'POST' });
    await loadNotifications();
    await refreshSession();
  };

  const markAllRead = async () => {
    await apiFetch('/api/notifications/read-all', { method: 'POST' });
    await loadNotifications();
    await refreshSession();
  };

  const currentBreadcrumb = ROUTE_TITLES[location.pathname] ?? 'Workspace';

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#142B4A] text-white select-none">
      <div className="h-14 px-4 flex items-center justify-between border-b border-white/10 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-md bg-[#168C88] flex items-center justify-center shrink-0 font-bold text-sm tracking-tight">
            ST
          </div>
          {!collapsed && (
            <div className="truncate">
              <div className="text-sm font-semibold tracking-tight whitespace-nowrap">
                SmartTime AI
              </div>
              <div className="text-[11px] text-white/65 truncate">
                {session?.institution?.code ?? 'NIET'} Academic ERP
              </div>
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="hidden lg:inline-flex p-1.5 rounded-md text-white/70 hover:text-white hover:bg-white/10 transition-colors"
        >
          {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </button>
      </div>

      <nav aria-label="Primary navigation" className="flex-1 overflow-y-auto py-3 px-2.5 space-y-1">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              onClick={() => setMobileOpen(false)}
              title={collapsed ? item.label : undefined}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2.5 rounded-md text-sm font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-[#168C88] text-white'
                    : 'text-white/75 hover:text-white hover:bg-white/10'
                }`
              }
            >
              <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
              {!collapsed && <span className="truncate">{item.label}</span>}
            </NavLink>
          );
        })}
      </nav>

      <div className="p-3 border-t border-white/10 shrink-0">
        {!collapsed ? (
          <div className="space-y-2.5">
            <div className="px-2 py-1.5 rounded-md bg-white/5 border border-white/10">
              <div className="text-xs font-semibold text-white truncate">{user.fullName}</div>
              <div className="text-[11px] text-white/70 truncate">{user.roleName}</div>
              {user.departmentCode && (
                <div className="text-[11px] text-[#7CE5E1] mt-0.5 truncate">
                  Dept: {user.departmentCode}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => void logout()}
              className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-md text-xs font-medium text-white/85 hover:text-white bg-white/10 hover:bg-white/15 transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Switch Role / Sign Out</span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => void logout()}
            aria-label="Sign out"
            className="w-full flex items-center justify-center p-2 rounded-md text-white/80 hover:bg-white/10"
          >
            <LogOut className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F5F7FA] text-[#202A36]">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:block shrink-0 transition-all duration-150 no-print ${
          collapsed ? 'w-[68px]' : 'w-[252px]'
        }`}
      >
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div className="w-[260px] h-full">{sidebarContent}</div>
          <button
            type="button"
            aria-label="Close navigation menu"
            className="flex-1 bg-black/40"
            onClick={() => setMobileOpen(false)}
          />
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-14 bg-white border-b border-[#E4E7EC] px-4 lg:px-6 flex items-center justify-between gap-4 sticky top-0 z-30 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 rounded-md border border-[#E4E7EC] text-[#202A36] hover:bg-[#F5F7FA]"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-[#667085] hidden sm:inline whitespace-nowrap">
                {session?.institution?.code ?? 'NIET'}
              </span>
              <span className="text-[#D0D5DD] hidden sm:inline">/</span>
              <span className="font-semibold text-[#142B4A] whitespace-nowrap">
                {currentBreadcrumb}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="hidden md:flex items-center gap-2 px-3 py-1.5 rounded-md bg-[#F5F7FA] border border-[#E4E7EC] text-xs text-[#202A36] whitespace-nowrap">
              <Calendar className="w-3.5 h-3.5 text-[#355C7D]" aria-hidden="true" />
              <span className="font-medium tabular-nums">
                {session?.activeAcademicYear?.name ?? '2026-27'}
              </span>
              <span className="text-[#667085]">·</span>
              <span className="text-[#667085]">
                {session?.activeAcademicYear?.term ?? 'Odd Semester'}
              </span>
            </div>

            <div className="hidden xl:flex items-center relative">
              <Search className="w-3.5 h-3.5 text-[#667085] absolute left-2.5 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onFocus={() => setSearchFocused(true)}
                onBlur={() => setTimeout(() => setSearchFocused(false), 150)}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Jump to module..."
                aria-label="Quick module search"
                className="pl-8 pr-3 py-1.5 text-xs bg-[#F5F7FA] border border-[#E4E7EC] rounded-md w-44 focus:outline-none focus:border-[#355C7D]"
              />
              {searchFocused && searchQuery.trim().length > 0 && (
                <div className="absolute top-full right-0 mt-1 w-56 bg-white border border-[#E4E7EC] rounded-md shadow-lg py-1 z-50">
                  {navItems
                    .filter((item) =>
                      item.label.toLowerCase().includes(searchQuery.trim().toLowerCase()),
                    )
                    .map((item) => (
                      <button
                        key={item.to}
                        type="button"
                        onMouseDown={() => {
                          navigate(item.to);
                          setSearchQuery('');
                        }}
                        className="w-full text-left px-3 py-2 text-xs text-[#202A36] hover:bg-[#F5F7FA]"
                      >
                        {item.label}
                      </button>
                    ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setNotifOpen((o) => !o)}
              aria-label="Toggle notifications"
              className="relative p-2 rounded-md border border-[#E4E7EC] bg-white hover:bg-[#F5F7FA] text-[#202A36]"
            >
              <Bell className="w-4 h-4" />
              {(session?.unreadNotifications ?? 0) > 0 && (
                <span className="absolute -top-1 -right-1 px-1.5 py-0.2 rounded-md bg-[#168C88] text-white text-[10px] font-mono tabular-nums font-semibold">
                  {session?.unreadNotifications}
                </span>
              )}
            </button>

            <div className="hidden sm:flex items-center gap-2 pl-2 border-l border-[#E4E7EC]">
              <div className="w-8 h-8 rounded-md bg-[#142B4A] text-white flex items-center justify-center text-xs font-semibold">
                {user.fullName
                  .split(' ')
                  .map((p) => p[0])
                  .slice(0, 2)
                  .join('')}
              </div>
              <div className="text-left hidden md:block">
                <div className="text-xs font-semibold text-[#202A36] leading-tight">
                  {user.fullName}
                </div>
                <div className="text-[11px] text-[#667085] leading-tight">
                  {user.roleName}
                </div>
              </div>
            </div>
          </div>
        </header>

        {/* Notifications Drawer */}
        {notifOpen && (
          <div className="fixed inset-0 z-50 flex justify-end no-print">
            <button
              type="button"
              aria-label="Close notifications"
              className="flex-1 bg-black/25"
              onClick={() => setNotifOpen(false)}
            />
            <div className="w-full max-w-md bg-white h-full border-l border-[#E4E7EC] flex flex-col shadow-lg">
              <div className="h-14 px-5 border-b border-[#E4E7EC] flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <ClipboardList className="w-4 h-4 text-[#142B4A]" />
                  <h2 className="text-sm font-semibold text-[#142B4A]">
                    Workflow Notifications
                  </h2>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void markAllRead()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#168C88] hover:bg-[#F5F7FA] rounded-md"
                  >
                    <CheckCheck className="w-3.5 h-3.5" />
                    <span>Mark all read</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setNotifOpen(false)}
                    aria-label="Close notifications panel"
                    className="p-1.5 rounded-md hover:bg-[#F5F7FA] text-[#667085]"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <div className="flex-1 overflow-y-auto divide-y divide-[#E4E7EC]">
                {notifications.length === 0 ? (
                  <div className="p-8 text-center text-sm text-[#667085]">
                    No workflow alerts recorded yet.
                  </div>
                ) : (
                  notifications.map((n) => (
                    <div
                      key={n.id}
                      className={`p-4 ${n.isRead ? 'bg-white' : 'bg-[#F0F9FF]'}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="text-xs font-semibold text-[#202A36]">
                          {n.title}
                        </div>
                        {!n.isRead && (
                          <button
                            type="button"
                            onClick={() => void markRead(n.id)}
                            className="text-[11px] text-[#175CD3] hover:underline shrink-0"
                          >
                            Mark read
                          </button>
                        )}
                      </div>
                      <p className="text-xs text-[#667085] mt-1 leading-relaxed">
                        {n.message}
                      </p>
                      <div className="text-[11px] text-[#667085] mt-2 font-mono tabular-nums">
                        {n.category} · {new Date(n.createdAt).toLocaleString()}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        <main className="flex-1 p-4 lg:p-6 max-w-[1600px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
