'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Users,
  Building2,
  ScrollText,
  ArrowRightLeft,
  ArrowRight,
  AlertCircle,
} from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { usersApi, ApiError } from '@/lib/api-client';

/* ------------------------------------------------------------------ */
/*  Types & constants                                                  */
/* ------------------------------------------------------------------ */

interface QuickAction {
  label: string;
  description: string;
  icon: React.ElementType;
  href?: string;
  comingSoon?: boolean;
}

const QUICK_ACTIONS: QuickAction[] = [
  {
    label: 'User Management',
    description: 'Create and manage user accounts, assign roles, and control access to the platform.',
    icon: Users,
    href: '/admin/users',
  },
  {
    label: 'Organization Structure',
    description: 'Manage areas, governors, and bacentas across the church hierarchy.',
    icon: Building2,
    href: '/admin/organization',
  },
  {
    label: 'Audit Logs',
    description: 'View system activity, track changes, and review administrative actions.',
    icon: ScrollText,
    href: '/admin/audit-logs',
  },
  {
    label: 'Data Migration',
    description: 'Import membership records and review data from external sources.',
    icon: ArrowRightLeft,
    href: '/admin/migration',
  },
];

/* ------------------------------------------------------------------ */
/*  User count widget                                                  */
/* ------------------------------------------------------------------ */

function UserCountCard({ accessToken }: { accessToken: string }) {
  const [count, setCount] = useState<number | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    usersApi
      .list(accessToken)
      .then((users) => {
        if (!cancelled) setCount(users.length);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });
    return () => { cancelled = true; };
  }, [accessToken]);

  return (
    <div className="rounded-[14px] border border-[#EBE7E4] bg-white p-5 shadow-[0_1px_2px_rgba(28,20,16,0.04),0_1px_1px_rgba(28,20,16,0.03)]">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-[12px] font-semibold text-text-secondary">Registered Users</p>
          <p className="mt-1 text-[28px] font-semibold leading-none text-text-primary" style={{ fontFamily: 'Georgia, serif' }}>
            {count !== null ? count : error ? '—' : '...'}
          </p>
          {count !== null && count >= 200 && (
            <p className="mt-1 text-[11px] text-text-secondary">200+ accounts (showing cap)</p>
          )}
        </div>
        <div className="flex h-10 w-10 items-center justify-center rounded-[10px] bg-primary-soft text-primary">
          <Users size={20} />
        </div>
      </div>
      <Link
        href="/admin/users"
        className="mt-4 inline-flex items-center gap-1.5 text-[13px] font-semibold text-primary transition-colors hover:text-primary-dark"
      >
        View all users
        <ArrowRight size={14} />
      </Link>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Page component                                                     */
/* ------------------------------------------------------------------ */

export default function AdminDashboardPage() {
  const { profile, accessToken } = useAuth();

  if (!profile) return null;

  const displayName = profile.email?.split('@')[0] ?? 'Admin';

  return (
    <div>
      {/* Page header */}
      <div className="mb-6">
        <h1 className="text-[26px] font-semibold tracking-tight text-text-primary" style={{ fontFamily: 'Georgia, serif' }}>
          Welcome back, {displayName}
        </h1>
        <p className="mt-1 text-[13.5px] text-text-secondary">
          Manage your church platform from the admin console.
        </p>
      </div>

      {/* KPI row */}
      {accessToken && (
        <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <UserCountCard accessToken={accessToken} />
          {/* Placeholder KPI cards for future features */}
          {[
            { label: 'Areas', value: '—', note: 'Coming soon' },
            { label: 'Bacentas', value: '—', note: 'Coming soon' },
            { label: 'Pending Actions', value: '—', note: 'Coming soon' },
          ].map((kpi) => (
            <div
              key={kpi.label}
              className="rounded-[14px] border border-[#EBE7E4] bg-white p-5 shadow-[0_1px_2px_rgba(28,20,16,0.04),0_1px_1px_rgba(28,20,16,0.03)]"
            >
              <p className="text-[12px] font-semibold text-text-secondary">{kpi.label}</p>
              <p className="mt-1 text-[28px] font-semibold leading-none text-text-secondary/40" style={{ fontFamily: 'Georgia, serif' }}>
                {kpi.value}
              </p>
              <p className="mt-3 text-[11px] font-medium text-text-secondary/60">{kpi.note}</p>
            </div>
          ))}
        </div>
      )}

      {/* Quick Actions */}
      <div className="mb-4">
        <h2 className="text-[14.5px] font-bold text-text-primary">Admin Sections</h2>
        <p className="mt-0.5 text-[12px] text-text-secondary">Navigate to the areas of the platform you manage.</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        {QUICK_ACTIONS.map((action) => {
          const Icon = action.icon;
          const isLive = !!action.href;

          const cardContent = (
            <div
              className={`
                group relative flex gap-4 rounded-[14px] border border-[#EBE7E4] bg-white p-5 transition-all
                shadow-[0_1px_2px_rgba(28,20,16,0.04),0_1px_1px_rgba(28,20,16,0.03)]
                ${isLive
                  ? 'cursor-pointer hover:shadow-[0_6px_20px_-6px_rgba(28,20,16,0.12),0_2px_6px_-2px_rgba(28,20,16,0.06)] hover:border-[#E1DCD8]'
                  : 'opacity-60'
                }
              `}
            >
              <div className={`
                flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px]
                ${isLive ? 'bg-primary-soft text-primary' : 'bg-bg-subtle text-text-secondary'}
              `}>
                <Icon size={20} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <p className="text-[14px] font-semibold text-text-primary">{action.label}</p>
                  {!isLive && (
                    <span className="rounded-full bg-bg-subtle px-2 py-0.5 text-[10px] font-semibold text-text-secondary">
                      Coming soon
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-[12.5px] leading-relaxed text-text-secondary">{action.description}</p>
              </div>
              {isLive && (
                <ArrowRight
                  size={16}
                  className="mt-0.5 shrink-0 text-text-secondary/40 transition-transform group-hover:translate-x-0.5 group-hover:text-primary"
                />
              )}
            </div>
          );

          return isLive ? (
            <Link key={action.label} href={action.href!} className="block">
              {cardContent}
            </Link>
          ) : (
            <div key={action.label}>{cardContent}</div>
          );
        })}
      </div>

      {/* System info */}
      <div className="mt-8 flex items-start gap-2 rounded-[14px] border border-[#EBE7E4] bg-white px-5 py-4 shadow-[0_1px_2px_rgba(28,20,16,0.04)]">
        <AlertCircle size={16} className="mt-0.5 shrink-0 text-text-secondary" />
        <div>
          <p className="text-[13px] font-semibold text-text-primary">Platform Status</p>
          <p className="mt-0.5 text-[12px] leading-relaxed text-text-secondary">
            User Management, Organization Structure, Audit Logs, and Data Migration are available in the admin console.
            Additional dashboard metrics will appear here as more features come online.
          </p>
        </div>
      </div>

      <p className="mt-8 text-center text-[11px] text-text-secondary/60">
        State of the Flock &middot; First Love Church
      </p>
    </div>
  );
}
