'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { LayoutDashboard, Users, ClipboardCheck, HeartHandshake, MoreHorizontal, LucideIcon } from 'lucide-react';
import { UserProfile } from '@/lib/api-client';

interface TabDef {
  href: string;
  label: string;
  icon: LucideIcon;
}

function tabsForRole(roleName: UserProfile['roleName']): TabDef[] {
  switch (roleName) {
    case 'OVERSEER':
      return [
        { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
        { href: '/submissions', label: 'Reports', icon: ClipboardCheck },
        { href: '/members', label: 'Members', icon: Users },
        { href: '/more', label: 'More', icon: MoreHorizontal },
      ];
    case 'GOVERNOR':
    case 'LEADER':
      return [
        { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
        { href: '/members', label: 'Members', icon: Users },
        { href: '/attendance', label: 'Attendance', icon: ClipboardCheck },
        { href: '/follow-ups', label: 'Follow-Ups', icon: HeartHandshake },
        { href: '/more', label: 'More', icon: MoreHorizontal },
      ];
    case 'SUPER_ADMIN':
      // SUPER_ADMIN should never reach the mobile layout / BottomNav.
      // Return an empty array as a safety net; the layout guard redirects first.
      return [];
    default:
      return [
        { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
        { href: '/members', label: 'Members', icon: Users },
        { href: '/more', label: 'More', icon: MoreHorizontal },
      ];
  }
}

export function BottomNav({ roleName }: { roleName: UserProfile['roleName'] }) {
  const pathname = usePathname();
  const tabs = tabsForRole(roleName);

  if (tabs.length === 0) return null;

  return (
    <nav className="fixed bottom-0 left-0 right-0 z-20 border-t border-border bg-white">
      <ul className="flex">
        {tabs.map((tab) => {
          const active = pathname === tab.href || pathname.startsWith(`${tab.href}/`);
          const Icon = tab.icon;
          return (
            <li key={tab.href} className="flex-1">
              <Link
                href={tab.href}
                className={`flex min-h-[56px] flex-col items-center justify-center gap-1 border-t-2 text-[11px] font-medium ${
                  active ? 'border-primary text-primary' : 'border-transparent text-text-secondary'
                }`}
              >
                <Icon size={20} />
                {tab.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
