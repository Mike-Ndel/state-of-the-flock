'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { TopBar } from '@/components/mobile/TopBar';
import { Button } from '@/components/ui/Button';
import { Avatar } from '@/components/ui/Avatar';
import { useAuth } from '@/lib/auth-context';
import { peopleApi, followUpApi, Person, FollowUp, ApiError } from '@/lib/api-client';

const TYPES: { value: FollowUp['type']; label: string }[] = [
  { value: 'HOME_VISIT', label: 'Home Visit' },
  { value: 'PHONE_CALL', label: 'Phone Call' },
  { value: 'WHATSAPP', label: 'WhatsApp' },
  { value: 'COUNSELING', label: 'Counseling' },
  { value: 'OTHER', label: 'Other' },
];

export default function NewFollowUpPage() {
  const { accessToken } = useAuth();
  const router = useRouter();

  const [search, setSearch] = useState('');
  const [people, setPeople] = useState<Person[]>([]);
  const [selectedPerson, setSelectedPerson] = useState<Person | null>(null);
  const [type, setType] = useState<FollowUp['type']>('PHONE_CALL');
  const [dueDate, setDueDate] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!accessToken || selectedPerson) return;
    const handle = setTimeout(() => {
      peopleApi.list(accessToken, search || undefined).then(setPeople).catch(() => setPeople([]));
    }, 250);
    return () => clearTimeout(handle);
  }, [accessToken, search, selectedPerson]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!accessToken) return;
    setError(null);
    if (!selectedPerson) {
      setError('Please select a member.');
      return;
    }
    setSubmitting(true);
    try {
      await followUpApi.create(accessToken, { personId: selectedPerson.id, type, note: note.trim() || undefined, dueDate: dueDate || undefined });
      router.push('/follow-ups');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not create this follow-up.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <TopBar title="New Follow-Up" showBack />
      <main className="p-4">
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label className="text-[13px] font-medium text-text-secondary">Member</label>
            {selectedPerson ? (
              <div className="flex items-center justify-between rounded-sm border border-border p-3">
                <div className="flex items-center gap-3">
                  <Avatar name={selectedPerson.fullName} size={32} />
                  <span className="text-sm font-medium text-text-primary">{selectedPerson.fullName}</span>
                </div>
                <button type="button" onClick={() => setSelectedPerson(null)} className="text-xs font-semibold text-primary">Change</button>
              </div>
            ) : (
              <>
                <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search member…" className="min-h-[44px] rounded-sm border border-border px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary" />
                {search && people.length > 0 && (
                  <div className="flex flex-col divide-y divide-border rounded-sm border border-border">
                    {people.slice(0, 6).map((p) => (
                      <button key={p.id} type="button" onClick={() => { setSelectedPerson(p); setSearch(''); }} className="flex items-center gap-3 p-3 text-left">
                        <Avatar name={p.fullName} size={28} />
                        <span className="text-sm text-text-primary">{p.fullName}</span>
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-[13px] font-medium text-text-secondary">Follow-Up Type</label>
            <select value={type} onChange={(e) => setType(e.target.value as FollowUp['type'])} className="min-h-[44px] rounded-sm border border-border px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary">
              {TYPES.map((t) => (<option key={t.value} value={t.value}>{t.label}</option>))}
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-[13px] font-medium text-text-secondary">Due Date (optional)</label>
            <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="min-h-[44px] rounded-sm border border-border px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary" />
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-[13px] font-medium text-text-secondary">Notes</label>
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} placeholder="Add any notes…" className="rounded-sm border border-border p-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary" />
          </div>

          {error && <p className="text-sm text-danger">{error}</p>}

          <Button type="submit" fullWidth disabled={submitting}>{submitting ? 'Saving…' : 'Save Follow-Up'}</Button>
        </form>
      </main>
    </>
  );
}
