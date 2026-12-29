'use client';

import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { Ban, Check, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { LoadingState, StateMessage } from '@/components/ui/StateMessage';
import { useAuth } from '@/lib/auth-context';
import { ApiError, Area, ChurchService, areasApi, servicesApi } from '@/lib/api-client';

type DirectoryKind = 'areas' | 'services';
type StatusFilter = 'ALL' | 'ACTIVE' | 'INACTIVE';

function isActive(value: { isActive?: boolean }) {
  return value.isActive !== false;
}

function AreaMetrics({ area }: { area: Area }) {
  const governors = area.governors ?? [];
  const bacentas = governors.flatMap((governor) => governor.bacentas ?? []);
  const activeGovernors = governors.filter(isActive).length;
  const memberCount = bacentas.reduce((sum, bacenta) => sum + (bacenta._count?.people ?? 0), 0);
  const activeOverseers = area.users?.length ?? 0;
  return (
    <>
      <p className="text-sm text-text-secondary">
        {activeGovernors} active Governor{activeGovernors === 1 ? '' : 's'} · {bacentas.length} Bacenta{bacentas.length === 1 ? '' : 's'} · {memberCount} members
      </p>
      <p className="mt-1 text-xs text-text-secondary">
        Overseer accounts: {area.users?.length ? area.users.map((user) => user.email ?? user.phone ?? 'Contact unavailable').join(', ') : 'None'}
        {activeOverseers > 0 ? ` (${activeOverseers} active)` : ''}
      </p>
    </>
  );
}

function ServiceMetrics({ service }: { service: ChurchService }) {
  const governors = service.governors ?? [];
  const bacentas = governors.flatMap((governor) => governor.bacentas ?? []);
  const activeGovernors = governors.filter(isActive).length;
  const memberCount = bacentas.reduce((sum, bacenta) => sum + (bacenta._count?.people ?? 0), 0);
  return (
    <>
      <p className="text-sm text-text-secondary">
        {activeGovernors} active Governor{activeGovernors === 1 ? '' : 's'} · {bacentas.length} Bacenta{bacentas.length === 1 ? '' : 's'} · {memberCount} members
      </p>
      <p className="mt-1 text-xs text-text-secondary">
        Governors: {governors.length ? governors.map((governor) => `${governor.displayName} · ${governor.area.name}`).join(', ') : 'None assigned'}
      </p>
    </>
  );
}

export function AdminOrgUnitsDirectory({ kind }: { kind: DirectoryKind }) {
  const { accessToken } = useAuth();
  const [areas, setAreas] = useState<Area[]>([]);
  const [services, setServices] = useState<ChurchService[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [deactivatingId, setDeactivatingId] = useState<string | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [mutationError, setMutationError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    setError(null);
    try {
      if (kind === 'areas') setAreas(await areasApi.adminDirectory(accessToken));
      else setServices(await servicesApi.adminDirectory(accessToken));
    } catch (failure) {
      setError(failure instanceof ApiError ? failure.message : `Could not load ${kind}.`);
    } finally {
      setLoading(false);
    }
  }, [accessToken, kind]);

  useEffect(() => { void load(); }, [load]);

  const rows = useMemo(() => {
    const source: (Area | ChurchService)[] = kind === 'areas' ? areas : services;
    const query = search.trim().toLocaleLowerCase();
    return source.filter((item) => {
      if (statusFilter === 'ACTIVE' && !isActive(item)) return false;
      if (statusFilter === 'INACTIVE' && isActive(item)) return false;
      return !query || item.name.toLocaleLowerCase().includes(query);
    });
  }, [areas, services, kind, search, statusFilter]);

  async function create(event: FormEvent) {
    event.preventDefault();
    if (!accessToken || !newName.trim() || creating) return;
    setCreating(true);
    setCreateError(null);
    setMessage(null);
    try {
      if (kind === 'areas') await areasApi.create(accessToken, { name: newName.trim() });
      else await servicesApi.create(accessToken, { name: newName.trim() });
      setNewName('');
      setMessage(`${kind === 'areas' ? 'Area' : 'Service'} created.`);
      await load();
    } catch (failure) {
      setCreateError(failure instanceof ApiError ? failure.message : `Could not create ${kind === 'areas' ? 'Area' : 'Service'}.`);
    } finally {
      setCreating(false);
    }
  }

  async function save(item: Area | ChurchService) {
    if (!accessToken || !editingName.trim() || savingId) return;
    setSavingId(item.id);
    setMutationError(null);
    try {
      if (kind === 'areas') await areasApi.update(accessToken, item.id, { name: editingName.trim() });
      else await servicesApi.update(accessToken, item.id, { name: editingName.trim() });
      setEditingId(null);
      setMessage(`${kind === 'areas' ? 'Area' : 'Service'} renamed.`);
      await load();
    } catch (failure) {
      setMutationError(failure instanceof ApiError ? failure.message : 'Could not save this change.');
    } finally {
      setSavingId(null);
    }
  }

  async function deactivate(item: Area | ChurchService) {
    if (!accessToken || deactivatingId !== item.id) return;
    setSavingId(item.id);
    setMutationError(null);
    try {
      if (kind === 'areas') await areasApi.deactivate(accessToken, item.id);
      else await servicesApi.deactivate(accessToken, item.id);
      setDeactivatingId(null);
      setMessage(`${kind === 'areas' ? 'Area' : 'Service'} deactivated. Historical records remain intact.`);
      await load();
    } catch (failure) {
      setMutationError(failure instanceof ApiError ? failure.message : 'Could not deactivate this record.');
    } finally {
      setSavingId(null);
    }
  }

  async function deleteArea(area: Area) {
    if (!accessToken || kind !== 'areas' || deleteConfirmId !== area.id || savingId) return;
    setSavingId(area.id);
    setMutationError(null);
    try {
      await areasApi.delete(accessToken, area.id);
      setDeleteConfirmId(null);
      setMessage('Area deleted. Audit history remains available.');
      await load();
    } catch (failure) {
      setMutationError(failure instanceof ApiError ? failure.message : 'Could not delete this Area.');
    } finally {
      setSavingId(null);
    }
  }

  const label = kind === 'areas' ? 'Area' : 'Service';

  return (
    <div className="space-y-6">
      <header>
        <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-primary">Gatherings</p>
        <h1 className="mt-1 text-[26px] font-semibold tracking-tight text-text-primary" style={{ fontFamily: 'Georgia, serif' }}>{label}s</h1>
        <p className="mt-1 text-sm text-text-secondary">Manage {kind} while preserving existing organizational and attendance history.</p>
      </header>

      <section className="rounded-[14px] border border-[#EBE7E4] bg-white p-4 shadow-[0_1px_2px_rgba(28,20,16,0.04)] sm:p-5">
        <h2 className="mb-3 text-sm font-semibold text-text-primary">Create {label}</h2>
        <form onSubmit={create} className="flex flex-col gap-3 sm:flex-row">
          <label className="flex-1 text-xs font-semibold text-text-secondary">
            {label} name
            <input aria-label={`${label} name`} required maxLength={100} value={newName} onChange={(event) => setNewName(event.target.value)} placeholder={`Enter ${label.toLocaleLowerCase()} name`} className="mt-1 h-10 w-full rounded-[9px] border border-[#E6E0DC] px-3 text-sm font-normal text-text-primary focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15" />
          </label>
          <button type="submit" disabled={!newName.trim() || creating} className="inline-flex h-10 items-center justify-center gap-2 self-end rounded-[9px] bg-primary px-4 text-sm font-semibold text-white hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-50">
            <Plus size={16} /> {creating ? 'Creating…' : `Add ${label}`}
          </button>
        </form>
        {createError && <p role="alert" className="mt-3 text-sm text-danger">{createError}</p>}
        {message && <p role="status" className="mt-3 text-sm text-success">{message}</p>}
      </section>

      <section className="space-y-4">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
          <div>
            <h2 className="text-[17px] font-semibold text-text-primary">{label} directory</h2>
            <p className="text-xs text-text-secondary">{rows.length} of {(kind === 'areas' ? areas.length : services.length)} shown. Counts are based on current linked records.</p>
          </div>
          <div className="grid gap-2 sm:grid-cols-[minmax(220px,1fr)_160px]">
            <label className="relative block">
              <span className="sr-only">Search {kind}</span>
              <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-secondary" />
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={`Search ${kind}`} className="h-10 w-full rounded-[9px] border border-[#E6E0DC] bg-white pl-9 pr-3 text-sm" />
            </label>
            <select aria-label={`Filter ${kind} status`} value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as StatusFilter)} className="h-10 rounded-[9px] border border-[#E6E0DC] bg-white px-3 text-sm">
              <option value="ALL">All statuses</option><option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option>
            </select>
          </div>
        </div>

        {error && <StateMessage tone="error" title={`Could not load ${kind}`} description={error} action={<button type="button" onClick={() => void load()} className="text-sm font-semibold text-primary">Try again</button>} />}
        {loading ? <LoadingState label={`Loading ${kind}...`} /> : rows.length === 0 ? (
          <div className="rounded-[14px] border border-dashed border-[#D9D3CE] bg-white px-5 py-12 text-center">
            <p className="text-sm font-semibold text-text-primary">No {kind} found</p>
            <p className="mt-1 text-sm text-text-secondary">{search ? 'Change your search or filters.' : `Create the first ${label.toLocaleLowerCase()} to get started.`}</p>
          </div>
        ) : (
          <div className="space-y-3">
            {rows.map((item) => {
              const activeDependents = kind === 'areas'
                ? (item as Area).governors?.filter(isActive).length ?? 0
                : (item as ChurchService).governors?.filter(isActive).length ?? 0;
              const dependentUsers = kind === 'areas' ? (item as Area).users?.length ?? 0 : 0;
              const hasDependents = activeDependents + dependentUsers > 0;
              const area = kind === 'areas' ? item as Area : null;
              const allGovernors = area?._count?.governors ?? area?.governors?.length ?? 0;
              const allScopedUsers = area?._count?.users ?? area?.users?.length ?? 0;
              const deleteBlocked = allGovernors > 0 || allScopedUsers > 0;
              return (
                <article key={item.id} className="rounded-[14px] border border-[#EBE7E4] bg-white p-4 shadow-[0_1px_2px_rgba(28,20,16,0.04)] sm:p-5">
                  <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        {editingId === item.id ? (
                          <input aria-label={`Rename ${label}`} autoFocus maxLength={100} value={editingName} onChange={(event) => setEditingName(event.target.value)} className="h-9 min-w-[180px] rounded-[8px] border border-[#E6E0DC] px-3 text-sm font-semibold focus:border-primary focus:outline-none" />
                        ) : <h3 className="text-base font-semibold text-text-primary">{item.name}</h3>}
                        {isActive(item) ? <Badge variant="success">Active</Badge> : <Badge variant="neutral">Inactive</Badge>}
                      </div>
                      <div className="mt-2">
                        {kind === 'areas' ? <AreaMetrics area={item as Area} /> : <ServiceMetrics service={item as ChurchService} />}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {editingId === item.id ? (
                        <>
                          <button type="button" onClick={() => void save(item)} disabled={!editingName.trim() || savingId === item.id} className="inline-flex h-9 items-center gap-1.5 rounded-[8px] bg-primary px-3 text-xs font-semibold text-white disabled:opacity-50"><Check size={14} /> Save name</button>
                          <button type="button" onClick={() => { setEditingId(null); setMutationError(null); }} className="inline-flex h-9 items-center gap-1.5 rounded-[8px] border border-[#E6E0DC] px-3 text-xs font-semibold text-text-secondary"><X size={14} /> Cancel</button>
                        </>
                      ) : isActive(item) ? (
                        <>
                          <button type="button" onClick={() => { setEditingId(item.id); setEditingName(item.name); setMutationError(null); setDeactivatingId(null); }} className="inline-flex h-9 items-center gap-1.5 rounded-[8px] border border-[#E6E0DC] bg-white px-3 text-xs font-semibold text-text-primary hover:bg-[#F8F6F4]"><Pencil size={14} /> Rename</button>
                          <button type="button" onClick={() => { setDeactivatingId(deactivatingId === item.id ? null : item.id); setMutationError(null); }} disabled={hasDependents} title={hasDependents ? 'Active dependent records must be reassigned or deactivated first.' : undefined} className="inline-flex h-9 items-center gap-1.5 rounded-[8px] border border-[#F0D8D6] bg-white px-3 text-xs font-semibold text-danger hover:bg-[#FFF5F4] disabled:cursor-not-allowed disabled:opacity-50"><Ban size={14} /> Deactivate</button>
                        </>
                      ) : null}
                      {area && editingId !== item.id && <button type="button" onClick={() => { setDeleteConfirmId(deleteConfirmId === item.id ? null : item.id); setMutationError(null); setDeactivatingId(null); }} disabled={deleteBlocked} title={deleteBlocked ? 'Linked Governors or scoped accounts prevent deletion.' : undefined} className="inline-flex h-9 items-center gap-1.5 rounded-[8px] border border-[#F0D8D6] bg-white px-3 text-xs font-semibold text-danger hover:bg-[#FFF5F4] disabled:cursor-not-allowed disabled:opacity-50"><Trash2 size={14} /> Delete Area</button>}
                    </div>
                  </div>
                  {hasDependents && isActive(item) && <p className="mt-3 text-xs text-text-secondary">Deactivate is unavailable while {activeDependents} active Governor{activeDependents === 1 ? '' : 's'}{dependentUsers ? ` and ${dependentUsers} active Overseer account${dependentUsers === 1 ? '' : 's'}` : ''} still depend on this {label.toLocaleLowerCase()}.</p>}
                  {area && deleteBlocked && <p className="mt-3 text-xs text-text-secondary" aria-label={`Area deletion restriction for ${area.name}`}>Deletion is unavailable while {allGovernors ? `${allGovernors} linked Governor${allGovernors === 1 ? '' : 's'}` : ''}{allGovernors && allScopedUsers ? ' and ' : ''}{allScopedUsers ? `${allScopedUsers} scoped account${allScopedUsers === 1 ? '' : 's'}` : ''} remain. These links may retain Bacentas, members, attendance, follow-ups, and organization history. Deactivate the Area instead; linked records will be preserved.</p>}
                  {deactivatingId === item.id && (
                    <div className="mt-4 flex flex-col gap-3 rounded-[10px] bg-[#FFF5F4] p-3 sm:flex-row sm:items-center sm:justify-between">
                      <p className="text-xs text-text-primary">Deactivate <b>{item.name}</b>? Existing records remain available; new assignments will be blocked.</p>
                      <div className="flex gap-2">
                        <button type="button" onClick={() => setDeactivatingId(null)} className="h-9 rounded-[8px] border border-[#E6E0DC] bg-white px-3 text-xs font-semibold">Cancel</button>
                        <button type="button" onClick={() => void deactivate(item)} disabled={savingId === item.id} className="h-9 rounded-[8px] bg-danger px-3 text-xs font-semibold text-white disabled:opacity-50">{savingId === item.id ? 'Deactivating…' : 'Confirm deactivate'}</button>
                      </div>
                    </div>
                  )}
                  {deleteConfirmId === item.id && area && !deleteBlocked && (
                    <div className="mt-4 flex flex-col gap-3 rounded-[10px] bg-[#FFF5F4] p-3 sm:flex-row sm:items-center sm:justify-between">
                      <p className="text-xs text-text-primary">Delete <b>{area.name}</b>? This is permanent. Existing audit history remains, and no linked records will be deleted.</p>
                      <div className="flex gap-2">
                        <button type="button" onClick={() => { setDeleteConfirmId(null); setMutationError(null); }} className="h-9 rounded-[8px] border border-[#E6E0DC] bg-white px-3 text-xs font-semibold">Cancel</button>
                        <button type="button" onClick={() => void deleteArea(area)} disabled={savingId === item.id} className="h-9 rounded-[8px] bg-danger px-3 text-xs font-semibold text-white disabled:opacity-50">{savingId === item.id ? 'Deleting…' : 'Confirm delete'}</button>
                      </div>
                    </div>
                  )}
                  {mutationError && editingId === item.id && <p role="alert" className="mt-3 text-sm text-danger">{mutationError}</p>}
                  {mutationError && deactivatingId === item.id && <p role="alert" className="mt-3 text-sm text-danger">{mutationError}</p>}
                  {mutationError && deleteConfirmId === item.id && <p role="alert" className="mt-3 text-sm text-danger">{mutationError}</p>}
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
