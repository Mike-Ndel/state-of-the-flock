'use client';

import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { ApiError, Bacenta, Person, bacentasApi, peopleApi } from '@/lib/api-client';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Card } from '@/components/ui/Card';
import { LoadingState, StateMessage } from '@/components/ui/StateMessage';

export default function EditPersonPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { accessToken, profile, logout } = useAuth();
  const logoutRef = useRef(logout);
  logoutRef.current = logout;
  const canManage = !!profile?.permissions?.includes('person:manage');
  const [person, setPerson] = useState<Person | null>(null);
  const [bacentas, setBacentas] = useState<Bacenta[]>([]);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [firstTimer, setFirstTimer] = useState(false);
  const [bacentaId, setBacentaId] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nameError, setNameError] = useState('');

  useEffect(() => {
    if (!accessToken || !canManage) return;
    let active = true;
    Promise.all([peopleApi.get(accessToken, id), bacentasApi.list(accessToken)])
      .then(([record, choices]) => { if (active) { setPerson(record); setName(record.fullName); setPhone(record.phone ?? ''); setFirstTimer(record.isFirstTimer); setBacentaId(record.bacentaId); setBacentas(choices); } })
      .catch((err) => { if (active) { if (err instanceof ApiError && err.status === 401) logoutRef.current(); else setError(err instanceof ApiError ? err.message : 'Could not load this person.'); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [accessToken, canManage, id]);

  const options = useMemo(
    () => bacentas
      .filter((item) => item.isActive !== false || item.id === person?.bacentaId)
      .map((item) => ({ value: item.id, label: `${item.name}${item.isActive === false ? ' (inactive)' : ''} — ${item.governor?.displayName ?? 'Governor'}` })),
    [bacentas, person?.bacentaId],
  );

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!person || !accessToken || saving) return;
    const cleanName = name.trim();
    if (!cleanName) { setNameError('Enter a name.'); return; }
    setNameError(''); setError(null); setSaving(true);
    try {
      const updated = await peopleApi.update(accessToken, id, {
        expected: { fullName: person.fullName, phone: person.phone, isFirstTimer: person.isFirstTimer, bacentaId: person.bacentaId },
        fullName: cleanName, phone: phone.trim() || null, isFirstTimer: firstTimer, bacentaId,
      });
      sessionStorage.setItem('stf_people_update', JSON.stringify({ id: updated.id, name: updated.fullName }));
      router.push('/admin/people');
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) logout();
      else setError(err instanceof ApiError ? err.message : 'Could not save changes. Reload the record and try again.');
    } finally { setSaving(false); }
  }

  if (!canManage) return <StateMessage tone="error" title="Access denied" description="You do not have permission to edit people records." />;
  if (loading) return <LoadingState label="Loading person…" />;
  if (error && !person) return <StateMessage tone="error" title="Could not load person" description={error} />;
  if (!person) return <StateMessage title="Person not found" />;

  return <section className="mx-auto flex max-w-2xl flex-col gap-5">
    <Link href="/admin/people" className="flex w-fit items-center gap-2 text-sm font-medium text-text-secondary hover:text-primary"><ArrowLeft size={16} />Back to people</Link>
    <div><p className="text-xs font-semibold uppercase tracking-widest text-primary">{person.stfCode}</p><h1 className="mt-1 text-2xl font-bold text-text-primary">Edit person</h1><p className="mt-1 text-sm text-text-secondary">Correct personal information or update organizational assignment.</p></div>
    <form onSubmit={submit} className="flex flex-col gap-4">
      <Card className="flex flex-col gap-4">
        <Input label="Full name" value={name} onChange={(e) => setName(e.target.value)} error={nameError} required maxLength={160} />
        <Input label="Phone number" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
        <Select label="Bacenta" value={bacentaId} onChange={(e) => setBacentaId(e.target.value)} options={options} />
        <label className="flex min-h-11 items-center gap-3 text-sm text-text-primary"><input type="checkbox" checked={firstTimer} onChange={(e) => setFirstTimer(e.target.checked)} className="h-4 w-4 accent-primary" />First timer</label>
        <div className="rounded-sm bg-bg-subtle p-3 text-xs text-text-secondary">STF code {person.stfCode} is system managed and cannot be changed.</div>
      </Card>
      {error && <StateMessage tone="error" title="Changes were not saved" description={error} />}
      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end"><Button type="button" variant="outline" onClick={() => router.push('/admin/people')}>Cancel</Button><Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save changes'}</Button></div>
    </form>
  </section>;
}
