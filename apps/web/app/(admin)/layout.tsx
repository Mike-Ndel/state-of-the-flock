'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { AuthProvider, useAuth } from '@/lib/auth-context';
import { LoadingState } from '@/components/ui/StateMessage';
import { AdminShell } from '@/components/admin/AdminShell';

function AdminShellInner({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { profile, loading, error } = useAuth();

  const shouldRedirect = !loading && profile !== null && profile.roleName !== 'SUPER_ADMIN';

  useEffect(() => {
    if (shouldRedirect) {
      router.replace('/dashboard');
    }
  }, [shouldRedirect, router]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FBFAF9]">
        <LoadingState label="Loading admin console…" />
      </div>
    );
  }

  if (!profile) {
    return error ? <div role="alert" className="mx-auto mt-12 max-w-md rounded-lg border border-border bg-white p-5 text-center text-sm text-text-secondary">{error}<button type="button" className="ml-2 font-medium text-primary underline" onClick={() => window.location.reload()}>Try again</button></div> : null;
  }
  if (profile.roleName !== 'SUPER_ADMIN') return null;

  return (
    <AdminShell>
      {children}
    </AdminShell>
  );
}

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider>
      <AdminShellInner>{children}</AdminShellInner>
    </AuthProvider>
  );
}
