'use client';

import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { AuthProvider, useAuth } from '@/lib/auth-context';
import { BottomNav } from '@/components/mobile/BottomNav';
import { LoadingState } from '@/components/ui/StateMessage';

function MobileShellInner({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { profile, loading, error } = useAuth();

  const isSuperAdmin = !loading && profile !== null && profile.roleName === 'SUPER_ADMIN';
  const isSuperAdminFollowUps = isSuperAdmin && pathname === '/follow-ups';

  useEffect(() => {
    if (isSuperAdmin && !isSuperAdminFollowUps) {
      router.replace('/admin');
    }
  }, [isSuperAdmin, isSuperAdminFollowUps, router]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg-subtle">
        <LoadingState label="Loading your dashboard…" />
      </div>
    );
  }

  if (!profile) {
    return error ? <div role="alert" className="mx-auto mt-12 max-w-md rounded-lg border border-border bg-white p-5 text-center text-sm text-text-secondary">{error}<button type="button" className="ml-2 font-medium text-primary underline" onClick={() => window.location.reload()}>Try again</button></div> : null;
  }
  if (profile.roleName === 'SUPER_ADMIN' && !isSuperAdminFollowUps) return null;

  return (
    <div className="min-h-screen bg-bg-subtle pb-16">
      {children}
      <BottomNav roleName={profile.roleName} />
    </div>
  );
}

export default function MobileLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider>
      <MobileShellInner>{children}</MobileShellInner>
    </AuthProvider>
  );
}
