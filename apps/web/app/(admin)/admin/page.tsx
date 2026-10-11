'use client';

import Image from 'next/image';
import { LogOut, Users, Building2, ScrollText, ArrowRightLeft } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { useAuth } from '@/lib/auth-context';

interface PlaceholderNavItem {
  label: string;
  description: string;
  icon: React.ElementType;
}

const PLANNED_SECTIONS: PlaceholderNavItem[] = [
  { label: 'User Management', description: 'Create and manage user accounts', icon: Users },
  { label: 'Organization Structure', description: 'Manage areas, governors, and bacentas', icon: Building2 },
  { label: 'Audit Logs', description: 'View system activity and changes', icon: ScrollText },
  { label: 'Data Migration', description: 'Import and review membership data', icon: ArrowRightLeft },
];

export default function AdminLandingPage() {
  const { profile, logout } = useAuth();

  if (!profile) return null;

  const displayName = profile.email ?? profile.phone ?? 'Super Admin';

  return (
    <div className="mx-auto max-w-3xl px-6 py-8">
      {/* Header */}
      <header className="mb-8 flex items-center justify-between">
        <div className="flex items-center gap-4">
          <Image src="/logo.jpg" alt="First Love Church" width={48} height={48} className="rounded-md" />
          <div>
            <h1 className="text-lg font-semibold text-text-primary">State of the Flock</h1>
            <p className="text-sm text-text-secondary">Admin Console</p>
          </div>
        </div>
        <button
          onClick={logout}
          className="flex items-center gap-2 rounded-sm px-3 py-2 text-sm text-text-secondary hover:bg-bg-subtle hover:text-danger transition-colors"
        >
          <LogOut size={16} />
          Sign Out
        </button>
      </header>

      {/* Identity card */}
      <Card className="mb-6">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-semibold text-text-primary">{displayName}</p>
            <Badge variant="info">Super Admin</Badge>
          </div>
        </div>
      </Card>

      {/* Navigation placeholders */}
      <h2 className="mb-3 text-sm font-semibold text-text-primary">Admin Sections</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        {PLANNED_SECTIONS.map((section) => {
          const Icon = section.icon;
          return (
            <Card key={section.label} className="relative opacity-60">
              <div className="flex items-start gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sm bg-bg-subtle">
                  <Icon size={18} className="text-text-secondary" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-text-primary">{section.label}</p>
                  <p className="text-xs text-text-secondary">{section.description}</p>
                </div>
              </div>
              <span className="absolute right-3 top-3 rounded-pill bg-bg-subtle px-2 py-0.5 text-[10px] font-medium text-text-secondary">
                Coming soon
              </span>
            </Card>
          );
        })}
      </div>

      <p className="mt-8 text-center text-xs text-text-secondary">
        State of the Flock &middot; First Love Church
      </p>
    </div>
  );
}
