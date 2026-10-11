'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { AuthProvider, useAuth } from '@/lib/auth-context';
import { BottomNav } from '@/components/mobile/BottomNav';
import { LoadingState } from '@/components/ui/StateMessage';

function MobileShellInner({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { profile, loading } = useAuth();

  const isSuperAdmin = !loading && profile !== null && profile.roleName === 'SUPER_ADMIN';

  useEffect(() => {
    if (isSuperAdmin) {
      router.replace('/admin');
    }
  }, [isSuperAdmin, router]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg-subtle">
        <LoadingState label="Loading your dashboard…" />
      </div>
    );
  }

  if (!profile || profile.roleName === 'SUPER_ADMIN') return null;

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
