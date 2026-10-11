'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { AuthProvider, useAuth } from '@/lib/auth-context';
import { LoadingState } from '@/components/ui/StateMessage';

function AdminShellInner({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { profile, loading } = useAuth();

  const shouldRedirect = !loading && profile !== null && profile.roleName !== 'SUPER_ADMIN';

  useEffect(() => {
    if (shouldRedirect) {
      router.replace('/dashboard');
    }
  }, [shouldRedirect, router]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg-subtle">
        <LoadingState label="Loading admin console…" />
      </div>
    );
  }

  if (!profile || profile.roleName !== 'SUPER_ADMIN') return null;

  return (
    <div className="min-h-screen bg-bg-subtle">
      {children}
    </div>
  );
}

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider>
      <AdminShellInner>{children}</AdminShellInner>
    </AuthProvider>
  );
}
