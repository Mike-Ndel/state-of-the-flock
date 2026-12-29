'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Plus } from 'lucide-react';
import { TopBar } from '@/components/mobile/TopBar';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Avatar } from '@/components/ui/Avatar';
import { LoadingState, StateMessage } from '@/components/ui/StateMessage';
import { useAuth } from '@/lib/auth-context';
import { followUpApi, FollowUp, FollowUpAssignee, ApiError, Area, Governor, Bacenta, areasApi, governorsApi, bacentasApi } from '@/lib/api-client';

type Tab = 'TODAY' | 'OVERDUE' | 'ALL';
const TYPES: FollowUp['type'][] = ['HOME_VISIT', 'PHONE_CALL', 'WHATSAPP', 'COUNSELING', 'OTHER'];
function typeLabel(type: FollowUp['type']) {
  return { HOME_VISIT: 'Home Visit', PHONE_CALL: 'Phone Call', WHATSAPP: 'WhatsApp', COUNSELING: 'Counseling', OTHER: 'Other' }[type];
}
function startOfTodayIso() { const d = new Date(); d.setHours(0, 0, 0, 0); return d.toISOString(); }
function startOfTomorrowIso() { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(0, 0, 0, 0); return d.toISOString(); }

export default function FollowUpsPage() {
  const adminMode = usePathname().startsWith('/admin/follow-ups');
  const { accessToken, profile } = useAuth();
  const canManage = !!profile?.permissions?.includes('followup:manage:own_unit');
  const [tab, setTab] = useState<Tab>('TODAY');
  const [records, setRecords] = useState<FollowUp[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [completingId, setCompletingId] = useState<string | null>(null);
  const [completionTarget, setCompletionTarget] = useState<string | null>(null);
  const [completionNote, setCompletionNote] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editType, setEditType] = useState<FollowUp['type']>('PHONE_CALL');
  const [editNote, setEditNote] = useState('');
  const [editDueDate, setEditDueDate] = useState('');
  const [editAssignedToId, setEditAssignedToId] = useState('');
  const [assignees, setAssignees] = useState<FollowUpAssignee[]>([]);
  const [loadingAssignees, setLoadingAssignees] = useState(false);
  const [assigneeLoadFailed, setAssigneeLoadFailed] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [areas, setAreas] = useState<Area[]>([]);
  const [governors, setGovernors] = useState<Governor[]>([]);
  const [bacentas, setBacentas] = useState<Bacenta[]>([]);
  const [areaId, setAreaId] = useState('');
  const [governorId, setGovernorId] = useState('');
  const [bacentaId, setBacentaId] = useState('');
  const [dueAfter, setDueAfter] = useState('');
  const [dueBefore, setDueBefore] = useState('');
  const [filterError, setFilterError] = useState<string | null>(null);

  useEffect(() => {
    if (!adminMode || !accessToken) return;
    let active = true;
    Promise.all([areasApi.adminDirectory(accessToken), governorsApi.list(accessToken), bacentasApi.adminDirectory(accessToken)])
      .then(([areaRows, governorRows, bacentaRows]) => {
        if (!active) return;
        setAreas(areaRows);
        setGovernors(governorRows);
        setBacentas(bacentaRows);
      })
      .catch((err) => { if (active) setError(err instanceof ApiError ? err.message : 'Could not load organizational filters.'); });
    return () => { active = false; };
  }, [adminMode, accessToken]);

  const load = useCallback(async () => {
    if (!accessToken) return;
    if (adminMode && Boolean(dueAfter) !== Boolean(dueBefore)) {
      setFilterError('Choose both due date boundaries to filter follow-ups.');
      setRecords([]); setLoading(false);
      return;
    }
    if (adminMode && dueAfter && dueBefore && dueAfter > dueBefore) {
      setFilterError('The due from date must be on or before the due through date.');
      setRecords([]); setLoading(false);
      return;
    }
    setFilterError(null);
    setLoading(true);
    setError(null);
    try {
      const result = await followUpApi.listFiltered(accessToken, {
        dueAfter: dueAfter ? new Date(`${dueAfter}T00:00:00.000Z`).toISOString() : undefined,
        dueBefore: dueBefore ? new Date(`${dueBefore}T23:59:59.999Z`).toISOString() : undefined,
        areaId: areaId || undefined,
        governorId: governorId || undefined,
        bacentaId: bacentaId || undefined,
      });
      setRecords(result);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load follow-ups.');
    } finally {
      setLoading(false);
    }
  }, [accessToken, adminMode, dueAfter, dueBefore, areaId, governorId, bacentaId]);

  useEffect(() => { load(); }, [load]);

  async function handleComplete(id: string) {
    if (!accessToken || completingId) return;
    setCompletingId(id);
    setError(null);
    try {
      await followUpApi.complete(accessToken, id, completionNote.trim() || undefined);
      setCompletionTarget(null);
      setCompletionNote('');
      setSuccess('Follow-up marked complete.');
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not complete this follow-up.');
    } finally {
      setCompletingId(null);
    }
  }

  async function openEditor(fu: FollowUp) {
    if (!accessToken || fu.status === 'DONE') return;
    setError(null);
    setEditingId(fu.id);
    setEditType(fu.type);
    setEditNote(fu.note ?? '');
    setEditDueDate(fu.dueDate?.slice(0, 10) ?? '');
    setEditAssignedToId(fu.assignedToId ?? '');
    setAssigneeLoadFailed(false);
    setLoadingAssignees(true);
    try {
      const choices = await followUpApi.listAssignees(accessToken, fu.personId);
      setAssignees(choices);
      if (fu.assignedToId && !choices.some((user) => user.id === fu.assignedToId)) {
        setAssignees((current) => [...current, {
          id: fu.assignedToId!,
          email: fu.assignedTo?.email ?? null,
          phone: fu.assignedTo?.phone ?? null,
          role: fu.assignedTo?.role.name ?? 'Existing assignee',
        }]);
      }
    } catch (err) {
      setAssigneeLoadFailed(true);
      setAssignees(fu.assignedTo ? [{
        id: fu.assignedTo.id,
        email: fu.assignedTo.email,
        phone: fu.assignedTo.phone,
        role: fu.assignedTo.role.name,
      }] : []);
      setError(err instanceof ApiError ? err.message : 'Could not load eligible assignees. Other follow-up fields can still be updated.');
    } finally {
      setLoadingAssignees(false);
    }
  }

  async function saveUpdate(fu: FollowUp) {
    if (!accessToken || savingId) return;
    setSavingId(fu.id);
    setError(null);
    try {
      const dto = {
        type: editType,
        note: editNote.trim() || null,
        dueDate: editDueDate ? new Date(`${editDueDate}T00:00:00.000Z`).toISOString() : null,
        ...(editAssignedToId !== (fu.assignedToId ?? '') && !assigneeLoadFailed ? { assignedToId: editAssignedToId || null } : {}),
      };
      await followUpApi.update(accessToken, fu.id, dto);
      setEditingId(null);
      setSuccess('Follow-up details updated.');
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not update this follow-up.');
    } finally {
      setSavingId(null);
    }
  }

  const todayStart = new Date(startOfTodayIso()).getTime();
  const tomorrowStart = new Date(startOfTomorrowIso()).getTime();
  const today = records.filter((followUp) => {
    if (!followUp.dueDate) return false;
    const dueDate = new Date(followUp.dueDate).getTime();
    return dueDate >= todayStart && dueDate < tomorrowStart;
  });
  const overdue = records.filter((followUp) => followUp.status === 'OVERDUE');
  const list = tab === 'TODAY' ? today : tab === 'OVERDUE' ? overdue : records;

  return (
    <>
      {!adminMode && <TopBar title={profile?.roleName === 'SUPER_ADMIN' ? 'Follow-Ups' : 'My Follow-Ups'} />}
      {profile?.roleName === 'SUPER_ADMIN' && !adminMode && (
        <div className="flex items-center justify-between border-b border-border bg-white px-4 py-2 text-sm">
          <Link href="/admin/first-timers" className="font-medium text-primary hover:underline">Back to First Timers</Link>
          <Link href="/admin" className="font-medium text-primary hover:underline">Admin dashboard</Link>
        </div>
      )}
      <main className="flex flex-col gap-3 p-4 pb-24">
        {adminMode && <h1 className="text-2xl font-semibold text-text-primary">Follow-Ups</h1>}
        {adminMode && <section aria-label="Follow-up filters" className="grid gap-2 rounded-sm border border-border bg-white p-3 sm:grid-cols-2 lg:grid-cols-5">
          <label className="text-xs font-medium text-text-secondary">Area<select aria-label="Follow-up Area filter" value={areaId} onChange={(e) => { setAreaId(e.target.value); setGovernorId(''); setBacentaId(''); }} className="mt-1 min-h-10 w-full rounded-sm border border-border bg-white px-2"><option value="">All Areas</option>{areas.map((area) => <option key={area.id} value={area.id}>{area.name}</option>)}</select></label>
          <label className="text-xs font-medium text-text-secondary">Governor<select aria-label="Follow-up Governor filter" value={governorId} onChange={(e) => { setGovernorId(e.target.value); setBacentaId(''); }} className="mt-1 min-h-10 w-full rounded-sm border border-border bg-white px-2"><option value="">All Governors</option>{governors.filter((g) => !areaId || g.areaId === areaId).map((g) => <option key={g.id} value={g.id}>{g.displayName}</option>)}</select></label>
          <label className="text-xs font-medium text-text-secondary">Bacenta<select aria-label="Follow-up Bacenta filter" value={bacentaId} onChange={(e) => setBacentaId(e.target.value)} className="mt-1 min-h-10 w-full rounded-sm border border-border bg-white px-2"><option value="">All Bacentas</option>{bacentas.filter((b) => (!governorId || b.governorId === governorId) && (!areaId || b.governor?.area?.id === areaId)).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
          <label className="text-xs font-medium text-text-secondary">Due from<input aria-label="Follow-up due from" type="date" value={dueAfter} onChange={(e) => setDueAfter(e.target.value)} className="mt-1 min-h-10 w-full rounded-sm border border-border px-2" /></label>
          <label className="text-xs font-medium text-text-secondary">Due through<input aria-label="Follow-up due through" type="date" value={dueBefore} onChange={(e) => setDueBefore(e.target.value)} className="mt-1 min-h-10 w-full rounded-sm border border-border px-2" /></label>
          {filterError && <p role="alert" className="text-sm text-danger sm:col-span-2 lg:col-span-5">{filterError}</p>}
        </section>}
        <div className="flex gap-2">
          {([['TODAY', `Today (${today.length})`], ['OVERDUE', `Overdue (${overdue.length})`], ['ALL', 'All']] as [Tab, string][]).map(([t, label]) => (
            <button key={t} onClick={() => setTab(t)} className={`min-h-[36px] flex-1 rounded-pill text-xs font-semibold ${tab === t ? 'bg-primary text-white' : 'border border-border bg-white text-text-secondary'}`}>
              {label}
            </button>
          ))}
        </div>

        {loading && <LoadingState />}
        {error && <StateMessage tone="error" title="Something went wrong" description={error} />}
        {success && <p role="status" className="rounded-sm border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800">{success}</p>}
        {!loading && !error && list.length === 0 && (
          <StateMessage title="No follow-ups" description={tab === 'TODAY' ? 'Nothing due today.' : tab === 'OVERDUE' ? 'Nothing overdue.' : 'No follow-ups yet.'} />
        )}

        {!loading && list.map((fu) => (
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
            {fu.completionNote && <p className="rounded-sm bg-green-50 p-3 text-sm text-green-900"><span className="font-semibold">Outcome:</span> {fu.completionNote}</p>}
            <p className="text-xs text-text-secondary">Responsible: {fu.assignedTo ? `${fu.assignedTo.email ?? fu.assignedTo.phone} · ${fu.assignedTo.role.name.replace('_', ' ')}` : 'Unassigned'}</p>
            {fu.dueDate && <p className="text-xs text-text-secondary">Due {new Date(fu.dueDate).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</p>}

            {canManage && fu.status !== 'DONE' && editingId === fu.id && (
              <div className="flex flex-col gap-3 rounded-sm border border-border bg-bg-subtle p-3">
                <label className="flex flex-col gap-1 text-xs font-medium text-text-secondary">Category
                  <select value={editType} onChange={(e) => setEditType(e.target.value as FollowUp['type'])} className="min-h-11 rounded-sm border border-border bg-white px-3 text-sm">
                    {TYPES.map((type) => <option key={type} value={type}>{typeLabel(type)}</option>)}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-xs font-medium text-text-secondary">Responsible person
                  <select value={editAssignedToId} onChange={(e) => setEditAssignedToId(e.target.value)} disabled={loadingAssignees || assigneeLoadFailed} className="min-h-11 rounded-sm border border-border bg-white px-3 text-sm">
                    <option value="">Unassigned</option>
                    {assignees.map((user) => <option key={user.id} value={user.id}>{user.email ?? user.phone ?? 'Existing assignee'} · {user.role.replace('_', ' ')}</option>)}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-xs font-medium text-text-secondary">Due date
                  <input type="date" value={editDueDate} onChange={(e) => setEditDueDate(e.target.value)} className="min-h-11 rounded-sm border border-border bg-white px-3 text-sm" />
                </label>
                <label className="flex flex-col gap-1 text-xs font-medium text-text-secondary">Notes
                  <textarea value={editNote} onChange={(e) => setEditNote(e.target.value)} rows={3} className="rounded-sm border border-border bg-white p-3 text-sm" />
                </label>
                <div className="flex gap-2"><Button variant="outline" onClick={() => setEditingId(null)}>Cancel</Button><Button onClick={() => saveUpdate(fu)} disabled={savingId === fu.id}>{savingId === fu.id ? 'Saving…' : 'Save changes'}</Button></div>
              </div>
            )}

            {canManage && fu.status !== 'DONE' && editingId !== fu.id && (
              <div className="flex gap-2">
                <Button variant="outline" onClick={() => openEditor(fu)}>Edit</Button>
                <Button variant="outline" onClick={() => { setCompletionTarget(fu.id); setCompletionNote(''); }}>Mark Complete</Button>
              </div>
            )}
            {canManage && completionTarget === fu.id && fu.status !== 'DONE' && (
              <div className="flex flex-col gap-2 rounded-sm border border-border p-3">
                <label htmlFor={`completion-note-${fu.id}`} className="text-xs font-medium text-text-secondary">Outcome note (optional)</label>
                <textarea id={`completion-note-${fu.id}`} value={completionNote} onChange={(e) => setCompletionNote(e.target.value)} rows={2} className="rounded-sm border border-border p-3 text-sm" placeholder="Record the result of this follow-up" />
                <div className="flex gap-2"><Button variant="outline" onClick={() => setCompletionTarget(null)}>Cancel</Button><Button onClick={() => handleComplete(fu.id)} disabled={completingId === fu.id}>{completingId === fu.id ? 'Saving…' : 'Confirm completion'}</Button></div>
              </div>
            )}
          </Card>
        ))}
      </main>

      {canManage && <Link href={adminMode ? '/admin/follow-ups/new' : '/follow-ups/new'} className="fixed bottom-16 left-0 right-0 z-10 mx-4 mb-3 flex min-h-[48px] items-center justify-center gap-2 rounded-sm bg-primary text-sm font-semibold text-white">
        <Plus size={18} /> New Follow-Up
      </Link>}
    </>
  );
}
