'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { TopBar } from '@/components/mobile/TopBar';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/lib/auth-context';
import { peopleApi, ApiError } from '@/lib/api-client';

export default function NewMemberPage() {
  const { accessToken, profile } = useAuth();
  const router = useRouter();

  const bacentaOptions = profile?.governor?.bacentas ?? (profile?.bacenta ? [profile.bacenta] : []);

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [isFirstTimer, setIsFirstTimer] = useState(false);
  const [bacentaId, setBacentaId] = useState(bacentaOptions.length === 1 ? bacentaOptions[0].id : '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!accessToken) return;
    setError(null);

    if (!fullName.trim()) {
      setError('Full name is required.');
      return;
    }
    if (!bacentaId) {
      setError('Please select a Bacenta.');
      return;
    }

    setSubmitting(true);
    try {
      const person = await peopleApi.create(accessToken, { fullName: fullName.trim(), phone: phone.trim() || undefined, isFirstTimer, bacentaId });
      router.push(`/members/${person.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not add this member.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <TopBar title="Add Member" showBack />
      <main className="p-4">
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <Input label="Full Name" value={fullName} onChange={(e) => setFullName(e.target.value)} />
          <Input label="Phone (optional)" value={phone} onChange={(e) => setPhone(e.target.value)} />

          {bacentaOptions.length > 1 && (
            <div className="flex flex-col gap-1.5">
              <label className="text-[13px] font-medium text-text-secondary">Bacenta</label>
              <select value={bacentaId} onChange={(e) => setBacentaId(e.target.value)} className="min-h-[44px] rounded-sm border border-border px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary">
                <option value="">Select a Bacenta</option>
                {bacentaOptions.map((b) => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </select>
            </div>
          )}

          <label className="flex items-center gap-2 text-sm text-text-primary">
            <input type="checkbox" checked={isFirstTimer} onChange={(e) => setIsFirstTimer(e.target.checked)} className="h-5 w-5 rounded-sm border-border accent-primary" />
            This is a First Timer
          </label>

          {error && <p className="text-sm text-danger">{error}</p>}

          <Button type="submit" fullWidth disabled={submitting}>
            {submitting ? 'Saving…' : 'Save Member'}
          </Button>
        </form>
      </main>
    </>
  );
}
