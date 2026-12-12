'use client';

import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { CalendarDays, Plus, Search } from 'lucide-react';
import { AdminAttendanceSessionsTable } from '@/components/admin/AdminAttendanceSessionsTable';
import { LoadingState, StateMessage } from '@/components/ui/StateMessage';
import { useAuth } from '@/lib/auth-context';
import {
  AdminAttendanceDirectoryFilters,
  ApiError,
  Area,
  AttendanceSession,
  Bacenta,
  ChurchService,
  Governor,
  areasApi,
  attendanceApi,
  bacentasApi,
  governorsApi,
  servicesApi,
} from '@/lib/api-client';

const PAGE_SIZE = 20;

function localDate(value: Date) {
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
}

function currentSunday() {
  const date = new Date();
  date.setDate(date.getDate() - date.getDay());
  return localDate(date);
}

export default function AdminAttendanceSessionsPage() {
  const { accessToken } = useAuth();
  const router = useRouter();
  const [areas, setAreas] = useState<Area[]>([]);
  const [services, setServices] = useState<ChurchService[]>([]);
  const [governors, setGovernors] = useState<Governor[]>([]);
  const [bacentas, setBacentas] = useState<Bacenta[]>([]);
  const [sessions, setSessions] = useState<AttendanceSession[]>([]);
  const [total, setTotal] = useState(0);
  const [loadingOptions, setLoadingOptions] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<'' | AttendanceSession['status']>('');
  const [areaId, setAreaId] = useState('');
  const [serviceId, setServiceId] = useState('');
  const [governorId, setGovernorId] = useState('');
  const [bacentaId, setBacentaId] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [createBacentaId, setCreateBacentaId] = useState('');
  const [createDate, setCreateDate] = useState(currentSunday);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createMessage, setCreateMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!accessToken) return;
    let active = true;
    setLoadingOptions(true);
    Promise.all([
      areasApi.adminDirectory(accessToken),
      servicesApi.adminDirectory(accessToken),
      governorsApi.list(accessToken),
      bacentasApi.adminDirectory(accessToken),
    ])
      .then(([areaRows, serviceRows, governorRows, bacentaRows]) => {
        if (!active) return;
        setAreas(areaRows);
        setServices(serviceRows);
        setGovernors(governorRows);
        setBacentas(bacentaRows);
        const firstActive = bacentaRows.find((bacenta) => bacenta.isActive && bacenta.governor?.isActive !== false);
        if (firstActive) setCreateBacentaId(firstActive.id);
      })
      .catch((failure) => {
        if (active) setError(failure instanceof ApiError ? failure.message : 'Could not load organization options.');
      })
      .finally(() => { if (active) setLoadingOptions(false); });
    return () => { active = false; };
  }, [accessToken]);

  const filters = useMemo<AdminAttendanceDirectoryFilters>(() => ({
    search: search.trim() || undefined,
    status: status || undefined,
    areaId: areaId || undefined,
    serviceId: serviceId || undefined,
    governorId: governorId || undefined,
    bacentaId: bacentaId || undefined,
    dateFrom: dateFrom && dateTo ? dateFrom : undefined,
    dateTo: dateFrom && dateTo ? dateTo : undefined,
    page,
    pageSize: PAGE_SIZE,
    sort: 'NEWEST',
  }), [search, status, areaId, serviceId, governorId, bacentaId, dateFrom, dateTo, page]);

  const loadSessions = useCallback(async () => {
    if (!accessToken) return;
    if ((dateFrom && !dateTo) || (!dateFrom && dateTo)) {
      setError('Choose both start and end dates to filter sessions.');
      setSessions([]);
      setTotal(0);
      setLoading(false);
      return;
    }
    if (dateFrom && dateTo && dateFrom > dateTo) {
      setError('The start date must be before the end date.');
      setSessions([]);
      setTotal(0);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const result = await attendanceApi.adminDirectory(accessToken, filters);
      setSessions(result.items);
      setTotal(result.total);
    } catch (failure) {
      setError(failure instanceof ApiError ? failure.message : 'Could not load attendance sessions.');
    } finally {
      setLoading(false);
    }
  }, [accessToken, dateFrom, dateTo, filters]);

  useEffect(() => {
    const timer = setTimeout(() => { void loadSessions(); }, 180);
    return () => clearTimeout(timer);
  }, [loadSessions]);

  const activeBacentas = bacentas.filter((bacenta) =>
    bacenta.isActive !== false &&
    bacenta.governor?.isActive !== false &&
    bacenta.governor?.area?.isActive !== false &&
    bacenta.governor?.service?.isActive !== false);
  const chosenBacenta = activeBacentas.find((bacenta) => bacenta.id === createBacentaId);

  async function createSession(event: FormEvent) {
    event.preventDefault();
    if (!accessToken || !createBacentaId || !createDate || creating) return;
    setCreating(true);
    setCreateError(null);
    setCreateMessage(null);
    try {
      const existing = await attendanceApi.list(accessToken, {
        bacentaId: createBacentaId,
        dateFrom: `${createDate}T00:00:00.000Z`,
        dateTo: `${createDate}T23:59:59.999Z`,
      });
      const match = existing.find((session) => session.sundayDate.slice(0, 10) === createDate);
      const session = match ?? await attendanceApi.openSession(accessToken, createBacentaId, createDate);
      setCreateMessage(match ? 'A session already exists for this Bacenta and date. Opening its current state.' : 'Attendance session opened.');
      router.push(`/admin/attendance-sessions/${session.id}`);
    } catch (failure) {
      setCreateError(failure instanceof ApiError ? failure.message : 'Could not open the attendance session.');
    } finally {
      setCreating(false);
    }
  }

  const selectClassName = 'h-10 rounded-[9px] border border-[#E6E0DC] bg-white px-3 text-sm text-text-primary focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15';

  return (
    <div className="space-y-6">
      <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-primary">Gatherings</p>
          <h1 className="mt-1 text-[26px] font-semibold tracking-tight text-text-primary" style={{ fontFamily: 'Georgia, serif' }}>Attendance Sessions</h1>
          <p className="mt-1 text-sm text-text-secondary">Open, monitor and inspect attendance sessions without duplicating Bacenta/date records.</p>
        </div>
        <Link href="/admin/attendance" className="text-sm font-semibold text-primary hover:text-primary-dark">Go to Attendance Entry</Link>
      </header>

      <section className="rounded-[14px] border border-[#EBE7E4] bg-white p-4 shadow-[0_1px_2px_rgba(28,20,16,0.04)] sm:p-5">
        <div className="mb-4 flex items-center gap-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-[#F8EDEE] text-primary"><Plus size={18} /></span>
          <div>
            <h2 className="text-sm font-semibold text-text-primary">Open a session</h2>
            <p className="text-xs text-text-secondary">One session per Bacenta and attendance date.</p>
          </div>
        </div>
        <form onSubmit={createSession} className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_190px_auto] lg:items-end">
          <label className="text-xs font-semibold text-text-secondary">
            Bacenta
            <select required aria-label="New session Bacenta" value={createBacentaId} onChange={(event) => setCreateBacentaId(event.target.value)} className={`${selectClassName} mt-1 w-full`}>
              <option value="">Select a Bacenta</option>
              {activeBacentas.map((bacenta) => <option key={bacenta.id} value={bacenta.id}>{bacenta.name} · {bacenta.governor?.displayName ?? 'Governor unavailable'}</option>)}
            </select>
          </label>
          <label className="text-xs font-semibold text-text-secondary">
            Attendance date
            <input required aria-label="New session date" type="date" value={createDate} onChange={(event) => setCreateDate(event.target.value)} className={`${selectClassName} mt-1 w-full`} />
          </label>
          <button type="submit" disabled={!createBacentaId || !createDate || creating || loadingOptions} className="inline-flex h-10 items-center justify-center gap-2 rounded-[9px] bg-primary px-4 text-sm font-semibold text-white hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-50">
            <CalendarDays size={16} /> {creating ? 'Opening…' : 'Open session'}
          </button>
        </form>
        {chosenBacenta && (
          <p className="mt-3 rounded-[9px] bg-[#F8F6F4] px-3 py-2 text-xs text-text-secondary">
            {chosenBacenta.name} · {chosenBacenta.governor?.displayName ?? 'Governor unavailable'} · {chosenBacenta.governor?.area?.name ?? 'Area unavailable'} · {chosenBacenta.governor?.service?.name ?? 'Service unavailable'}
          </p>
        )}
        {createError && <p role="alert" className="mt-3 text-sm text-danger">{createError}</p>}
        {createMessage && <p role="status" className="mt-3 text-sm text-success">{createMessage}</p>}
      </section>

      <section className="space-y-4">
        <div>
          <h2 className="text-[17px] font-semibold text-text-primary">Session directory</h2>
          <p className="text-xs text-text-secondary">{total.toLocaleString()} matching session{total === 1 ? '' : 's'}.</p>
        </div>

        <div className="rounded-[14px] border border-[#EBE7E4] bg-white p-4 shadow-[0_1px_2px_rgba(28,20,16,0.04)]">
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
            <label className="text-xs font-medium text-text-secondary">From
              <input aria-label="Sessions from date" type="date" value={dateFrom} onChange={(event) => { setPage(1); setDateFrom(event.target.value); }} className={`${selectClassName} mt-1 w-full`} />
            </label>
            <label className="text-xs font-medium text-text-secondary">To
              <input aria-label="Sessions to date" type="date" value={dateTo} onChange={(event) => { setPage(1); setDateTo(event.target.value); }} className={`${selectClassName} mt-1 w-full`} />
            </label>
            <select aria-label="Session Area filter" value={areaId} onChange={(event) => { setPage(1); setAreaId(event.target.value); setGovernorId(''); setBacentaId(''); }} className={selectClassName}>
              <option value="">All Areas</option>{areas.map((area) => <option key={area.id} value={area.id}>{area.name}</option>)}
            </select>
            <select aria-label="Session Service filter" value={serviceId} onChange={(event) => { setPage(1); setServiceId(event.target.value); setGovernorId(''); setBacentaId(''); }} className={selectClassName}>
              <option value="">All Services</option>{services.map((service) => <option key={service.id} value={service.id}>{service.name}</option>)}
            </select>
            <select aria-label="Session Governor filter" value={governorId} onChange={(event) => { setPage(1); setGovernorId(event.target.value); setBacentaId(''); }} className={selectClassName}>
              <option value="">All Governors</option>
              {governors.filter((governor) => (!areaId || governor.areaId === areaId) && (!serviceId || governor.serviceId === serviceId)).map((governor) => <option key={governor.id} value={governor.id}>{governor.displayName}</option>)}
            </select>
            <select aria-label="Session Bacenta filter" value={bacentaId} onChange={(event) => { setPage(1); setBacentaId(event.target.value); }} className={selectClassName}>
              <option value="">All Bacentas</option>
              {bacentas.filter((bacenta) => (!governorId || bacenta.governorId === governorId) && (!areaId || bacenta.governor?.area?.id === areaId) && (!serviceId || bacenta.governor?.service?.id === serviceId)).map((bacenta) => <option key={bacenta.id} value={bacenta.id}>{bacenta.name}</option>)}
            </select>
            <select aria-label="Session status filter" value={status} onChange={(event) => { setPage(1); setStatus(event.target.value as typeof status); }} className={selectClassName}>
              <option value="">All statuses</option>
              <option value="OPEN">Open</option><option value="SUBMITTED">Awaiting review</option><option value="REVIEWED">Reviewed</option><option value="LOCKED">Locked</option>
            </select>
            <label className="relative block sm:col-span-2 xl:col-span-2">
              <span className="sr-only">Search attendance sessions</span>
              <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-secondary" />
              <input value={search} onChange={(event) => { setPage(1); setSearch(event.target.value); }} placeholder="Search Bacenta, Governor, Area or Service" className="h-10 w-full rounded-[9px] border border-[#E6E0DC] bg-white pl-9 pr-3 text-sm" />
            </label>
          </div>
        </div>

        {error && <StateMessage tone="error" title="Could not load sessions" description={error} action={<button type="button" onClick={() => void loadSessions()} className="text-sm font-semibold text-primary">Try again</button>} />}
        {loading && !sessions.length ? <LoadingState label="Loading attendance sessions..." /> : <AdminAttendanceSessionsTable sessions={sessions} />}
        {total > PAGE_SIZE && (
          <div className="flex items-center justify-between">
            <p className="text-xs text-text-secondary">Page {page} of {Math.ceil(total / PAGE_SIZE)}</p>
            <div className="flex gap-2">
              <button type="button" onClick={() => setPage((current) => Math.max(1, current - 1))} disabled={page <= 1 || loading} className="h-9 rounded-[9px] border border-[#E6E0DC] bg-white px-3 text-sm disabled:opacity-50">Previous</button>
              <button type="button" onClick={() => setPage((current) => Math.min(Math.ceil(total / PAGE_SIZE), current + 1))} disabled={page >= Math.ceil(total / PAGE_SIZE) || loading} className="h-9 rounded-[9px] border border-[#E6E0DC] bg-white px-3 text-sm disabled:opacity-50">Next</button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
