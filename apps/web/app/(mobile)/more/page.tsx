'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { LogOut, KeyRound, ChevronRight } from 'lucide-react';
import { TopBar } from '@/components/mobile/TopBar';
import { Card } from '@/components/ui/Card';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { useAuth } from '@/lib/auth-context';

const ROLE_LABELS: Record<string, string> = {
  SUPER_ADMIN: 'Super Admin',
  OVERSEER: 'Overseer',
  GOVERNOR: 'Governor',
  LEADER: 'Leader',
  MINISTRY_LEADER: 'Ministry Leader',
};

function displayName(profile: NonNullable<ReturnType<typeof useAuth>['profile']>): string {
  if (profile.governor) return profile.governor.displayName;
  return profile.email ?? profile.phone ?? 'User';
}

function orgSummary(profile: NonNullable<ReturnType<typeof useAuth>['profile']>): string | null {
  const parts: string[] = [];

  if (profile.governor?.area?.name) {
    parts.push(profile.governor.area.name);
  } else if (profile.area?.name) {
    parts.push(profile.area.name);
  }

  if (profile.bacenta?.name) {
    parts.push(profile.bacenta.name);
  }

  return parts.length > 0 ? parts.join(' · ') : null;
}

export default function MorePage() {
  const router = useRouter();
  const { profile, logout } = useAuth();
  const [loggingOut, setLoggingOut] = useState(false);

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await logout();
    } catch {
      setLoggingOut(false);
    }
  }

  if (!profile) return null;

  const name = displayName(profile);
  const org = orgSummary(profile);

  return (
    <>
      <TopBar title="More" />
      <main className="flex flex-col gap-3 p-4">
        {/* Profile summary */}
        <Card className="flex items-center gap-4 !p-4">
          <Avatar name={name} size={48} />
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-text-primary truncate">{name}</p>
            <Badge variant="neutral">{ROLE_LABELS[profile.roleName] ?? profile.roleName}</Badge>
            {org && (
              <p className="mt-1 text-xs text-text-secondary truncate">{org}</p>
            )}
            {profile.email && (
              <p className="text-xs text-text-secondary truncate">{profile.email}</p>
            )}
            {profile.phone && (
              <p className="text-xs text-text-secondary truncate">{profile.phone}</p>
            )}
          </div>
        </Card>

        {/* Actions */}
        <Card className="flex flex-col divide-y divide-border !p-0">
          <button
            onClick={() => router.push('/change-password')}
            className="flex items-center gap-3 px-4 py-3 text-left"
          >
            <KeyRound size={18} className="shrink-0 text-text-secondary" />
            <span className="flex-1 text-sm text-text-primary">Change Password</span>
            <ChevronRight size={16} className="text-text-secondary" />
          </button>

          <button
            onClick={handleLogout}
            disabled={loggingOut}
            className="flex items-center gap-3 px-4 py-3 text-left"
          >
            <LogOut size={18} className="shrink-0 text-danger" />
            <span className="flex-1 text-sm text-danger">
              {loggingOut ? 'Signing out…' : 'Sign Out'}
            </span>
          </button>
        </Card>

        <p className="text-center text-xs text-text-secondary mt-4">
          State of the Flock · First Love Church
        </p>
      </main>
    </>
  );
}
