'use client';

import { useState, FormEvent, useEffect } from 'react';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { authApi, ApiError, clearAuthTokens, getAccessToken } from '@/lib/api-client';

export default function ChangePasswordPage() {
  const router = useRouter();
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const token = getAccessToken();
    if (token) setAccessToken(token);
    else authApi.restoreSession().then(setAccessToken).catch(() => router.replace('/login'));
  }, [router]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (newPassword !== confirmPassword) {
      setError('New password and confirmation do not match.');
      return;
    }
    if (newPassword.length < 10) {
      setError('New password must be at least 10 characters.');
      return;
    }
    if (!accessToken) return;

    setLoading(true);
    try {
      await authApi.changePassword(accessToken, currentPassword, newPassword);
      await authApi.logout().catch(() => undefined);
      clearAuthTokens();
      router.push('/login');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="flex min-h-screen w-full flex-col items-center justify-center bg-bg-subtle px-6 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center gap-4 text-center">
          <Image src="/logo.jpg" alt="First Love Church" width={72} height={72} className="rounded-md" />
          <div>
            <h1 className="text-xl font-semibold text-text-primary">Set a new password</h1>
            <p className="mt-1 text-sm text-text-secondary">For your security, you must set a new password before continuing.</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <Input label="Temporary password" type="password" autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} required />
          <Input label="New password" type="password" autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} required minLength={10} />
          <Input label="Confirm new password" type="password" autoComplete="new-password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} required />

          {error && (
            <p role="alert" className="rounded-sm bg-primary-soft px-3 py-2 text-sm text-danger">{error}</p>
          )}

          <Button type="submit" fullWidth disabled={loading}>
            {loading ? 'Saving…' : 'Save & Continue'}
          </Button>
        </form>
      </div>
    </main>
  );
}
