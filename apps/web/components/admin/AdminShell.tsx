'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  LayoutDashboard,
  Users,
  UserCheck,
  Building2,
  ScrollText,
  ArrowRightLeft,
  ContactRound,
  CalendarCheck2,
  ClipboardList,
  ClipboardCheck,
  MapPin,
  Church,
  UsersRound,
  Sparkles,
  LogOut,
  ChevronLeft,
  ChevronRight,
  Menu,
  X,
  LucideIcon,
} from 'lucide-react';
import { useAuth } from '@/lib/auth-context';

/* ------------------------------------------------------------------ */
/*  Navigation definition                                              */
/* ------------------------------------------------------------------ */

interface NavItem {
  id: string;
  label: string;
  icon: LucideIcon;
  href?: string;
  comingSoon?: boolean;
}

interface NavGroup {
  label: string;
  items: NavItem[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Overview',
    items: [
      { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, href: '/admin' },
    ],
  },
  {
    label: 'Administration',
    items: [
      { id: 'users', label: 'User Management', icon: Users, href: '/admin/users' },
      { id: 'people', label: 'Members', icon: ContactRound, href: '/admin/people' },
      { id: 'first-timers', label: 'First Timers', icon: Users, href: '/admin/first-timers' },
      { id: 'follow-ups', label: 'Follow-Ups', icon: ClipboardCheck, href: '/admin/follow-ups' },
      { id: 'leaders', label: 'Leaders', icon: UserCheck, href: '/admin/leaders' },
      { id: 'org', label: 'Organization', icon: Building2, href: '/admin/organization' },
      { id: 'audit', label: 'Audit Logs', icon: ScrollText, href: '/admin/audit-logs' },
      { id: 'migration', label: 'Data Migration', icon: ArrowRightLeft, href: '/admin/migration' },
    ],
  },
  {
    label: 'Gatherings',
    items: [
      { id: 'attendance', label: 'Attendance', icon: CalendarCheck2, href: '/admin/attendance' },
      { id: 'attendance-sessions', label: 'Attendance Sessions', icon: ClipboardList, href: '/admin/attendance-sessions' },
      { id: 'areas', label: 'Areas', icon: MapPin, href: '/admin/areas' },
      { id: 'services', label: 'Services', icon: Church, href: '/admin/services' },
      { id: 'bacentas', label: 'Bacentas', icon: UsersRound, href: '/admin/bacentas' },
      { id: 'ministries', label: 'Ministries', icon: Sparkles, href: '/admin/ministries' },
    ],
  },
];

/* ------------------------------------------------------------------ */
/*  Sidebar                                                            */
/* ------------------------------------------------------------------ */

function Sidebar({
  collapsed,
  onToggle,
  mobileOpen,
  onMobileClose,
}: {
  collapsed: boolean;
  onToggle: () => void;
  mobileOpen: boolean;
  onMobileClose: () => void;
}) {
  const pathname = usePathname();
  const { logout } = useAuth();

  function isActive(item: NavItem) {
    if (!item.href) return false;
    if (item.href === '/admin') return pathname === '/admin';
    return pathname === item.href || pathname.startsWith(`${item.href}/`);
  }

  return (
    <>
      {/* Mobile overlay */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/30 lg:hidden"
          onClick={onMobileClose}
        />
      )}

      <aside
        className={`
          fixed top-0 z-50 flex h-screen flex-col border-r border-[#EBE7E4] bg-white transition-all duration-200
          lg:sticky lg:z-auto
          ${mobileOpen ? 'left-0 w-[264px]' : '-left-[280px] lg:left-0'}
          ${collapsed ? 'lg:w-[76px]' : 'lg:w-[264px]'}
        `}
        style={{ width: mobileOpen ? 264 : undefined }}
      >
        {/* Brand */}
        <div className="flex items-center gap-3 px-5 pb-4 pt-5">
          <div className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-[10px] bg-primary text-white shadow-[0_4px_12px_-2px_rgba(227,27,35,0.45)]">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M12 3c-2 3-2 4-2 6a2 2 0 0 0 4 0c0-2 0-3-2-6z" />
              <path d="M12 9v12" />
              <path d="M7 15c0 3 2 5 5 6 3-1 5-3 5-6" />
            </svg>
          </div>
          {!collapsed && (
            <div className="min-w-0">
              <p className="text-[15.5px] font-semibold leading-tight text-text-primary" style={{ fontFamily: 'Georgia, serif' }}>
                State of the Flock
              </p>
              <p className="text-[10.5px] font-medium uppercase tracking-wider text-text-secondary">
                Admin Console
              </p>
            </div>
          )}
          {/* Mobile close */}
          <button onClick={onMobileClose} className="ml-auto text-text-secondary lg:hidden">
            <X size={18} />
          </button>
        </div>

        {/* Navigation */}
        <nav className="flex-1 overflow-y-auto px-3 pb-3 pt-1">
          {NAV_GROUPS.map((group) => (
            <div key={group.label} className="mb-1">
              {!collapsed && (
                <p className="px-3 pb-1.5 pt-4 text-[10.5px] font-bold uppercase tracking-[0.09em] text-text-secondary">
                  {group.label}
                </p>
              )}
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = isActive(item);
                const disabled = item.comingSoon;

                const itemClasses = `
                  group flex items-center gap-3 rounded-[9px] px-3 py-2.5 text-[13.5px] font-medium transition-colors mb-0.5
                  ${active
                    ? 'bg-primary-soft text-primary-dark font-semibold'
                    : disabled
                      ? 'text-text-secondary/50 cursor-default'
                      : 'text-text-secondary hover:bg-bg-subtle hover:text-text-primary'
                  }
                  ${collapsed ? 'justify-center' : ''}
                `;

                const inner = (
                  <>
                    <Icon size={17} className="shrink-0" />
                    {!collapsed && (
                      <>
                        <span className="truncate">{item.label}</span>
                        {disabled && (
                          <span className="ml-auto rounded-full bg-bg-subtle px-2 py-0.5 text-[10px] font-semibold text-text-secondary">
                            Soon
                          </span>
                        )}
                      </>
                    )}
                  </>
                );

                if (item.href && !disabled) {
                  return (
                    <Link key={item.id} href={item.href} className={itemClasses} onClick={onMobileClose}>
                      {inner}
                    </Link>
                  );
                }
                return (
                  <div key={item.id} className={itemClasses}>
                    {inner}
                  </div>
                );
              })}
            </div>
          ))}
        </nav>

        {/* Footer */}
        <div className="border-t border-[#EBE7E4] px-3 py-3">
          <button
            onClick={logout}
            className="flex w-full items-center gap-2.5 rounded-[9px] px-3 py-2.5 text-[13px] font-medium text-text-secondary transition-colors hover:bg-bg-subtle hover:text-danger"
          >
            <LogOut size={16} className="shrink-0" />
            {!collapsed && <span>Sign Out</span>}
          </button>
          <button
            onClick={onToggle}
            className="mt-1 hidden w-full items-center justify-center gap-2 rounded-[9px] border border-border bg-bg-subtle px-2 py-2 text-[12px] font-semibold text-text-secondary transition-colors hover:text-text-primary lg:flex"
          >
            {collapsed ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}
            {!collapsed && <span>Collapse</span>}
          </button>
        </div>
      </aside>
    </>
  );
}

/* ------------------------------------------------------------------ */
/*  Top bar                                                            */
/* ------------------------------------------------------------------ */

function TopBar({ onMenuClick }: { onMenuClick: () => void }) {
  const { profile } = useAuth();
  const displayName = profile?.email ?? profile?.phone ?? 'Admin';
  const initials = displayName
    .split('@')[0]
    .slice(0, 2)
    .toUpperCase();

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center gap-4 border-b border-[#EBE7E4] bg-white px-4 shadow-[0_1px_0_rgba(0,0,0,0.02)] sm:px-6">
      {/* Mobile menu trigger */}
      <button
        onClick={onMenuClick}
        className="flex h-9 w-9 items-center justify-center rounded-[10px] text-text-secondary hover:bg-bg-subtle lg:hidden"
        aria-label="Open menu"
      >
        <Menu size={18} />
      </button>

      {/* Page context — spacer on desktop */}
      <div className="flex-1" />

      {/* User identity */}
      <div className="flex items-center gap-2.5 rounded-[11px] border border-border px-2.5 py-1.5">
        <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-primary-dark text-[11.5px] font-bold text-white">
          {initials}
        </div>
        <div className="hidden leading-tight sm:block">
          <p className="text-[12.5px] font-semibold text-text-primary">{displayName}</p>
          <p className="text-[10.5px] text-text-secondary">Super Admin</p>
        </div>
      </div>
    </header>
  );
}

/* ------------------------------------------------------------------ */
/*  Shell                                                              */
/* ------------------------------------------------------------------ */

export function AdminShell({ children }: { children: React.ReactNode }) {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="flex min-h-screen bg-[#FBFAF9]">
      <Sidebar
        collapsed={sidebarCollapsed}
        onToggle={() => setSidebarCollapsed(!sidebarCollapsed)}
        mobileOpen={mobileOpen}
        onMobileClose={() => setMobileOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar onMenuClick={() => setMobileOpen(true)} />

        <main className="mx-auto w-full max-w-[1440px] flex-1 px-5 py-6 sm:px-7">
          {children}
        </main>
      </div>
    </div>
  );
}
