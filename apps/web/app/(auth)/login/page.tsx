'use client';

import { useState, FormEvent } from 'react';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { authApi, ApiError } from '@/lib/api-client';

export default function LoginPage() {
  const router = useRouter();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const result = await authApi.login(identifier, password);
      sessionStorage.setItem('stf_access_token', result.accessToken);
      sessionStorage.setItem('stf_refresh_token', result.refreshToken);

      if (result.mustChangePassword) {
        router.push('/change-password');
      } else {
        // Fetch the user profile to determine role-based redirect.
        // If this fails, clean up tokens so we don't leave a half-authenticated state.
        let profile;
        try {
          profile = await authApi.me(result.accessToken);
        } catch {
          sessionStorage.removeItem('stf_access_token');
          sessionStorage.removeItem('stf_refresh_token');
          throw new Error('Unable to load your profile. Please try signing in again.');
        }
        if (profile.roleName === 'SUPER_ADMIN') {
          router.push('/admin');
        } else {
          router.push('/dashboard');
        }
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : (err instanceof Error ? err.message : 'Something went wrong. Please try again.'));
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="flex min-h-screen w-full flex-col items-center justify-center bg-bg-subtle px-6 py-10 mobile-lg:px-4">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center gap-4 text-center">
          <Image src="/logo.jpg" alt="First Love Church" width={96} height={96} className="rounded-md" priority />
          <div>
            <h1 className="text-xl font-semibold text-text-primary">Welcome back!</h1>
            <p className="mt-1 text-sm text-text-secondary">Sign in to continue to State of the Flock</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <Input label="Email or Phone" type="text" autoComplete="username" value={identifier} onChange={(e) => setIdentifier(e.target.value)} required />
          <Input label="Password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />

          {error && (
            <p role="alert" className="rounded-sm bg-primary-soft px-3 py-2 text-sm text-danger">{error}</p>
          )}

          <Button type="submit" fullWidth disabled={loading}>
            {loading ? 'Signing in...' : 'Sign In'}
          </Button>
        </form>

        <p className="mt-6 text-center text-xs text-text-secondary">
          Don&apos;t have an account? <span className="font-medium text-primary">Contact your Super Admin.</span>
        </p>
      </div>
    </main>
  );
}
