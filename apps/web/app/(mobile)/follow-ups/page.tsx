'use client';

import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { Plus } from 'lucide-react';
import { TopBar } from '@/components/mobile/TopBar';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Avatar } from '@/components/ui/Avatar';
import { LoadingState, StateMessage } from '@/components/ui/StateMessage';
import { useAuth } from '@/lib/auth-context';
import { followUpApi, FollowUp, ApiError } from '@/lib/api-client';

type Tab = 'TODAY' | 'OVERDUE' | 'ALL';

function typeLabel(type: FollowUp['type']) {
  return { HOME_VISIT: 'Home Visit', PHONE_CALL: 'Phone Call', WHATSAPP: 'WhatsApp', COUNSELING: 'Counseling', OTHER: 'Other' }[type];
}

function startOfTodayIso() { const d = new Date(); d.setHours(0, 0, 0, 0); return d.toISOString(); }
function startOfTomorrowIso() { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(0, 0, 0, 0); return d.toISOString(); }

export default function FollowUpsPage() {
  const { accessToken } = useAuth();
  const [tab, setTab] = useState<Tab>('TODAY');
  const [today, setToday] = useState<FollowUp[]>([]);
  const [overdue, setOverdue] = useState<FollowUp[]>([]);
  const [all, setAll] = useState<FollowUp[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [completingId, setCompletingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    setError(null);
    try {
      const [todayRes, overdueRes, allRes] = await Promise.all([
        followUpApi.listFiltered(accessToken, { dueAfter: startOfTodayIso(), dueBefore: startOfTomorrowIso() }),
        followUpApi.list(accessToken, 'OVERDUE'),
        followUpApi.list(accessToken),
      ]);
      setToday(todayRes);
      setOverdue(overdueRes);
      setAll(allRes);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load follow-ups.');
    } finally {
      setLoading(false);
    }
  }, [accessToken]);

  useEffect(() => { load(); }, [load]);

  async function handleComplete(id: string) {
    if (!accessToken) return;
    setCompletingId(id);
    try {
      await followUpApi.complete(accessToken, id);
      load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not complete this follow-up.');
    } finally {
      setCompletingId(null);
    }
  }

  const list = tab === 'TODAY' ? today : tab === 'OVERDUE' ? overdue : all;

  return (
    <>
      <TopBar title="My Follow-Ups" />
      <main className="flex flex-col gap-3 p-4 pb-24">
        <div className="flex gap-2">
          {([['TODAY', `Today (${today.length})`], ['OVERDUE', `Overdue (${overdue.length})`], ['ALL', 'All']] as [Tab, string][]).map(([t, label]) => (
            <button key={t} onClick={() => setTab(t)} className={`min-h-[36px] flex-1 rounded-pill text-xs font-semibold ${tab === t ? 'bg-primary text-white' : 'border border-border bg-white text-text-secondary'}`}>
              {label}
            </button>
          ))}
        </div>

        {loading && <LoadingState />}
        {error && <StateMessage tone="error" title="Something went wrong" description={error} />}
        {!loading && !error && list.length === 0 && (
          <StateMessage title="No follow-ups" description={tab === 'TODAY' ? 'Nothing due today.' : tab === 'OVERDUE' ? 'Nothing overdue.' : 'No follow-ups yet.'} />
        )}

        {!loading &&
          list.map((fu) => (
            <Card key={fu.id} className="flex flex-col gap-2">
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-3">
                  <Avatar name={fu.person.fullName} size={36} />
                  <div>
                    <p className="text-sm font-semibold text-text-primary">{fu.person.fullName}</p>
                    <p className="text-xs text-text-secondary">{typeLabel(fu.type)}</p>
                  </div>
                </div>
                {fu.status === 'OVERDUE' && <Badge variant="danger">Overdue</Badge>}
                {fu.status === 'DONE' && <Badge variant="success">Done</Badge>}
                {fu.status === 'OPEN' && <Badge variant="neutral">Open</Badge>}
              </div>
              {fu.note && <p className="text-sm text-text-secondary">{fu.note}</p>}
              {fu.dueDate && <p className="text-xs text-text-secondary">Due {new Date(fu.dueDate).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</p>}
              {fu.status !== 'DONE' && (
                <Button variant="outline" onClick={() => handleComplete(fu.id)} disabled={completingId === fu.id}>
                  {completingId === fu.id ? 'Saving…' : 'Mark Complete'}
                </Button>
              )}
            </Card>
          ))}
      </main>

      <Link href="/follow-ups/new" className="fixed bottom-16 left-0 right-0 z-10 mx-4 mb-3 flex min-h-[48px] items-center justify-center gap-2 rounded-sm bg-primary text-sm font-semibold text-white">
        <Plus size={18} /> New Follow-Up
      </Link>
    </>
  );
}
