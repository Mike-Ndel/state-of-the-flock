'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  ScrollText,
  Search,
  X,
  AlertCircle,
  RefreshCw,
  User,
  Activity,
  Database,
  Info,
} from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { auditApi, AuditLogEntry, ApiError } from '@/lib/api-client';

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

/** Human-readable action labels */
function formatAction(action: string): string {
  return action
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Relative-ish timestamp */
function formatTimestamp(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const diffMs = now.getTime() - d.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  const diffHr = Math.floor(diffMin / 60);
  const diffDay = Math.floor(diffHr / 24);

  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  if (diffHr < 24) return `${diffHr}h ago`;
  if (diffDay < 7) return `${diffDay}d ago`;

  return d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function fullTimestamp(iso: string): string {
  return new Date(iso).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

/** Display name for an audit log actor */
function actorName(log: AuditLogEntry): string {
  if (log.user?.email) return log.user.email;
  if (log.user?.phone) return log.user.phone;
  if (log.userId) return log.userId.slice(0, 8) + '…';
  return 'System';
}

/* ------------------------------------------------------------------ */
/*  Filter state                                                       */
/* ------------------------------------------------------------------ */

interface FilterState {
  action: string;
  entityType: string;
  dateFrom: string;
  dateTo: string;
}

const EMPTY_FILTERS: FilterState = {
  action: '',
  entityType: '',
  dateFrom: '',
  dateTo: '',
};

/* ------------------------------------------------------------------ */
/*  Sub-components                                                     */
/* ------------------------------------------------------------------ */

function LoadingState() {
  return (
    <div className="flex flex-col items-center justify-center py-20 text-text-secondary">
      <RefreshCw size={28} className="mb-3 animate-spin text-text-secondary/50" />
      <p className="text-[14px] font-medium">Loading audit logs…</p>
    </div>
  );
}

function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center py-20 text-center">
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-red-50 text-danger">
        <AlertCircle size={24} />
      </div>
      <p className="text-[14px] font-semibold text-text-primary">{message}</p>
      <button
        onClick={onRetry}
        className="mt-3 rounded-[10px] bg-primary px-4 py-2 text-[13px] font-semibold text-white transition-colors hover:bg-primary-dark"
      >
        Try again
      </button>
    </div>
  );
}

function EmptyState({ hasFilters }: { hasFilters: boolean }) {
  return (
    <div className="flex flex-col items-center justify-center py-20 text-center">
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-bg-subtle text-text-secondary">
        <ScrollText size={24} />
      </div>
      <p className="text-[14px] font-semibold text-text-primary">
        {hasFilters ? 'No matching logs' : 'No audit logs yet'}
      </p>
      <p className="mt-1 max-w-xs text-[12.5px] text-text-secondary">
        {hasFilters
          ? 'Try adjusting your filters or clearing them to see all activity.'
          : 'System activity and administrative actions will appear here as they occur.'}
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Metadata badge                                                     */
/* ------------------------------------------------------------------ */

function MetadataBadge({ metadata }: { metadata: Record<string, unknown> }) {
  const [expanded, setExpanded] = useState(false);

  const entries = Object.entries(metadata).filter(
    ([, v]) => v !== null && v !== undefined && v !== '',
  );
  if (entries.length === 0) return null;

  return (
    <div className="mt-1.5">
      <button
        onClick={() => setExpanded(!expanded)}
        className="inline-flex items-center gap-1 rounded-md bg-bg-subtle px-2 py-0.5 text-[11px] font-medium text-text-secondary transition-colors hover:bg-[#EBE7E4]"
      >
        <Info size={11} />
        {entries.length} detail{entries.length !== 1 ? 's' : ''}
      </button>
      {expanded && (
        <div className="mt-1.5 rounded-[8px] border border-[#EBE7E4] bg-[#FAFAF8] p-2.5 text-[11.5px]">
          {entries.map(([key, val]) => (
            <div key={key} className="flex gap-2 py-0.5">
              <span className="shrink-0 font-medium text-text-secondary">{key}:</span>
              <span className="break-all text-text-primary">
                {typeof val === 'object' ? JSON.stringify(val) : String(val)}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Main page                                                          */
/* ------------------------------------------------------------------ */

export default function AuditLogsPage() {
  const { accessToken } = useAuth();

  /* Data state */
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(100);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [filterOptions, setFilterOptions] = useState<{ actions: string[]; entityTypes: string[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  /* Filter state */
  const [filters, setFilters] = useState<FilterState>(EMPTY_FILTERS);

  /* ---------------------------------------------------------------- */
  /*  Data fetching                                                    */
  /* ---------------------------------------------------------------- */

  const fetchLogs = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    setError(null);
    try {
      const apiFilters: Record<string, string | number> = { page, pageSize };
      if (filters.action) apiFilters.action = filters.action;
      if (filters.entityType) apiFilters.entityType = filters.entityType;
      if (filters.dateFrom) apiFilters.dateFrom = filters.dateFrom;
      if (filters.dateTo) apiFilters.dateTo = filters.dateTo;

      const data = await auditApi.list(accessToken, apiFilters);
      setLogs(data.items);
      setTotal(data.total);
      setTotalPages(data.totalPages);
      if (data.page !== page) setPage(data.page);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load audit logs');
    } finally {
      setLoading(false);
    }
  }, [accessToken, filters, page, pageSize]);

  const fetchFilterOptions = useCallback(async () => {
    if (!accessToken) return;
    try {
      const opts = await auditApi.filterOptions(accessToken);
      setFilterOptions(opts);
    } catch {
      // non-critical — filters just won't show dynamic options
    }
  }, [accessToken]);

  useEffect(() => {
    fetchLogs();
  }, [fetchLogs]);

  useEffect(() => {
    fetchFilterOptions();
  }, [fetchFilterOptions]);

  /* ---------------------------------------------------------------- */
  /*  Filter handlers                                                  */
  /* ---------------------------------------------------------------- */

  function updateFilter(key: keyof FilterState, value: string) {
    setPage(1);
    setFilters((prev) => ({ ...prev, [key]: value }));
  }

  function clearFilters() {
    setPage(1);
    setFilters(EMPTY_FILTERS);
  }

  const hasActiveFilters = Object.values(filters).some((v) => v !== '');

  /* ---------------------------------------------------------------- */
  /*  Render                                                           */
  /* ---------------------------------------------------------------- */

  return (
    <div>
      {/* Page header */}
      <div className="mb-6">
        <h1
          className="text-[26px] font-semibold tracking-tight text-text-primary"
          style={{ fontFamily: 'Georgia, serif' }}
        >
          Audit Logs
        </h1>
        <p className="mt-1 text-[13.5px] text-text-secondary">
          Review system activity and administrative actions across the platform.
        </p>
      </div>

      {/* ------------------------------------------------------------ */}
      {/*  Filters                                                      */}
      {/* ------------------------------------------------------------ */}
      <div className="mb-4 rounded-[14px] border border-[#EBE7E4] bg-white p-4 shadow-[0_1px_2px_rgba(28,20,16,0.04),0_1px_1px_rgba(28,20,16,0.03)]">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2 text-[13px] font-semibold text-text-primary">
            <Search size={14} />
            Filters
          </div>
          {hasActiveFilters && (
            <button
              onClick={clearFilters}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[12px] font-medium text-primary transition-colors hover:bg-primary-soft"
            >
              <X size={12} />
              Clear filters
            </button>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {/* Action filter */}
          <div>
            <label htmlFor="filter-action" className="mb-1 block text-[11.5px] font-medium text-text-secondary">
              Action
            </label>
            <select
              id="filter-action"
              value={filters.action}
              onChange={(e) => updateFilter('action', e.target.value)}
              className="w-full rounded-[8px] border border-[#EBE7E4] bg-white px-3 py-2 text-[13px] text-text-primary transition-colors focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary/20"
            >
              <option value="">All actions</option>
              {filterOptions?.actions.map((a) => (
                <option key={a} value={a}>
                  {formatAction(a)}
                </option>
              ))}
            </select>
          </div>

          {/* Entity type filter */}
          <div>
            <label htmlFor="filter-entity" className="mb-1 block text-[11.5px] font-medium text-text-secondary">
              Entity type
            </label>
            <select
              id="filter-entity"
              value={filters.entityType}
              onChange={(e) => updateFilter('entityType', e.target.value)}
              className="w-full rounded-[8px] border border-[#EBE7E4] bg-white px-3 py-2 text-[13px] text-text-primary transition-colors focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary/20"
            >
              <option value="">All entities</option>
              {filterOptions?.entityTypes.map((et) => (
                <option key={et} value={et}>
                  {et}
                </option>
              ))}
            </select>
          </div>

          {/* Start date */}
          <div>
            <label htmlFor="filter-start" className="mb-1 block text-[11.5px] font-medium text-text-secondary">
              From date
            </label>
            <input
              id="filter-start"
              type="date"
              value={filters.dateFrom}
              onChange={(e) => updateFilter('dateFrom', e.target.value)}
              className="w-full rounded-[8px] border border-[#EBE7E4] bg-white px-3 py-2 text-[13px] text-text-primary transition-colors focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary/20"
            />
          </div>

          {/* End date */}
          <div>
            <label htmlFor="filter-end" className="mb-1 block text-[11.5px] font-medium text-text-secondary">
              To date
            </label>
            <input
              id="filter-end"
              type="date"
              value={filters.dateTo}
              onChange={(e) => updateFilter('dateTo', e.target.value)}
              className="w-full rounded-[8px] border border-[#EBE7E4] bg-white px-3 py-2 text-[13px] text-text-primary transition-colors focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary/20"
            />
          </div>
        </div>
      </div>

      {/* ------------------------------------------------------------ */}
      {/*  Content area                                                 */}
      {/* ------------------------------------------------------------ */}
      <div className="rounded-[14px] border border-[#EBE7E4] bg-white shadow-[0_1px_2px_rgba(28,20,16,0.04),0_1px_1px_rgba(28,20,16,0.03)]">
        {loading ? (
          <LoadingState />
        ) : error ? (
          <ErrorState message={error} onRetry={fetchLogs} />
        ) : logs.length === 0 ? (
          <EmptyState hasFilters={hasActiveFilters} />
        ) : (
          <>
            {/* Summary bar */}
            <div className="flex items-center justify-between border-b border-[#EBE7E4] px-5 py-3">
              <p className="text-[12.5px] text-text-secondary">
                Showing <span className="font-semibold text-text-primary">{(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)}</span> of <span className="font-semibold text-text-primary">{total}</span> logs
              </p>
              <button
                onClick={fetchLogs}
                className="flex items-center gap-1.5 rounded-[8px] px-2.5 py-1.5 text-[12px] font-medium text-text-secondary transition-colors hover:bg-bg-subtle hover:text-text-primary"
                title="Refresh"
              >
                <RefreshCw size={13} />
                Refresh
              </button>
            </div>

            <nav aria-label="Audit log pagination" className="flex flex-col gap-3 border-t border-[#EBE7E4] px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-[12px] text-text-secondary">Page {page} of {totalPages}</p>
              <div className="flex items-center justify-end gap-2">
                <select
                  aria-label="Audit logs per page"
                  value={pageSize}
                  onChange={(event) => { setPageSize(Number(event.target.value)); setPage(1); }}
                  className="h-9 rounded-[8px] border border-[#EBE7E4] px-2 text-[12px]"
                >
                  <option value={25}>25 per page</option>
                  <option value={50}>50 per page</option>
                  <option value={100}>100 per page</option>
                  <option value={200}>200 per page</option>
                </select>
                <button type="button" onClick={() => setPage((current) => Math.max(1, current - 1))} disabled={page <= 1 || loading} className="h-9 rounded-[8px] border border-[#EBE7E4] px-3 text-[12px] font-medium disabled:opacity-50">Previous</button>
                <button type="button" onClick={() => setPage((current) => Math.min(totalPages, current + 1))} disabled={page >= totalPages || loading} className="h-9 rounded-[8px] border border-[#EBE7E4] px-3 text-[12px] font-medium disabled:opacity-50">Next</button>
              </div>
            </nav>

            {/* Desktop table */}
            <div className="hidden lg:block">
              <table className="w-full text-left text-[13px]">
                <thead>
                  <tr className="border-b border-[#EBE7E4] text-[11.5px] font-semibold uppercase tracking-wider text-text-secondary">
                    <th className="px-5 py-3">Timestamp</th>
                    <th className="px-5 py-3">Actor</th>
                    <th className="px-5 py-3">Action</th>
                    <th className="px-5 py-3">Entity</th>
                    <th className="px-5 py-3">Entity ID</th>
                    <th className="px-5 py-3">Details</th>
                  </tr>
                </thead>
                <tbody>
                  {logs.map((log) => (
                    <tr
                      key={log.id}
                      className="border-b border-[#EBE7E4] last:border-b-0 transition-colors hover:bg-[#FDFCFB]"
                    >
                      <td className="px-5 py-3 whitespace-nowrap">
                        <span title={fullTimestamp(log.createdAt)} className="text-text-primary">
                          {formatTimestamp(log.createdAt)}
                        </span>
                      </td>
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-2">
                          <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-bg-subtle text-text-secondary">
                            <User size={12} />
                          </div>
                          <span className="truncate text-text-primary">{actorName(log)}</span>
                        </div>
                      </td>
                      <td className="px-5 py-3">
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-primary-soft px-2.5 py-0.5 text-[11.5px] font-semibold text-primary-dark">
                          <Activity size={11} />
                          {formatAction(log.action)}
                        </span>
                      </td>
                      <td className="px-5 py-3">
                        <span className="inline-flex items-center gap-1.5 text-text-secondary">
                          <Database size={12} />
                          {log.entityType}
                        </span>
                      </td>
                      <td className="px-5 py-3">
                        <span className="font-mono text-[12px] text-text-secondary">
                          {log.entityId ? log.entityId.slice(0, 8) + '…' : '—'}
                        </span>
                      </td>
                      <td className="px-5 py-3">
                        <MetadataBadge metadata={log.metadata} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile card list */}
            <div className="divide-y divide-[#EBE7E4] lg:hidden">
              {logs.map((log) => (
                <div key={log.id} className="px-4 py-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-primary-soft px-2.5 py-0.5 text-[11.5px] font-semibold text-primary-dark">
                        <Activity size={11} />
                        {formatAction(log.action)}
                      </span>
                      <p className="mt-1.5 text-[13px] text-text-primary">
                        <span className="font-medium">{actorName(log)}</span>
                        <span className="mx-1.5 text-text-secondary">·</span>
                        <span className="text-text-secondary">{log.entityType}</span>
                      </p>
                      {log.entityId && (
                        <p className="mt-0.5 font-mono text-[11.5px] text-text-secondary">
                          {log.entityId.slice(0, 12)}…
                        </p>
                      )}
                      <MetadataBadge metadata={log.metadata} />
                    </div>
                    <span
                      className="shrink-0 text-[11.5px] text-text-secondary"
                      title={fullTimestamp(log.createdAt)}
                    >
                      {formatTimestamp(log.createdAt)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
