'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { usersApi, UserRecord, ListUsersFilters, ApiError } from '@/lib/api-client';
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

  return (
    <div>
      {/* Page header */}
      <div className="mb-6">
        <h1 className="text-[22px] font-semibold tracking-tight text-text-primary" style={{ fontFamily: 'Georgia, serif' }}>
          User Management
        </h1>
        <p className="mt-1 text-[13px] text-text-secondary">View and search user accounts</p>
      </div>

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
