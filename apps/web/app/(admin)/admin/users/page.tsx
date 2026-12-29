'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Ban, Pencil, Plus, Search, X } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { usersApi, UserRecord, ListUsersFilters, ApiError, areasApi, governorsApi, bacentasApi } from '@/lib/api-client';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Avatar } from '@/components/ui/Avatar';
import { Select } from '@/components/ui/Select';
import { StateMessage, LoadingState } from '@/components/ui/StateMessage';

/* ------------------------------------------------------------------ */
/*  Constants                                                          */
/* ------------------------------------------------------------------ */

const ROLE_OPTIONS = [
  { value: '', label: 'All roles' },
  { value: 'SUPER_ADMIN', label: 'Super Admin' },
  { value: 'OVERSEER', label: 'Overseer' },
  { value: 'GOVERNOR', label: 'Governor' },
  { value: 'LEADER', label: 'Leader' },
];

const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'true', label: 'Active' },
  { value: 'false', label: 'Inactive' },
];

const ROLE_DISPLAY: Record<string, string> = {
  SUPER_ADMIN: 'Super Admin',
  OVERSEER: 'Overseer',
  GOVERNOR: 'Governor',
  LEADER: 'Leader',
};

const API_RESULT_CAP = 200;
const DEBOUNCE_MS = 300;

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

/** Derive a display name for a user — email, phone, or role. */
function displayName(user: UserRecord): string {
  return user.email ?? user.phone ?? user.role.name;
}

/** Derive the organizational assignment text from the user's relations. */
function orgAssignment(user: UserRecord): string | null {
  if (user.bacenta) return user.bacenta.name;
  if (user.governor) return user.governor.displayName;
  if (user.area) return user.area.name;
  return null;
}

function formatDate(iso: string): string {
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso));
}

/* ------------------------------------------------------------------ */
/*  Page component                                                     */
/* ------------------------------------------------------------------ */

export default function UserManagementPage() {
  const { accessToken } = useAuth();

  /* Filter state */
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  /* Data state */
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [roleName, setRoleName] = useState<'SUPER_ADMIN' | 'OVERSEER' | 'GOVERNOR' | 'LEADER'>('LEADER');
  const [areaId, setAreaId] = useState('');
  const [governorId, setGovernorId] = useState('');
  const [bacentaId, setBacentaId] = useState('');
  const [areas, setAreas] = useState<Array<{ id: string; name: string }>>([]);
  const [governors, setGovernors] = useState<Array<{ id: string; displayName: string }>>([]);
  const [bacentas, setBacentas] = useState<Array<{ id: string; name: string }>>([]);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [temporaryCredential, setTemporaryCredential] = useState<{ user: string; password: string } | null>(null);
  const [deactivateId, setDeactivateId] = useState<string | null>(null);
  const [deactivating, setDeactivating] = useState(false);
  const [editingUser, setEditingUser] = useState<UserRecord | null>(null);
  const [editEmail, setEditEmail] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  /* Debounce search input */
  const debounceRef = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => {
    debounceRef.current = setTimeout(() => setDebouncedSearch(searchInput), DEBOUNCE_MS);
    return () => clearTimeout(debounceRef.current);
  }, [searchInput]);

  /* Fetch users when filters change */
  const fetchUsers = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    setError(null);
    try {
      const filters: ListUsersFilters = {};
      if (debouncedSearch.trim()) filters.search = debouncedSearch.trim();
      if (roleFilter) filters.roleName = roleFilter;
      if (statusFilter) filters.isActive = statusFilter === 'true';
      const data = await usersApi.list(accessToken, filters);
      setUsers(data);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('An unexpected error occurred while loading users.');
      }
    } finally {
      setLoading(false);
    }
  }, [accessToken, debouncedSearch, roleFilter, statusFilter]);

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  /* Whether any filters are active */
  const hasActiveFilters = debouncedSearch.trim() !== '' || roleFilter !== '' || statusFilter !== '';

  /* Clear all filters */
  function clearFilters() {
    setSearchInput('');
    setDebouncedSearch('');
    setRoleFilter('');
    setStatusFilter('');
  }

  async function openCreate() {
    setCreateOpen(true);
    setCreateError(null);
    setTemporaryCredential(null);
    if (!accessToken) return;
    try {
      const [areaRows, governorRows, bacentaRows] = await Promise.all([
        areasApi.list(accessToken),
        governorsApi.list(accessToken),
        bacentasApi.list(accessToken),
      ]);
      setAreas(areaRows.map((row) => ({ id: row.id, name: row.name })));
      setGovernors(governorRows.map((row) => ({ id: row.id, displayName: row.displayName })));
      setBacentas(bacentaRows.map((row) => ({ id: row.id, name: row.name })));
    } catch (failure) {
      setCreateError(failure instanceof ApiError ? failure.message : 'Could not load organizational assignment options.');
    }
  }

  async function createUser(event: React.FormEvent) {
    event.preventDefault();
    if (!accessToken || creating) return;
    if (!email.trim() && !phone.trim()) {
      setCreateError('Provide an email or phone number.');
      return;
    }
    if (roleName === 'OVERSEER' && !areaId) {
      setCreateError('Select exactly one Area for this Overseer.');
      return;
    }
    if (roleName === 'GOVERNOR' && !governorId) {
      setCreateError('Select exactly one Governor unit for this Governor.');
      return;
    }
    if (roleName === 'LEADER' && !bacentaId) {
      setCreateError('Select exactly one Bacenta for this Leader.');
      return;
    }
    setCreating(true);
    setCreateError(null);
    setMessage(null);
    try {
      const result = await usersApi.create(accessToken, {
        email: email.trim() || undefined,
        phone: phone.trim() || undefined,
        roleName,
        ...(roleName === 'OVERSEER' ? { areaId } : {}),
        ...(roleName === 'GOVERNOR' ? { governorId } : {}),
        ...(roleName === 'LEADER' ? { bacentaId } : {}),
      });
      setTemporaryCredential({
        user: result.user.email ?? result.user.phone ?? 'Provisioned account',
        password: result.temporaryPassword,
      });
      setEmail('');
      setPhone('');
      setAreaId('');
      setGovernorId('');
      setBacentaId('');
      await fetchUsers();
    } catch (failure) {
      setCreateError(failure instanceof ApiError ? failure.message : 'Could not provision this account.');
    } finally {
      setCreating(false);
    }
  }

  async function deactivateUser(userId: string) {
    if (!accessToken || deactivating) return;
    setDeactivating(true);
    setCreateError(null);
    setMessage(null);
    try {
      await usersApi.deactivate(accessToken, userId);
      setDeactivateId(null);
      setMessage('Account deactivated and existing sessions revoked.');
      await fetchUsers();
    } catch (failure) {
      setCreateError(failure instanceof ApiError ? failure.message : 'Could not deactivate this account.');
    } finally {
      setDeactivating(false);
    }
  }

  function beginEdit(user: UserRecord) {
    setEditingUser(user);
    setEditEmail(user.email ?? '');
    setEditPhone(user.phone ?? '');
    setEditError(null);
    setMessage(null);
  }

  async function updateUser(event: React.FormEvent) {
    event.preventDefault();
    if (!accessToken || !editingUser || savingEdit) return;
    const email = editEmail.trim();
    const phone = editPhone.trim();
    if (!email && !phone) {
      setEditError('Provide an email or phone number.');
      return;
    }
    setSavingEdit(true);
    setEditError(null);
    setMessage(null);
    try {
      await usersApi.update(accessToken, editingUser.id, {
        email: email || null,
        phone: phone || null,
      });
      setEditingUser(null);
      setMessage('Account details updated.');
      await fetchUsers();
    } catch (failure) {
      setEditError(failure instanceof ApiError ? failure.message : 'Could not update this account.');
    } finally {
      setSavingEdit(false);
    }
  }

  return (
    <div>
      {/* Page header */}
      <div className="mb-6">
        <div className="flex items-end justify-between gap-3">
          <div>
            <h1 className="text-[22px] font-semibold tracking-tight text-text-primary" style={{ fontFamily: 'Georgia, serif' }}>
              User Management
            </h1>
            <p className="mt-1 text-[13px] text-text-secondary">Provision, search and deactivate supported accounts</p>
          </div>
          {message && <p role="status" className="mb-4 rounded-md border border-green-200 bg-green-50 px-4 py-2 text-sm text-green-800">{message}</p>}
          {!createOpen && createError && <p role="alert" className="mb-4 text-sm text-danger">{createError}</p>}
          <button type="button" onClick={() => void openCreate()} className="inline-flex min-h-[44px] items-center gap-2 rounded-sm bg-primary px-4 text-sm font-semibold text-white hover:bg-primary-dark">
            <Plus size={16} /> Provision account
          </button>
        </div>
      </div>

      {createOpen && (
        <Card className="mb-4 !rounded-[14px] !border-[#EBE7E4] !p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-text-primary">Provision account</h2>
              <p className="mt-1 text-xs text-text-secondary">The temporary credential is shown once and the user must change it at first login.</p>
            </div>
            <button type="button" aria-label="Close provision account form" onClick={() => setCreateOpen(false)} className="rounded-md p-2 text-text-secondary hover:bg-bg-subtle"><X size={16} /></button>
          </div>
          {temporaryCredential ? (
            <div role="status" className="mt-4 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              <p className="font-semibold">Account provisioned: {temporaryCredential.user}</p>
              <p className="mt-1 break-all">Temporary password: <span className="font-mono font-semibold">{temporaryCredential.password}</span></p>
              <p className="mt-1 text-xs">Copy this credential now. It cannot be displayed again from this page.</p>
            </div>
          ) : (
            <form onSubmit={createUser} className="mt-4 grid gap-3 md:grid-cols-2">
              <label className="text-xs font-semibold text-text-secondary">Email
                <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="account@example.test" className="mt-1 h-10 w-full rounded-md border border-border px-3 text-sm font-normal" />
              </label>
              <label className="text-xs font-semibold text-text-secondary">Phone
                <input type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="+237..." className="mt-1 h-10 w-full rounded-md border border-border px-3 text-sm font-normal" />
              </label>
              <label className="text-xs font-semibold text-text-secondary">Role
                <select value={roleName} onChange={(event) => { setRoleName(event.target.value as typeof roleName); setAreaId(''); setGovernorId(''); setBacentaId(''); }} className="mt-1 h-10 w-full rounded-md border border-border px-3 text-sm font-normal">
                  <option value="SUPER_ADMIN">Super Admin</option>
                  <option value="OVERSEER">Overseer</option>
                  <option value="GOVERNOR">Governor</option>
                  <option value="LEADER">Leader</option>
                </select>
              </label>
              {roleName === 'OVERSEER' && <label className="text-xs font-semibold text-text-secondary">Area<select value={areaId} onChange={(event) => setAreaId(event.target.value)} className="mt-1 h-10 w-full rounded-md border border-border px-3 text-sm font-normal"><option value="">Select Area</option>{areas.map((area) => <option key={area.id} value={area.id}>{area.name}</option>)}</select></label>}
              {roleName === 'GOVERNOR' && <label className="text-xs font-semibold text-text-secondary">Governor unit<select value={governorId} onChange={(event) => setGovernorId(event.target.value)} className="mt-1 h-10 w-full rounded-md border border-border px-3 text-sm font-normal"><option value="">Select Governor</option>{governors.map((governor) => <option key={governor.id} value={governor.id}>{governor.displayName}</option>)}</select></label>}
              {roleName === 'LEADER' && <label className="text-xs font-semibold text-text-secondary">Bacenta<select value={bacentaId} onChange={(event) => setBacentaId(event.target.value)} className="mt-1 h-10 w-full rounded-md border border-border px-3 text-sm font-normal"><option value="">Select Bacenta</option>{bacentas.map((bacenta) => <option key={bacenta.id} value={bacenta.id}>{bacenta.name}</option>)}</select></label>}
              <div className="md:col-span-2 flex justify-end">
                <button type="submit" disabled={creating} className="inline-flex min-h-[44px] items-center rounded-md bg-primary px-4 text-sm font-semibold text-white disabled:opacity-50">{creating ? 'Provisioning…' : 'Create account'}</button>
              </div>
            </form>
          )}
          {createError && <p role="alert" className="mt-3 text-sm text-danger">{createError}</p>}
        </Card>
      )}

      {editingUser && (
        <Card className="mb-4 !rounded-[14px] !border-[#EBE7E4] !p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-text-primary">Edit account details</h2>
              <p className="mt-1 text-xs text-text-secondary">Role and organizational assignment are unchanged.</p>
            </div>
            <button type="button" aria-label="Close edit account form" onClick={() => setEditingUser(null)} disabled={savingEdit} className="rounded-md p-2 text-text-secondary hover:bg-bg-subtle disabled:opacity-50"><X size={16} /></button>
          </div>
          <form onSubmit={updateUser} className="mt-4 grid gap-3 md:grid-cols-2">
            <label className="text-xs font-semibold text-text-secondary">Email
              <input type="email" value={editEmail} onChange={(event) => setEditEmail(event.target.value)} placeholder="account@example.test" className="mt-1 h-10 w-full rounded-md border border-border px-3 text-sm font-normal" />
            </label>
            <label className="text-xs font-semibold text-text-secondary">Phone
              <input type="tel" value={editPhone} onChange={(event) => setEditPhone(event.target.value)} placeholder="+237..." className="mt-1 h-10 w-full rounded-md border border-border px-3 text-sm font-normal" />
            </label>
            {editError && <p role="alert" className="md:col-span-2 text-sm text-danger">{editError}</p>}
            <div className="md:col-span-2 flex justify-end gap-2">
              <button type="button" onClick={() => setEditingUser(null)} disabled={savingEdit} className="min-h-[44px] rounded-md border border-border px-4 text-sm disabled:opacity-50">Cancel</button>
              <button type="submit" disabled={savingEdit} className="inline-flex min-h-[44px] items-center rounded-md bg-primary px-4 text-sm font-semibold text-white disabled:opacity-50">{savingEdit ? 'Saving…' : 'Save account'}</button>
            </div>
          </form>
        </Card>
      )}

      {/* Search and filters */}
      <Card className="mb-4 !rounded-[14px] !border-[#EBE7E4] !p-4 !shadow-[0_1px_2px_rgba(28,20,16,0.04),0_1px_1px_rgba(28,20,16,0.03)]">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          {/* Search */}
          <div className="flex flex-1 flex-col gap-1.5">
            <label htmlFor="user-search" className="text-[13px] font-medium text-text-secondary">Search</label>
            <div className="relative">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-secondary" />
              <input
                id="user-search"
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search by email, phone, or name..."
                className="min-h-[44px] w-full rounded-sm border border-border pl-9 pr-3 text-sm text-text-primary placeholder:text-text-secondary/60 focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary"
              />
            </div>
          </div>
          {/* Role filter */}
          <div className="sm:w-40">
            <Select
              label="Role"
              options={ROLE_OPTIONS}
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
            />
          </div>
          {/* Status filter */}
          <div className="sm:w-40">
            <Select
              label="Status"
              options={STATUS_OPTIONS}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            />
          </div>
          {/* Clear filters */}
          {hasActiveFilters && (
            <button
              onClick={clearFilters}
              className="inline-flex items-center gap-1 self-end rounded-sm px-3 py-2 text-sm text-text-secondary hover:text-text-primary hover:bg-bg-subtle transition-colors min-h-[44px]"
              aria-label="Clear all filters"
            >
              <X size={14} />
              Clear
            </button>
          )}
        </div>
      </Card>

      {/* Content area */}
      {loading && <LoadingState label="Loading users..." />}

      {!loading && error && (
        <StateMessage
          title="Failed to load users"
          description={error}
          tone="error"
          action={
            <button
              onClick={fetchUsers}
              className="text-sm font-semibold text-primary hover:text-primary-dark transition-colors"
            >
              Try again
            </button>
          }
        />
      )}

      {!loading && !error && users.length === 0 && !hasActiveFilters && (
        <StateMessage title="No users found" description="There are no user accounts in the system yet." />
      )}

      {!loading && !error && users.length === 0 && hasActiveFilters && (
        <StateMessage
          title="No matching users"
          description="No users match the current search or filters."
          action={
            <button
              onClick={clearFilters}
              className="text-sm font-semibold text-primary hover:text-primary-dark transition-colors"
            >
              Clear filters
            </button>
          }
        />
      )}

      {!loading && !error && users.length > 0 && (
        <>
          {/* Result count */}
          <p className="mb-3 text-sm text-text-secondary">
            {users.length} {users.length === 1 ? 'user' : 'users'}
          </p>

          {/* User table */}
          <Card className="!rounded-[14px] !border-[#EBE7E4] !p-0 overflow-hidden !shadow-[0_1px_2px_rgba(28,20,16,0.04),0_1px_1px_rgba(28,20,16,0.03)]">
            <div className="overflow-x-auto">
              <table className="w-full text-sm" role="table">
                <thead>
                  <tr className="border-b border-border bg-bg-subtle text-left">
                    <th scope="col" className="px-4 py-3 font-semibold text-text-secondary">User</th>
                    <th scope="col" className="hidden px-4 py-3 font-semibold text-text-secondary sm:table-cell">Role</th>
                    <th scope="col" className="hidden px-4 py-3 font-semibold text-text-secondary md:table-cell">Assignment</th>
                    <th scope="col" className="hidden px-4 py-3 font-semibold text-text-secondary sm:table-cell">Status</th>
                    <th scope="col" className="hidden px-4 py-3 font-semibold text-text-secondary lg:table-cell">Created</th>
                    <th scope="col" className="px-4 py-3 text-right font-semibold text-text-secondary">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((user) => {
                    const name = displayName(user);
                    const assignment = orgAssignment(user);
                    return (
                      <tr key={user.id} className="border-b border-border last:border-b-0 hover:bg-bg-subtle/50 transition-colors">
                        {/* User identity — always visible */}
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-3">
                            <Avatar name={name} size={36} />
                            <div className="min-w-0">
                              <p className="truncate font-medium text-text-primary">{user.email ?? '—'}</p>
                              <p className="truncate text-xs text-text-secondary">{user.phone ?? '—'}</p>
                              {/* Show role & status inline on mobile */}
                              <div className="mt-1 flex flex-wrap gap-1 sm:hidden">
                                <Badge variant="neutral">{ROLE_DISPLAY[user.role.name] ?? user.role.name}</Badge>
                                <Badge variant={user.isActive ? 'success' : 'danger'}>{user.isActive ? 'Active' : 'Inactive'}</Badge>
                              </div>
                            </div>
                          </div>
                        </td>
                        {/* Role — hidden on mobile */}
                        <td className="hidden px-4 py-3 sm:table-cell">
                          <Badge variant="neutral">{ROLE_DISPLAY[user.role.name] ?? user.role.name}</Badge>
                        </td>
                        {/* Assignment — hidden on mobile and small tablet */}
                        <td className="hidden px-4 py-3 text-text-secondary md:table-cell">
                          {assignment ?? <span className="text-text-secondary/50">—</span>}
                        </td>
                        {/* Status — hidden on mobile */}
                        <td className="hidden px-4 py-3 sm:table-cell">
                          <Badge variant={user.isActive ? 'success' : 'danger'}>{user.isActive ? 'Active' : 'Inactive'}</Badge>
                        </td>
                        {/* Created date — hidden until lg */}
                        <td className="hidden px-4 py-3 text-text-secondary lg:table-cell">
                          {formatDate(user.createdAt)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button type="button" onClick={() => beginEdit(user)} className="mr-2 inline-flex h-9 items-center gap-1 rounded-md border border-border px-2 text-xs font-semibold text-text-primary"><Pencil size={14} /> Edit</button>
                          {user.isActive ? (
                            deactivateId === user.id ? (
                              <div className="flex justify-end gap-2">
                                <button type="button" onClick={() => setDeactivateId(null)} className="h-9 rounded-md border border-border px-2 text-xs">Cancel</button>
                                <button type="button" onClick={() => void deactivateUser(user.id)} disabled={deactivating} className="h-9 rounded-md bg-danger px-2 text-xs font-semibold text-white disabled:opacity-50">{deactivating ? 'Deactivating…' : 'Confirm'}</button>
                              </div>
                            ) : (
                              <button type="button" onClick={() => { setDeactivateId(user.id); setCreateError(null); setMessage(null); }} className="inline-flex h-9 items-center gap-1 rounded-md border border-[#F0D8D6] px-2 text-xs font-semibold text-danger"><Ban size={14} /> Deactivate</button>
                            )
                          ) : <span className="text-xs text-text-secondary">Inactive</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>

          {/* 200-result cap notice */}
          {users.length >= API_RESULT_CAP && (
            <p className="mt-3 rounded-sm border border-info/20 bg-info/5 px-4 py-2.5 text-sm text-info" role="status">
              Showing the first {API_RESULT_CAP} results. Use search or filters to narrow down the list.
            </p>
          )}
        </>
      )}
    </div>
  );
}
