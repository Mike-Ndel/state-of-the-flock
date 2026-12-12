'use client';

import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { Copy, Plus, Search } from 'lucide-react';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { LoadingState, StateMessage } from '@/components/ui/StateMessage';
import { ApiError, Area, Bacenta, ChurchService, Governor, LeadershipDirectoryFilters, LeadershipUserRecord, ProvisionedUser, areasApi, bacentasApi, governorsApi, servicesApi, usersApi } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';

const ROLE_OPTIONS = [
  { value: '', label: 'All leadership roles' },
  { value: 'OVERSEER', label: 'Overseer' },
  { value: 'GOVERNOR', label: 'Governor account' },
  { value: 'LEADER', label: 'Bacenta Leader' },
];

const STATUS_OPTIONS = [
  { value: '', label: 'All account statuses' },
  { value: 'true', label: 'Active' },
  { value: 'false', label: 'Inactive' },
];

const CREATE_ROLE_OPTIONS = ROLE_OPTIONS.slice(1);

function roleLabel(role: LeadershipUserRecord['role']['name']): string {
  return { OVERSEER: 'Overseer', GOVERNOR: 'Governor account', LEADER: 'Bacenta Leader' }[role];
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(date);
}

function accountLabel(user: LeadershipUserRecord): string {
  return user.email ?? user.phone ?? 'No contact recorded';
}

function userArea(user: LeadershipUserRecord): string {
  return user.area?.name ?? user.governor?.area.name ?? user.bacenta?.governor.area.name ?? '—';
}

function userService(user: LeadershipUserRecord): string {
  return user.governor?.service.name ?? user.bacenta?.governor.service.name ?? '—';
}

function userGovernor(user: LeadershipUserRecord): string {
  return user.governor?.displayName ?? user.bacenta?.governor.displayName ?? '—';
}

function userBacenta(user: LeadershipUserRecord): string {
  return user.bacenta?.name ?? '—';
}

function optionForBacenta(bacenta: Bacenta): string {
  const context = [bacenta.governor?.displayName, bacenta.governor?.area?.name, bacenta.governor?.service?.name].filter(Boolean);
  return `${bacenta.name}${context.length ? ` — ${context.join(' · ')}` : ''}`;
}

export function AdminLeadersDirectory() {
  const { accessToken, profile } = useAuth();
  const [users, setUsers] = useState<LeadershipUserRecord[]>([]);
  const [areas, setAreas] = useState<Area[]>([]);
  const [services, setServices] = useState<ChurchService[]>([]);
  const [governors, setGovernors] = useState<Governor[]>([]);
  const [bacentas, setBacentas] = useState<Bacenta[]>([]);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [roleName, setRoleName] = useState('');
  const [activeFilter, setActiveFilter] = useState('');
  const [areaId, setAreaId] = useState('');
  const [serviceId, setServiceId] = useState('');
  const [bacentaId, setBacentaId] = useState('');
  const [sort, setSort] = useState<'NEWEST' | 'OLDEST'>('NEWEST');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingOptions, setLoadingOptions] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [optionsError, setOptionsError] = useState<string | null>(null);
  const [mutationError, setMutationError] = useState<string | null>(null);
  const [mutationSuccess, setMutationSuccess] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [formOpen, setFormOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [newRole, setNewRole] = useState<'OVERSEER' | 'GOVERNOR' | 'LEADER'>('LEADER');
  const [newAreaId, setNewAreaId] = useState('');
  const [newGovernorId, setNewGovernorId] = useState('');
  const [newBacentaId, setNewBacentaId] = useState('');
  const [createdCredentials, setCreatedCredentials] = useState<ProvisionedUser | null>(null);
  const [copyMessage, setCopyMessage] = useState<string | null>(null);
  const [deactivatingId, setDeactivatingId] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    if (!accessToken) return;
    let active = true;
    setLoadingOptions(true);
    setOptionsError(null);
    Promise.all([
      areasApi.list(accessToken),
      servicesApi.list(accessToken),
      governorsApi.list(accessToken),
      bacentasApi.list(accessToken),
    ])
      .then(([areaRows, serviceRows, governorRows, bacentaRows]) => {
        if (!active) return;
        setAreas(areaRows);
        setServices(serviceRows);
        setGovernors(governorRows);
        setBacentas(bacentaRows);
      })
      .catch((err) => {
        if (active) setOptionsError(err instanceof ApiError ? err.message : 'Could not load organization choices.');
      })
      .finally(() => { if (active) setLoadingOptions(false); });
    return () => { active = false; };
  }, [accessToken]);

  const filters = useMemo<LeadershipDirectoryFilters>(() => ({
    search: debouncedSearch || undefined,
    roleName: roleName ? roleName as LeadershipDirectoryFilters['roleName'] : undefined,
    isActive: activeFilter === '' ? undefined : activeFilter === 'true',
    areaId: areaId || undefined,
    serviceId: serviceId || undefined,
    bacentaId: bacentaId || undefined,
    sort,
    page,
    pageSize,
  }), [debouncedSearch, roleName, activeFilter, areaId, serviceId, bacentaId, sort, page, pageSize]);

  const loadUsers = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    setError(null);
    try {
      const result = await usersApi.leadershipDirectory(accessToken, filters);
      setUsers(result.items);
      setTotal(result.total);
      setPage(result.page);
      setPageSize(result.pageSize);
      setTotalPages(result.totalPages);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load the leadership directory.');
    } finally {
      setLoading(false);
    }
  }, [accessToken, filters]);

  useEffect(() => {
    const timer = setTimeout(() => { void loadUsers(); }, 200);
    return () => clearTimeout(timer);
  }, [loadUsers, refreshKey]);

  function resetPage() {
    setPage(1);
  }

  function resetForm() {
    setContactEmail('');
    setContactPhone('');
    setNewRole('LEADER');
    setNewAreaId('');
    setNewGovernorId('');
    setNewBacentaId('');
    setFormError(null);
  }

  async function createLeader(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!accessToken || creating) return;
    if (!contactEmail.trim() && !contactPhone.trim()) {
      setFormError('Enter an email address or phone number.');
      return;
    }
    if (newRole === 'OVERSEER' && !newAreaId) {
      setFormError('Select the Overseer’s Area.');
      return;
    }
    if (newRole === 'GOVERNOR' && !newGovernorId) {
      setFormError('Select the Governor organizational record.');
      return;
    }
    if (newRole === 'LEADER' && !newBacentaId) {
      setFormError('Select the Leader’s Bacenta.');
      return;
    }

    setCreating(true);
    setFormError(null);
    try {
      const result = await usersApi.create(accessToken, {
        email: contactEmail.trim() || undefined,
        phone: contactPhone.trim() || undefined,
        roleName: newRole,
        ...(newRole === 'OVERSEER' ? { areaId: newAreaId } : {}),
        ...(newRole === 'GOVERNOR' ? { governorId: newGovernorId } : {}),
        ...(newRole === 'LEADER' ? { bacentaId: newBacentaId } : {}),
      });
      setCreatedCredentials(result);
      setCopyMessage(null);
      setMutationSuccess(null);
      setFormError(null);
      setContactEmail('');
      setContactPhone('');
      setNewAreaId('');
      setNewGovernorId('');
      setNewBacentaId('');
      setRoleName(newRole);
      setActiveFilter('true');
      setPage(1);
      setRefreshKey((value) => value + 1);
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Could not provision this leader account.');
    } finally {
      setCreating(false);
    }
  }

  async function deactivate(user: LeadershipUserRecord) {
    if (!accessToken || user.id === profile?.userId || deactivatingId) return;
    const contact = accountLabel(user);
    if (!window.confirm(`Deactivate ${contact}? This will revoke their active sessions and prevent sign-in.`)) return;
    setDeactivatingId(user.id);
    setMutationError(null);
    setMutationSuccess(null);
    try {
      await usersApi.deactivate(accessToken, user.id);
      setMutationSuccess(`${contact} was deactivated.`);
      setRefreshKey((value) => value + 1);
    } catch (err) {
      setMutationError(err instanceof ApiError ? err.message : 'Could not deactivate this account.');
    } finally {
      setDeactivatingId(null);
    }
  }

  async function copyTemporaryPassword() {
    if (!createdCredentials) return;
    try {
      await navigator.clipboard.writeText(createdCredentials.temporaryPassword);
      setCopyMessage('Temporary password copied. Share it securely; it is shown only once here.');
    } catch {
      setCopyMessage('Clipboard access is unavailable. Select and copy the temporary password manually.');
    }
  }

  const pageStart = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const pageEnd = Math.min(page * pageSize, total);
  const selectedGovernor = governors.find((governor) => governor.id === newGovernorId);
  const selectedBacenta = bacentas.find((bacenta) => bacenta.id === newBacentaId);
  const activeAreas = areas.filter((area) => area.isActive !== false);
  const activeGovernors = governors.filter((governor) =>
    governor.isActive !== false && governor.area?.isActive !== false && governor.service?.isActive !== false);
  const activeBacentas = bacentas.filter((bacenta) =>
    bacenta.isActive !== false &&
    bacenta.governor?.isActive !== false &&
    bacenta.governor?.area?.isActive !== false &&
    bacenta.governor?.service?.isActive !== false);

  return (
    <section className="flex flex-col gap-5">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">People</p>
          <h1 className="mt-1 text-[26px] font-semibold tracking-tight text-text-primary" style={{ fontFamily: 'Georgia, serif' }}>Leaders</h1>
          <p className="mt-1 text-sm text-text-secondary">Leadership accounts and their actual organizational assignments.</p>
        </div>
        <Button type="button" onClick={() => { resetForm(); setCreatedCredentials(null); setFormOpen(true); }}>
          <Plus size={16} className="mr-2" />Add Leader
        </Button>
      </header>

      {mutationSuccess && <p role="status" className="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">{mutationSuccess}</p>}
      {mutationError && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{mutationError}</p>}

      <Card className="!rounded-xl !border-[#EBE7E4] !p-4 !shadow-[0_1px_3px_rgba(28,20,16,0.06)]">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="flex flex-col gap-1.5 text-[13px] font-medium text-text-secondary">
            Search
            <div className="relative">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-secondary" />
              <input aria-label="Search leaders" value={search} onChange={(event) => { setSearch(event.target.value); resetPage(); }} placeholder="Email, phone or Governor name" className="min-h-[44px] w-full rounded-sm border border-border bg-white pl-9 pr-3 text-sm text-text-primary focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary" />
            </div>
          </label>
          <Select label="Role" value={roleName} onChange={(event) => { setRoleName(event.target.value); resetPage(); }} options={ROLE_OPTIONS} />
          <Select label="Status" value={activeFilter} onChange={(event) => { setActiveFilter(event.target.value); resetPage(); }} options={STATUS_OPTIONS} />
          <Select label="Area" value={areaId} onChange={(event) => { setAreaId(event.target.value); resetPage(); }} placeholder="All areas" options={areas.map((area) => ({ value: area.id, label: area.name }))} />
          <Select label="Service" value={serviceId} onChange={(event) => { setServiceId(event.target.value); resetPage(); }} placeholder="All services" options={services.map((service) => ({ value: service.id, label: service.name }))} />
          <Select label="Bacenta" value={bacentaId} onChange={(event) => { setBacentaId(event.target.value); resetPage(); }} placeholder="All Bacentas" options={bacentas.map((bacenta) => ({ value: bacenta.id, label: optionForBacenta(bacenta) }))} />
          <Select label="Sort" value={sort} onChange={(event) => { setSort(event.target.value as 'NEWEST' | 'OLDEST'); resetPage(); }} options={[
            { value: 'NEWEST', label: 'Newest accounts' },
            { value: 'OLDEST', label: 'Oldest accounts' },
          ]} />
        </div>
        {optionsError && <p role="alert" className="mt-3 text-sm text-danger">{optionsError}</p>}
        {loadingOptions && <p className="mt-3 text-xs text-text-secondary">Loading organization filters…</p>}
      </Card>

      {loading && <LoadingState label="Loading leadership directory…" />}
      {!loading && error && <StateMessage tone="error" title="Could not load leaders" description={error} action={<button type="button" onClick={() => void loadUsers()} className="text-sm font-semibold text-primary">Try again</button>} />}
      {!loading && !error && users.length === 0 && <StateMessage title="No leadership accounts found" description={search || roleName || activeFilter || areaId || serviceId || bacentaId ? 'Try adjusting the filters.' : 'No Overseer, Governor or Leader accounts have been provisioned.'} />}

      {!loading && !error && users.length > 0 && (
        <Card className="!overflow-hidden !rounded-xl !border-[#EBE7E4] !p-0 !shadow-[0_1px_3px_rgba(28,20,16,0.06)]">
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <p className="text-sm text-text-secondary">{total.toLocaleString()} leadership {total === 1 ? 'account' : 'accounts'}</p>
            <p className="hidden text-xs text-text-secondary sm:block">Governor entities are organizational records; Governor accounts are user logins.</p>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-[1050px] w-full text-left text-sm">
              <thead className="bg-[#F8F6F4] text-xs font-semibold uppercase tracking-wide text-text-secondary">
                <tr>
                  <th scope="col" className="px-4 py-3">Account</th>
                  <th scope="col" className="px-4 py-3">Role</th>
                  <th scope="col" className="px-4 py-3">Area</th>
                  <th scope="col" className="px-4 py-3">Service</th>
                  <th scope="col" className="px-4 py-3">Governor entity</th>
                  <th scope="col" className="px-4 py-3">Bacenta</th>
                  <th scope="col" className="px-4 py-3">Status</th>
                  <th scope="col" className="px-4 py-3">Created</th>
                  <th scope="col" className="px-4 py-3">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {users.map((user) => {
                  const label = accountLabel(user);
                  const isCurrentUser = user.id === profile?.userId;
                  return (
                    <tr key={user.id} className="align-top hover:bg-[#FBFAF9]">
                      <td className="px-4 py-4">
                        <div className="flex items-center gap-3">
                          <Avatar name={label} size={36} />
                          <div className="min-w-0">
                            <p className="max-w-56 truncate font-medium text-text-primary">{label}</p>
                            {user.email && user.phone && <p className="mt-1 text-xs text-text-secondary">{user.phone}</p>}
                            <p className="mt-1 text-xs text-text-secondary sm:hidden">{roleLabel(user.role.name)} · {user.isActive ? 'Active' : 'Inactive'}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-4"><Badge variant="neutral">{roleLabel(user.role.name)}</Badge></td>
                      <td className="px-4 py-4 text-text-primary">{userArea(user)}</td>
                      <td className="px-4 py-4 text-text-primary">{userService(user)}</td>
                      <td className="px-4 py-4 text-text-primary">{userGovernor(user)}</td>
                      <td className="px-4 py-4 text-text-primary">{userBacenta(user)}</td>
                      <td className="px-4 py-4"><Badge variant={user.isActive ? 'success' : 'danger'}>{user.isActive ? 'Active' : 'Inactive'}</Badge></td>
                      <td className="px-4 py-4 text-text-secondary">{formatDate(user.createdAt)}</td>
                      <td className="px-4 py-4">
                        {user.isActive && !isCurrentUser
                          ? <Button type="button" variant="outline" className="!min-h-9 !px-3 !py-1.5 text-xs" disabled={deactivatingId === user.id} onClick={() => void deactivate(user)}>{deactivatingId === user.id ? 'Deactivating…' : 'Deactivate'}</Button>
                          : <span className="text-xs text-text-secondary">{isCurrentUser ? 'Current account' : '—'}</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <footer className="flex flex-col gap-3 border-t border-border px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between">
            <p className="text-text-secondary">Showing {pageStart}–{pageEnd} of {total.toLocaleString()} leadership accounts</p>
            <div className="flex flex-wrap items-center gap-2">
              <label className="sr-only" htmlFor="leaders-page-size">Rows per page</label>
              <select id="leaders-page-size" value={pageSize} onChange={(event) => { setPageSize(Number(event.target.value)); setPage(1); }} className="min-h-10 rounded-sm border border-border bg-white px-2 text-sm">
                {[10, 20, 50].map((size) => <option key={size} value={size}>{size} per page</option>)}
              </select>
              <Button type="button" variant="outline" className="!min-h-10 !py-2" disabled={page <= 1} onClick={() => setPage((value) => Math.max(1, value - 1))}>Previous</Button>
              <span aria-live="polite" className="px-1 text-xs text-text-secondary">Page {page} of {totalPages}</span>
              <Button type="button" variant="outline" className="!min-h-10 !py-2" disabled={page >= totalPages} onClick={() => setPage((value) => Math.min(totalPages, value + 1))}>Next</Button>
            </div>
          </footer>
        </Card>
      )}

      {formOpen && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 p-4" role="presentation">
          <section role="dialog" aria-modal="true" aria-labelledby="leader-form-title" className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-xl bg-white p-5 shadow-xl sm:p-6">
            {createdCredentials ? (
              <>
                <h2 id="leader-form-title" className="text-xl font-semibold text-text-primary" style={{ fontFamily: 'Georgia, serif' }}>Account provisioned</h2>
                <p className="mt-2 text-sm text-text-secondary">Share this temporary credential securely. It is shown only once and is not saved in browser storage.</p>
                <div className="mt-4 rounded-lg border border-border bg-[#F8F6F4] p-4">
                  <p className="text-xs font-medium uppercase tracking-wide text-text-secondary">Temporary password</p>
                  <code className="mt-2 block break-all text-base font-semibold text-text-primary">{createdCredentials.temporaryPassword}</code>
                  <Button type="button" variant="outline" className="mt-3" onClick={() => void copyTemporaryPassword()}><Copy size={15} className="mr-2" />Copy temporary password</Button>
                  {copyMessage && <p role="status" className="mt-2 text-xs text-text-secondary">{copyMessage}</p>}
                </div>
                <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">Initial password change is currently enforced by the frontend, not by backend route guards.</p>
                <div className="mt-5 flex justify-end"><Button type="button" onClick={() => { setCreatedCredentials(null); setCopyMessage(null); setFormOpen(false); }}>Done</Button></div>
              </>
            ) : (
              <>
                <h2 id="leader-form-title" className="text-xl font-semibold text-text-primary" style={{ fontFamily: 'Georgia, serif' }}>Add Leader</h2>
                <p className="mt-1 text-sm text-text-secondary">Provision an account and assign it to exactly one matching organizational scope.</p>
                <form onSubmit={createLeader} className="mt-5 flex flex-col gap-4">
                  <Select id="new-leader-role" label="Role" value={newRole} onChange={(event) => {
                    setNewRole(event.target.value as typeof newRole);
                    setNewAreaId('');
                    setNewGovernorId('');
                    setNewBacentaId('');
                    setFormError(null);
                  }} options={CREATE_ROLE_OPTIONS} />
                  <Input label="Email (optional)" type="email" autoComplete="email" value={contactEmail} onChange={(event) => setContactEmail(event.target.value)} />
                  <Input label="Phone (optional)" type="tel" autoComplete="tel" value={contactPhone} onChange={(event) => setContactPhone(event.target.value)} />
                  {newRole === 'OVERSEER' && <Select label="Area assignment" value={newAreaId} onChange={(event) => setNewAreaId(event.target.value)} placeholder="Select an Area" options={activeAreas.map((area) => ({ value: area.id, label: area.name }))} required />}
                  {newRole === 'GOVERNOR' && <>
                    <Select label="Governor organizational record" value={newGovernorId} onChange={(event) => setNewGovernorId(event.target.value)} placeholder="Select a Governor" options={activeGovernors.map((governor) => ({ value: governor.id, label: `${governor.displayName} — ${governor.area?.name ?? 'Area unavailable'} · ${governor.service?.name ?? 'Service unavailable'}` }))} required />
                    {selectedGovernor && <p className="text-xs text-text-secondary">Assigned to {selectedGovernor.area?.name ?? 'unknown Area'} · {selectedGovernor.service?.name ?? 'unknown Service'}. This is a Governor login account, not a new Governor entity.</p>}
                  </>}
                  {newRole === 'LEADER' && <>
                    <Select label="Bacenta assignment" value={newBacentaId} onChange={(event) => setNewBacentaId(event.target.value)} placeholder="Select a Bacenta" options={activeBacentas.map((bacenta) => ({ value: bacenta.id, label: optionForBacenta(bacenta) }))} required />
                    {selectedBacenta && <p className="text-xs text-text-secondary">Assigned to {selectedBacenta.governor?.displayName ?? 'unknown Governor'} · {selectedBacenta.governor?.area?.name ?? 'unknown Area'} · {selectedBacenta.governor?.service?.name ?? 'unknown Service'}.</p>}
                  </>}
                  {optionsError && <p role="alert" className="text-sm text-danger">{optionsError}</p>}
                  {formError && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{formError}</p>}
                  <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                    <Button type="button" variant="outline" onClick={() => { setFormOpen(false); resetForm(); }}>Cancel</Button>
                    <Button type="submit" disabled={creating || loadingOptions || Boolean(optionsError)}>{creating ? 'Provisioning…' : 'Create Account'}</Button>
                  </div>
                </form>
              </>
            )}
          </section>
        </div>
      )}
    </section>
  );
}
