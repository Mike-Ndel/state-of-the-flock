'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, Pencil } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { LoadingState, StateMessage } from '@/components/ui/StateMessage';
import { ApiError, FollowUp, Person, followUpApi, peopleApi } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';

export default function AdminPersonDetailsPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { accessToken, profile, logout } = useAuth();
  const logoutRef = useRef(logout);
  logoutRef.current = logout;
  const canManage = !!profile?.permissions?.includes('person:manage');
  const [person, setPerson] = useState<Person | null>(null);
  const [followUps, setFollowUps] = useState<FollowUp[]>([]);
  const [followUpError, setFollowUpError] = useState<string | null>(null);
  const [followUpsLoading, setFollowUpsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!accessToken) return;
    let active = true;
    peopleApi.get(accessToken, id)
      .then((record) => { if (active) setPerson(record); })
      .catch((err) => { if (active) { if (err instanceof ApiError && err.status === 401) logoutRef.current(); else setError(err instanceof ApiError ? err.message : 'Could not load this person.'); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [accessToken, id]);

  useEffect(() => {
    if (!accessToken || !person?.isFirstTimer || !profile?.permissions?.includes('followup:manage:own_unit')) return;
    let active = true;
    setFollowUps([]);
    setFollowUpError(null);
    setFollowUpsLoading(true);
    followUpApi.listFiltered(accessToken, { personId: id })
      .then((records) => { if (active) setFollowUps(records); })
      .catch((err) => {
        if (active) setFollowUpError(err instanceof ApiError ? err.message : 'Could not load follow-up history.');
      })
      .finally(() => { if (active) setFollowUpsLoading(false); });
    return () => { active = false; };
  }, [accessToken, id, person?.isFirstTimer, profile?.permissions]);

  if (loading) return <LoadingState label="Loading person…" />;
  if (error) return <StateMessage tone="error" title="Could not load person" description={error} />;
  if (!person) return <StateMessage title="Person not found" />;

  return <section className="mx-auto flex max-w-2xl flex-col gap-5">
    <Link href="/admin/people" className="flex w-fit items-center gap-2 text-sm font-medium text-text-secondary hover:text-primary"><ArrowLeft size={16} />Back to people</Link>
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><div><p className="text-xs font-semibold uppercase tracking-widest text-primary">{person.stfCode}</p><h1 className="mt-1 text-2xl font-bold text-text-primary">{person.fullName}</h1></div>{canManage && <Button type="button" onClick={() => router.push(`/admin/people/${id}/edit`)}><Pencil size={16} className="mr-2" />Edit record</Button>}</div>
    <Card className="flex flex-col gap-4">
      <div className="flex items-center justify-between border-b border-border pb-3"><span className="text-sm text-text-secondary">First timer</span>{person.isFirstTimer ? <Badge variant="warning">Yes</Badge> : <span className="text-sm font-medium text-text-primary">No</span>}</div>
      <div className="flex items-center justify-between border-b border-border pb-3"><span className="text-sm text-text-secondary">Phone</span><span className="text-sm font-medium text-text-primary">{person.phone ?? '—'}</span></div>
      <div className="flex items-center justify-between border-b border-border pb-3"><span className="text-sm text-text-secondary">Bacenta</span><span className="text-sm font-medium text-text-primary">{person.bacenta?.name ?? '—'}</span></div>
      <div className="flex items-center justify-between border-b border-border pb-3"><span className="text-sm text-text-secondary">Area</span><span className="text-sm font-medium text-text-primary">{person.bacenta?.governor.area?.name ?? '—'}</span></div>
      <div className="flex items-center justify-between border-b border-border pb-3"><span className="text-sm text-text-secondary">Service</span><span className="text-sm font-medium text-text-primary">{person.bacenta?.governor.service?.name ?? '—'}</span></div>
      <div className="flex items-center justify-between border-b border-border pb-3"><span className="text-sm text-text-secondary">Governor</span><span className="text-sm font-medium text-text-primary">{person.bacenta?.governor.displayName ?? '—'}</span></div>
      <div className="flex items-center justify-between"><span className="text-sm text-text-secondary">Registered</span><span className="text-sm font-medium text-text-primary">{person.createdAt ? new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium' }).format(new Date(person.createdAt)) : '—'}</span></div>
    </Card>
    {person.isFirstTimer && profile?.permissions?.includes('followup:manage:own_unit') && (
      <Card className="flex flex-col gap-4">
        <h2 className="text-base font-semibold text-text-primary">Follow-up history</h2>
        {followUpError && <p role="alert" className="text-sm text-danger">{followUpError}</p>}
        {followUpsLoading && <p className="text-sm text-text-secondary">Loading follow-ups…</p>}
        {!followUpsLoading && !followUpError && followUps.length === 0 && <p className="text-sm text-text-secondary">No follow-ups recorded.</p>}
        {followUps.map((followUp) => (
          <div key={followUp.id} className="flex flex-col gap-1 border-t border-border pt-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm font-medium text-text-primary">{followUp.type.replaceAll('_', ' ')}</p>
              <p className="text-xs text-text-secondary">Due {followUp.dueDate ? new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium' }).format(new Date(followUp.dueDate)) : 'No due date'}</p>
            </div>
            <Badge variant={followUp.status === 'DONE' ? 'success' : followUp.status === 'OVERDUE' ? 'danger' : 'warning'}>{followUp.status}</Badge>
          </div>
        ))}
      </Card>
    )}
  </section>;
}
