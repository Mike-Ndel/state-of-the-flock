'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, CalendarDays, Users } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { LoadingState, StateMessage } from '@/components/ui/StateMessage';
import { useAuth } from '@/lib/auth-context';
import { ApiError, Bacenta, bacentasApi } from '@/lib/api-client';

export default function BacentaDetailsPage() {
  const { id } = useParams<{ id: string }>();
  const { accessToken } = useAuth();
  const [bacenta, setBacenta] = useState<Bacenta | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!accessToken || !id) return;
    let active = true;
    bacentasApi.get(accessToken, id)
      .then((result) => { if (active) setBacenta(result); })
      .catch((failure) => { if (active) setError(failure instanceof ApiError ? failure.message : 'Could not load Bacenta details.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [accessToken, id]);

  if (loading) return <LoadingState label="Loading Bacenta details..." />;
  if (error) return <StateMessage tone="error" title="Bacenta details unavailable" description={error} />;
  if (!bacenta) return null;

  return (
    <div className="space-y-6">
      <Link href="/admin/bacentas" className="inline-flex items-center gap-2 text-sm font-semibold text-primary"><ArrowLeft size={16} /> Back to Bacentas</Link>
      <header className="rounded-[15px] border border-[#EBE7E4] bg-white p-5 shadow-[0_1px_2px_rgba(28,20,16,0.04)] sm:p-6">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-[24px] font-semibold text-text-primary" style={{ fontFamily: 'Georgia, serif' }}>{bacenta.name}</h1>
          {bacenta.isActive === false ? <Badge variant="neutral">Inactive</Badge> : <Badge variant="success">Active</Badge>}
        </div>
        <p className="mt-2 text-sm text-text-secondary">
          {bacenta.governor?.displayName ?? 'Governor unavailable'} · {bacenta.governor?.area?.name ?? 'Area unavailable'} · {bacenta.governor?.service?.name ?? 'Service unavailable'}
        </p>
        <div className="mt-4 flex flex-wrap gap-4 text-xs text-text-secondary">
          <span className="inline-flex items-center gap-1.5"><Users size={14} /> {bacenta.people?.length ?? 0} current members</span>
          <span className="inline-flex items-center gap-1.5"><CalendarDays size={14} /> {bacenta.attendanceSessions?.length ?? 0} recent sessions</span>
        </div>
      </header>

      <div className="grid gap-5 xl:grid-cols-2">
        <section className="rounded-[14px] border border-[#EBE7E4] bg-white p-5 shadow-[0_1px_2px_rgba(28,20,16,0.04)]">
          <h2 className="mb-4 text-base font-semibold text-text-primary">Current members</h2>
          {!bacenta.people?.length ? <p className="text-sm text-text-secondary">No current members are assigned to this Bacenta.</p> : (
            <ul className="divide-y divide-[#F0ECE9]">
              {bacenta.people.map((person) => (
                <li key={person.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-text-primary">{person.fullName}</p>
                    <p className="text-xs text-text-secondary">{person.stfCode}{person.phone ? ` · ${person.phone}` : ''}</p>
                  </div>
                  {person.isFirstTimer && <Badge variant="info">First Timer</Badge>}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-[14px] border border-[#EBE7E4] bg-white p-5 shadow-[0_1px_2px_rgba(28,20,16,0.04)]">
          <h2 className="mb-4 text-base font-semibold text-text-primary">Recent attendance sessions</h2>
          {!bacenta.attendanceSessions?.length ? <p className="text-sm text-text-secondary">No attendance sessions have been recorded for this Bacenta.</p> : (
            <ul className="divide-y divide-[#F0ECE9]">
              {bacenta.attendanceSessions.map((session) => (
                <li key={session.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                  <div>
                    <p className="text-sm font-semibold text-text-primary">{new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(session.sundayDate))}</p>
                    <p className="text-xs text-text-secondary">{session._count?.records ?? 0} attendance marks</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={session.status === 'REVIEWED' ? 'success' : session.status === 'SUBMITTED' ? 'info' : session.status === 'OPEN' ? 'warning' : 'neutral'}>{session.status === 'CANCELLED' ? 'Cancelled' : session.status}</Badge>
                    <Link href={`/admin/attendance-sessions/${session.id}`} className="text-xs font-semibold text-primary">View</Link>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="rounded-[14px] border border-[#EBE7E4] bg-white p-5 shadow-[0_1px_2px_rgba(28,20,16,0.04)]">
        <h2 className="mb-4 text-base font-semibold text-text-primary">Organizational history</h2>
        {!bacenta.orgEventLinks?.length ? <p className="text-sm text-text-secondary">No organizational history events have been recorded for this Bacenta.</p> : (
          <ol className="space-y-3">
            {bacenta.orgEventLinks.map(({ role, orgEvent }) => (
              <li key={`${orgEvent.id}-${role}`} className="rounded-[10px] bg-[#F8F6F4] p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Badge variant="info">{orgEvent.eventType.replaceAll('_', ' ')}</Badge>
                  {orgEvent.occurredOn && <time className="text-xs text-text-secondary">{new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(orgEvent.occurredOn))}</time>}
                </div>
                <p className="mt-2 text-sm text-text-primary">{orgEvent.description}</p>
                <p className="mt-1 text-[11px] text-text-secondary">History link: {role}</p>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
