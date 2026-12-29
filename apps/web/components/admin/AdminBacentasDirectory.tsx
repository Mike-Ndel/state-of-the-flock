'use client';

import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Ban, Check, ChevronRight, MapPin, Pencil, Plus, Search, X } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { LoadingState, StateMessage } from '@/components/ui/StateMessage';
import { useAuth } from '@/lib/auth-context';
import { ApiError, Bacenta, Governor, bacentasApi, governorsApi } from '@/lib/api-client';

type StatusFilter = 'ALL' | 'ACTIVE' | 'INACTIVE';

function isActive(governor: Governor) {
  return governor.isActive !== false &&
    governor.area?.isActive !== false &&
    governor.service?.isActive !== false;
}

function dateLabel(value?: string) {
  if (!value) return 'No attendance recorded';
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(value));
}

export default function AdminBacentasDirectory() {
  const { accessToken } = useAuth();
  const [bacentas, setBacentas] = useState<Bacenta[]>([]);
  const [governors, setGovernors] = useState<Governor[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [optionsError, setOptionsError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [newName, setNewName] = useState('');
  const [newGovernorId, setNewGovernorId] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [editingGovernorId, setEditingGovernorId] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [deactivatingId, setDeactivatingId] = useState<string | null>(null);
  const [mutationError, setMutationError] = useState<string | null>(null);

  const loadBacentas = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    setError(null);
    try {
      setBacentas(await bacentasApi.adminDirectory(accessToken));
    } catch (failure) {
      setError(failure instanceof ApiError ? failure.message : 'Could not load Bacentas.');
    } finally {
      setLoading(false);
    }
  }, [accessToken]);

  useEffect(() => { void loadBacentas(); }, [loadBacentas]);

  useEffect(() => {
    if (!accessToken) return;
    governorsApi.list(accessToken)
      .then((rows) => {
        setGovernors(rows);
        const firstActive = rows.find(isActive);
        if (firstActive) setNewGovernorId(firstActive.id);
      })
      .catch((failure) => setOptionsError(failure instanceof ApiError ? failure.message : 'Could not load Governor options.'));
  }, [accessToken]);

  const activeGovernors = useMemo(() => governors.filter(isActive), [governors]);
  const selectedGovernor = activeGovernors.find((governor) => governor.id === newGovernorId);
  const rows = bacentas.filter((bacenta) => {
    if (statusFilter === 'ACTIVE' && bacenta.isActive === false) return false;
    if (statusFilter === 'INACTIVE' && bacenta.isActive !== false) return false;
    const query = search.trim().toLocaleLowerCase();
    return !query || [
      bacenta.name,
      bacenta.governor?.displayName ?? '',
      bacenta.governor?.area?.name ?? '',
      bacenta.governor?.service?.name ?? '',
    ].some((value) => value.toLocaleLowerCase().includes(query));
  });

  async function create(event: FormEvent) {
    event.preventDefault();
    if (!accessToken || !newName.trim() || !newGovernorId || creating) return;
    setCreating(true);
    setCreateError(null);
    setMessage(null);
    try {
      await bacentasApi.create(accessToken, { name: newName.trim(), governorId: newGovernorId });
      setNewName('');
      setMessage('Bacenta created. Its Governor, Area and Service context is available in attendance and people workflows.');
      await loadBacentas();
    } catch (failure) {
      setCreateError(failure instanceof ApiError ? failure.message : 'Could not create Bacenta.');
    } finally {
      setCreating(false);
    }
  }

  async function save(bacenta: Bacenta) {
    if (!accessToken || !editingName.trim() || !editingGovernorId || savingId) return;
    setSavingId(bacenta.id);
    setMutationError(null);
    try {
      await bacentasApi.update(accessToken, bacenta.id, {
        name: editingName.trim(),
        governorId: editingGovernorId,
        expectedName: bacenta.name,
        expectedGovernorId: bacenta.governorId,
      });
      setEditingId(null);
      setMessage('Bacenta updated. Members and attendance remain attached to this Bacenta; the Governor change is recorded in organizational history.');
      await loadBacentas();
    } catch (failure) {
      setMutationError(failure instanceof ApiError ? failure.message : 'Could not update this Bacenta.');
    } finally {
      setSavingId(null);
    }
  }

  async function deactivate(bacenta: Bacenta) {
    if (!accessToken || deactivatingId !== bacenta.id) return;
    setSavingId(bacenta.id);
    setMutationError(null);
    try {
      await bacentasApi.deactivate(accessToken, bacenta.id);
      setDeactivatingId(null);
      setMessage('Bacenta closed. Attendance and organization history remain available.');
      await loadBacentas();
    } catch (failure) {
      setMutationError(failure instanceof ApiError ? failure.message : 'Could not close this Bacenta.');
    } finally {
      setSavingId(null);
    }
  }

  const selectClassName = 'h-10 rounded-[9px] border border-[#E6E0DC] bg-white px-3 text-sm text-text-primary focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15';

  return (
    <div className="space-y-6">
      <header>
        <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-primary">Gatherings</p>
        <h1 className="mt-1 text-[26px] font-semibold tracking-tight text-text-primary" style={{ fontFamily: 'Georgia, serif' }}>Bacentas</h1>
        <p className="mt-1 text-sm text-text-secondary">Manage Bacenta groups, current Governor assignment and preserved organization history.</p>
      </header>

      <section className="rounded-[14px] border border-[#EBE7E4] bg-white p-4 shadow-[0_1px_2px_rgba(28,20,16,0.04)] sm:p-5">
        <h2 className="mb-3 text-sm font-semibold text-text-primary">Create Bacenta</h2>
        <form onSubmit={create} className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] lg:items-end">
          <label className="text-xs font-semibold text-text-secondary">
            Bacenta name
            <input required maxLength={100} aria-label="New Bacenta name" value={newName} onChange={(event) => setNewName(event.target.value)} className={`${selectClassName} mt-1 w-full`} placeholder="Enter Bacenta name" />
          </label>
          <label className="text-xs font-semibold text-text-secondary">
            Governor
            <select required aria-label="New Bacenta Governor" value={newGovernorId} onChange={(event) => setNewGovernorId(event.target.value)} className={`${selectClassName} mt-1 w-full`}>
              <option value="">Select a Governor</option>
              {activeGovernors.map((governor) => <option key={governor.id} value={governor.id}>{governor.displayName} · {governor.area?.name ?? 'Area'} · {governor.service?.name ?? 'Service'}</option>)}
            </select>
          </label>
          <button type="submit" disabled={!newName.trim() || !newGovernorId || creating} className="inline-flex h-10 items-center justify-center gap-2 rounded-[9px] bg-primary px-4 text-sm font-semibold text-white hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-50"><Plus size={16} /> {creating ? 'Creating…' : 'Add Bacenta'}</button>
        </form>
        {selectedGovernor && <p className="mt-3 rounded-[9px] bg-[#F8F6F4] px-3 py-2 text-xs text-text-secondary">{selectedGovernor.displayName} · {selectedGovernor.area?.name ?? 'Area unavailable'} · {selectedGovernor.service?.name ?? 'Service unavailable'}</p>}
        {optionsError && <p role="alert" className="mt-3 text-sm text-danger">{optionsError}</p>}
        {createError && <p role="alert" className="mt-3 text-sm text-danger">{createError}</p>}
        {message && <p role="status" className="mt-3 text-sm text-success">{message}</p>}
      </section>

      <section className="space-y-4">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
          <div>
            <h2 className="text-[17px] font-semibold text-text-primary">Bacenta directory</h2>
            <p className="text-xs text-text-secondary">{rows.length} of {bacentas.length} shown · data reflects current organization assignments.</p>
          </div>
          <div className="grid gap-2 sm:grid-cols-[minmax(220px,1fr)_160px]">
            <label className="relative block">
              <span className="sr-only">Search Bacentas</span>
              <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-secondary" />
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name or organization" className="h-10 w-full rounded-[9px] border border-[#E6E0DC] bg-white pl-9 pr-3 text-sm" />
            </label>
            <select aria-label="Filter Bacenta status" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as StatusFilter)} className={selectClassName}>
              <option value="ALL">All statuses</option><option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option>
            </select>
          </div>
        </div>

        {error && <StateMessage tone="error" title="Could not load Bacentas" description={error} action={<button type="button" onClick={() => void loadBacentas()} className="text-sm font-semibold text-primary">Try again</button>} />}
        {loading ? <LoadingState label="Loading Bacentas..." /> : rows.length === 0 ? (
          <div className="rounded-[14px] border border-dashed border-[#D9D3CE] bg-white px-5 py-12 text-center">
            <p className="text-sm font-semibold text-text-primary">No Bacentas found</p>
            <p className="mt-1 text-sm text-text-secondary">{search ? 'Change your search or filters.' : 'Create the first Bacenta to get started.'}</p>
          </div>
        ) : (
          <div className="space-y-3">
            {rows.map((bacenta) => {
              const activeMemberCount = bacenta._count?.people ?? 0;
              const activeLeaderCount = bacenta.users?.length ?? 0;
              const hasDependents = activeMemberCount > 0 || activeLeaderCount > 0;
              const latestSession = bacenta.attendanceSessions?.[0];
              return (
                <article key={bacenta.id} className="rounded-[14px] border border-[#EBE7E4] bg-white p-4 shadow-[0_1px_2px_rgba(28,20,16,0.04)] sm:p-5">
                  <div className="flex flex-col justify-between gap-4 xl:flex-row xl:items-start">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        {editingId === bacenta.id ? (
                          <input aria-label="Edit Bacenta name" maxLength={100} value={editingName} onChange={(event) => setEditingName(event.target.value)} className="h-9 min-w-[180px] rounded-[8px] border border-[#E6E0DC] px-3 text-sm font-semibold" />
                        ) : <h3 className="text-base font-semibold text-text-primary">{bacenta.name}</h3>}
                        {bacenta.isActive === false ? <Badge variant="neutral">Inactive</Badge> : <Badge variant="success">Active</Badge>}
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-secondary">
                        {editingId === bacenta.id ? (
                          <select aria-label="Edit Bacenta Governor" value={editingGovernorId} onChange={(event) => setEditingGovernorId(event.target.value)} className={`${selectClassName} min-w-[240px]`}>
                            {governors.filter((governor) => isActive(governor) || governor.id === bacenta.governorId).map((governor) => <option key={governor.id} value={governor.id}>{governor.displayName} · {governor.area?.name ?? 'Area'} · {governor.service?.name ?? 'Service'}</option>)}
                          </select>
                        ) : (
                          <span>{bacenta.governor?.displayName ?? 'Governor unavailable'} · {bacenta.governor?.area?.name ?? 'Area unavailable'} · {bacenta.governor?.service?.name ?? 'Service unavailable'}</span>
                        )}
                        <span className="inline-flex items-center gap-1"><MapPin size={13} /> {activeMemberCount} members</span>
                        <span>{bacenta._count?.attendanceSessions ?? 0} sessions · latest {dateLabel(latestSession?.sundayDate)}</span>
                        {latestSession && <span>Latest status: {latestSession.status}</span>}
                      </div>
                      {editingId === bacenta.id && <p className="mt-2 text-[11px] text-text-secondary">Changing Governor does not move members or attendance records. The current assignment is updated and the reassignment is recorded as organizational history.</p>}
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <Link href={`/admin/bacentas/${bacenta.id}`} className="inline-flex h-9 items-center gap-1 rounded-[8px] border border-[#E6E0DC] bg-white px-3 text-xs font-semibold text-text-primary hover:bg-[#F8F6F4]">Details <ChevronRight size={14} /></Link>
                      {editingId === bacenta.id ? (
                        <>
                          <button type="button" onClick={() => void save(bacenta)} disabled={!editingName.trim() || !editingGovernorId || savingId === bacenta.id} className="inline-flex h-9 items-center gap-1 rounded-[8px] bg-primary px-3 text-xs font-semibold text-white disabled:opacity-50"><Check size={14} /> Save changes</button>
                          <button type="button" onClick={() => { setEditingId(null); setMutationError(null); }} className="inline-flex h-9 items-center gap-1 rounded-[8px] border border-[#E6E0DC] px-3 text-xs font-semibold text-text-secondary"><X size={14} /> Cancel</button>
                        </>
                      ) : bacenta.isActive !== false ? (
                        <>
                          <button type="button" onClick={() => { setEditingId(bacenta.id); setEditingName(bacenta.name); setEditingGovernorId(bacenta.governorId); setDeactivatingId(null); setMutationError(null); }} className="inline-flex h-9 items-center gap-1 rounded-[8px] border border-[#E6E0DC] bg-white px-3 text-xs font-semibold text-text-primary hover:bg-[#F8F6F4]"><Pencil size={14} /> Edit</button>
                          <button type="button" onClick={() => { setDeactivatingId(deactivatingId === bacenta.id ? null : bacenta.id); setMutationError(null); }} disabled={hasDependents} title={hasDependents ? 'Reassign current members and deactivate active Leader accounts before closing.' : undefined} className="inline-flex h-9 items-center gap-1 rounded-[8px] border border-[#F0D8D6] px-3 text-xs font-semibold text-danger disabled:cursor-not-allowed disabled:opacity-50"><Ban size={14} /> Close Bacenta</button>
                        </>
                      ) : null}
                    </div>
                  </div>
                  {hasDependents && bacenta.isActive !== false && <p className="mt-3 text-xs text-text-secondary">Closing is blocked while {activeMemberCount} members or {activeLeaderCount} active Leader accounts remain assigned. Reassign/deactivate those explicitly first.</p>}
                  {deactivatingId === bacenta.id && (
                    <div className="mt-4 flex flex-col gap-3 rounded-[10px] bg-[#FFF5F4] p-3 sm:flex-row sm:items-center sm:justify-between">
                      <p className="text-xs text-text-primary">Close <b>{bacenta.name}</b>? Existing attendance and organization history will be retained.</p>
                      <div className="flex gap-2">
                        <button type="button" onClick={() => setDeactivatingId(null)} className="h-9 rounded-[8px] border border-[#E6E0DC] bg-white px-3 text-xs font-semibold">Cancel</button>
                        <button type="button" onClick={() => void deactivate(bacenta)} disabled={savingId === bacenta.id} className="h-9 rounded-[8px] bg-danger px-3 text-xs font-semibold text-white disabled:opacity-50">{savingId === bacenta.id ? 'Closing…' : 'Confirm close'}</button>
                      </div>
                    </div>
                  )}
                  {mutationError && (editingId === bacenta.id || deactivatingId === bacenta.id) && <p role="alert" className="mt-3 text-sm text-danger">{mutationError}</p>}
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

const selectClassName = 'h-10 rounded-[9px] border border-[#E6E0DC] bg-white px-3 text-sm text-text-primary focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15';
