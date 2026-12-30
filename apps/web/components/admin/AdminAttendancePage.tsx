'use client';

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { CalendarDays, Check, Clock3, Search, Send, Star, X } from 'lucide-react';
import { AdminAttendanceSessionsTable } from '@/components/admin/AdminAttendanceSessionsTable';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { LoadingState, StateMessage } from '@/components/ui/StateMessage';
import { useAuth } from '@/lib/auth-context';
import {
  AdminAttendanceDirectoryFilters,
  AdminAttendanceSummary,
  ApiError,
  Area,
  AttendanceSession,
  Bacenta,
  ChurchService,
  Governor,
  Person,
  areasApi,
  attendanceApi,
  bacentasApi,
  governorsApi,
  peopleApi,
  servicesApi,
} from '@/lib/api-client';

type MarkState = 'present' | 'absent' | 'unmarked';
interface MemberMark {
  person: Person;
  state: MarkState;
}

const PAGE_SIZE = 10;

function localDate(value: Date) {
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
}

function monthRange() {
  const today = new Date();
  return {
    from: localDate(new Date(today.getFullYear(), today.getMonth(), 1)),
    to: localDate(today),
  };
}

function currentSunday() {
  const today = new Date();
  const daysSinceSunday = today.getDay();
  today.setDate(today.getDate() - daysSinceSunday);
  return localDate(today);
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${value.slice(0, 10)}T00:00:00.000Z`));
}

function sessionDateFilter(date: string) {
  return {
    dateFrom: `${date}T00:00:00.000Z`,
    dateTo: `${date}T23:59:59.999Z`,
  };
}

function sessionStatus(status: AttendanceSession['status']) {
  switch (status) {
    case 'OPEN': return <Badge variant="warning">Open</Badge>;
    case 'SUBMITTED': return <Badge variant="info">Awaiting review</Badge>;
    case 'REVIEWED': return <Badge variant="success">Reviewed</Badge>;
    case 'LOCKED': return <Badge variant="neutral">Locked</Badge>;
    case 'CANCELLED': return <Badge variant="danger">Cancelled</Badge>;
  }
}

function mergeRoster(session: AttendanceSession, roster: Person[]): MemberMark[] {
  const existingMarks = new Map((session.records ?? []).map((record) => [record.personId, record.present]));
  const members = roster.map((person) => {
    const present = existingMarks.get(person.id);
    return { person, state: present === true ? 'present' : present === false ? 'absent' : 'unmarked' } as MemberMark;
  });
  members.sort((left, right) => {
    if (left.state === 'unmarked' && right.state !== 'unmarked') return -1;
    if (left.state !== 'unmarked' && right.state === 'unmarked') return 1;
    return left.person.fullName.localeCompare(right.person.fullName);
  });
  return members;
}

function OrganizationFilters({
  areas,
  services,
  governors,
  bacentas,
  areaId,
  serviceId,
  governorId,
  bacentaId,
  onAreaChange,
  onServiceChange,
  onGovernorChange,
  onBacentaChange,
}: {
  areas: Area[];
  services: ChurchService[];
  governors: Governor[];
  bacentas: Bacenta[];
  areaId: string;
  serviceId: string;
  governorId: string;
  bacentaId: string;
  onAreaChange: (value: string) => void;
  onServiceChange: (value: string) => void;
  onGovernorChange: (value: string) => void;
  onBacentaChange: (value: string) => void;
}) {
  const matchingGovernors = governors.filter((governor) =>
    (!areaId || governor.areaId === areaId) && (!serviceId || governor.serviceId === serviceId));
  const matchingBacentas = bacentas.filter((bacenta) =>
    (!governorId || bacenta.governorId === governorId) &&
    (!areaId || bacenta.governor?.area?.id === areaId) &&
    (!serviceId || bacenta.governor?.service?.id === serviceId));

  return (
    <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
      <select aria-label="Filter by Area" value={areaId} onChange={(event) => onAreaChange(event.target.value)} className="h-10 rounded-[9px] border border-[#E6E0DC] bg-white px-3 text-sm text-text-primary">
        <option value="">All Areas</option>
        {areas.map((area) => <option key={area.id} value={area.id}>{area.name}</option>)}
      </select>
      <select aria-label="Filter by Service" value={serviceId} onChange={(event) => onServiceChange(event.target.value)} className="h-10 rounded-[9px] border border-[#E6E0DC] bg-white px-3 text-sm text-text-primary">
        <option value="">All Services</option>
        {services.map((service) => <option key={service.id} value={service.id}>{service.name}</option>)}
      </select>
      <select aria-label="Filter by Governor" value={governorId} onChange={(event) => onGovernorChange(event.target.value)} className="h-10 rounded-[9px] border border-[#E6E0DC] bg-white px-3 text-sm text-text-primary">
        <option value="">All Governors</option>
        {matchingGovernors.map((governor) => <option key={governor.id} value={governor.id}>{governor.displayName}</option>)}
      </select>
      <select aria-label="Filter by Bacenta" value={bacentaId} onChange={(event) => onBacentaChange(event.target.value)} className="h-10 rounded-[9px] border border-[#E6E0DC] bg-white px-3 text-sm text-text-primary">
        <option value="">All Bacentas</option>
        {matchingBacentas.map((bacenta) => <option key={bacenta.id} value={bacenta.id}>{bacenta.name}</option>)}
      </select>
    </div>
  );
}

export default function AdminAttendancePage() {
  const { accessToken } = useAuth();
  const searchParams = useSearchParams();
  const requestedSessionId = searchParams.get('sessionId');
  const defaultRange = useMemo(monthRange, []);
  const [areas, setAreas] = useState<Area[]>([]);
  const [services, setServices] = useState<ChurchService[]>([]);
  const [governors, setGovernors] = useState<Governor[]>([]);
  const [bacentas, setBacentas] = useState<Bacenta[]>([]);
  const [directoryRows, setDirectoryRows] = useState<AttendanceSession[]>([]);
  const [directoryTotal, setDirectoryTotal] = useState(0);
  const [summary, setSummary] = useState<AdminAttendanceSummary | null>(null);
  const [optionsLoading, setOptionsLoading] = useState(true);
  const [directoryLoading, setDirectoryLoading] = useState(true);
  const [pageError, setPageError] = useState<string | null>(null);
  const [optionsError, setOptionsError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<'' | AttendanceSession['status']>('');
  const [areaId, setAreaId] = useState('');
  const [serviceId, setServiceId] = useState('');
  const [governorId, setGovernorId] = useState('');
  const [bacentaId, setBacentaId] = useState('');
  const [dateFrom, setDateFrom] = useState(defaultRange.from);
  const [dateTo, setDateTo] = useState(defaultRange.to);
  const [page, setPage] = useState(1);

  const [entryBacentaId, setEntryBacentaId] = useState('');
  const [entryDate, setEntryDate] = useState(currentSunday);
  const [session, setSession] = useState<AttendanceSession | null>(null);
  const [members, setMembers] = useState<MemberMark[]>([]);
  const [memberSearch, setMemberSearch] = useState('');
  const [entryLoading, setEntryLoading] = useState(false);
  const [entryError, setEntryError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error'; message: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const operationInProgress = useRef(false);
  const autoLoadedSessionId = useRef<string | null>(null);

  useEffect(() => {
    if (!accessToken) return;
    let active = true;
    setOptionsLoading(true);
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
        if (firstActive) setEntryBacentaId(firstActive.id);
      })
      .catch((error) => {
        if (active) setOptionsError(error instanceof ApiError ? error.message : 'Could not load organization options.');
      })
      .finally(() => { if (active) setOptionsLoading(false); });
    return () => { active = false; };
  }, [accessToken]);

  useEffect(() => {
    if (!accessToken || optionsLoading || !requestedSessionId || autoLoadedSessionId.current === requestedSessionId) return;
    autoLoadedSessionId.current = requestedSessionId;
    let active = true;
    setEntryLoading(true);
    setEntryError(null);
    attendanceApi.get(accessToken, requestedSessionId)
      .then(async (details) => {
        const roster = await peopleApi.list(accessToken, undefined, details.bacentaId);
        if (!active) return;
        setEntryBacentaId(details.bacentaId);
        setEntryDate(details.sundayDate.slice(0, 10));
        setSession(details);
        setMembers(mergeRoster(details, roster));
      })
      .catch((failure) => {
        if (active) setEntryError(failure instanceof ApiError ? failure.message : 'Could not load the requested attendance session.');
      })
      .finally(() => { if (active) setEntryLoading(false); });
    return () => { active = false; };
  }, [accessToken, optionsLoading, requestedSessionId]);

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

  const loadDirectory = useCallback(async () => {
    if (!accessToken) return;
    if ((dateFrom && !dateTo) || (!dateFrom && dateTo)) {
      setPageError('Choose both dates to filter the reporting period.');
      setDirectoryRows([]);
      setSummary(null);
      setDirectoryLoading(false);
      return;
    }
    if (dateFrom && dateTo && dateFrom > dateTo) {
      setPageError('The reporting period start date must be before its end date.');
      setDirectoryRows([]);
      setSummary(null);
      setDirectoryLoading(false);
      return;
    }

    setPageError(null);
    setDirectoryLoading(true);
    const summaryFilters: AdminAttendanceDirectoryFilters = { ...filters };
    delete summaryFilters.page;
    delete summaryFilters.pageSize;
    delete summaryFilters.sort;
    try {
      const [directory, totals] = await Promise.all([
        attendanceApi.adminDirectory(accessToken, filters),
        attendanceApi.adminSummary(accessToken, summaryFilters),
      ]);
      setDirectoryRows(directory.items);
      setDirectoryTotal(directory.total);
      setSummary(totals);
    } catch (error) {
      setPageError(error instanceof ApiError ? error.message : 'Could not load attendance data.');
    } finally {
      setDirectoryLoading(false);
    }
  }, [accessToken, dateFrom, dateTo, filters]);

  useEffect(() => {
    const timer = setTimeout(() => { void loadDirectory(); }, 180);
    return () => clearTimeout(timer);
  }, [loadDirectory]);

  const eligibleBacentas = useMemo(
    () => bacentas.filter((bacenta) =>
      bacenta.isActive !== false &&
      bacenta.governor?.isActive !== false &&
      bacenta.governor?.area?.isActive !== false &&
      bacenta.governor?.service?.isActive !== false),
    [bacentas],
  );
  const selectedBacenta = eligibleBacentas.find((bacenta) => bacenta.id === entryBacentaId);
  const entryBacentaName = session?.bacenta?.name ?? selectedBacenta?.name;
  const entryGovernorName = session?.bacenta?.governor?.displayName ?? selectedBacenta?.governor?.displayName;
  const entryServiceName = session?.bacenta?.governor?.service?.name ?? selectedBacenta?.governor?.service?.name;
  const markedCount = members.filter((member) => member.state !== 'unmarked').length;
  const unmarkedCount = members.length - markedCount;
  const completionPercent = members.length ? Math.round((markedCount / members.length) * 100) : 0;
  const visibleMembers = members.filter(({ person }) => {
    const query = memberSearch.trim().toLocaleLowerCase();
    return !query || [person.fullName, person.stfCode, person.phone ?? ''].some((field) => field.toLocaleLowerCase().includes(query));
  });

  async function loadEntry(event?: FormEvent) {
    event?.preventDefault();
    if (!accessToken || !entryBacentaId || !entryDate || entryLoading) return;
    setEntryLoading(true);
    setEntryError(null);
    setFeedback(null);
    setSession(null);
    setMembers([]);
    try {
      const matches = await attendanceApi.list(accessToken, {
        bacentaId: entryBacentaId,
        ...sessionDateFilter(entryDate),
      });
      const existing = matches.find((item) => item.sundayDate.slice(0, 10) === entryDate);
      const opened = existing ?? await attendanceApi.openSession(accessToken, entryBacentaId, entryDate);
      const details = await attendanceApi.get(accessToken, opened.id);
      const roster = await peopleApi.list(accessToken, undefined, entryBacentaId);
      setSession(details);
      setMembers(mergeRoster(details, roster));
    } catch (error) {
      setEntryError(error instanceof ApiError ? error.message : 'Could not load the Bacenta attendance roster.');
    } finally {
      setEntryLoading(false);
    }
  }

  function setMark(personId: string, state: Exclude<MarkState, 'unmarked'>) {
    setMembers((current) => current.map((member) => member.person.id === personId ? { ...member, state } : member));
    setFeedback(null);
  }

  function attendanceMarks() {
    return members
      .filter((member) => member.state !== 'unmarked')
      .map((member) => ({ personId: member.person.id, present: member.state === 'present' }));
  }

  async function saveMarks() {
    if (!accessToken || !session || session.status !== 'OPEN' || operationInProgress.current) return;
    const marks = attendanceMarks();
    if (!marks.length) {
      setFeedback({ tone: 'error', message: 'Mark at least one member before saving progress.' });
      return;
    }
    operationInProgress.current = true;
    setSaving(true);
    setFeedback(null);
    try {
      await attendanceApi.recordMarks(accessToken, session.id, marks);
      setFeedback({ tone: 'success', message: 'Attendance progress saved.' });
    } catch (error) {
      setFeedback({ tone: 'error', message: error instanceof ApiError ? error.message : 'Could not save attendance progress.' });
    } finally {
      operationInProgress.current = false;
      setSaving(false);
    }
  }

  async function submitAttendance() {
    if (!accessToken || !session || session.status !== 'OPEN' || unmarkedCount > 0 || !members.length || operationInProgress.current) return;
    operationInProgress.current = true;
    setSubmitting(true);
    setFeedback(null);
    try {
      await attendanceApi.recordMarks(accessToken, session.id, attendanceMarks());
      const submitted = await attendanceApi.submit(accessToken, session.id);
      setSession({ ...session, ...submitted });
      setFeedback({ tone: 'success', message: 'Attendance submitted successfully for review.' });
      void loadDirectory();
    } catch (error) {
      setFeedback({ tone: 'error', message: error instanceof ApiError ? error.message : 'Could not submit attendance.' });
    } finally {
      operationInProgress.current = false;
      setSubmitting(false);
    }
  }

  const selectClassName = 'h-10 w-full rounded-[9px] border border-[#E6E0DC] bg-white px-3 text-sm text-text-primary focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15';

  return (
    <div className="space-y-8">
      <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-primary">Gatherings</p>
          <h1 className="mt-1 text-[26px] font-semibold tracking-tight text-text-primary" style={{ fontFamily: 'Georgia, serif' }}>Attendance</h1>
          <p className="mt-1 text-sm text-text-secondary">Church-wide attendance operations and session review.</p>
        </div>
        <Link href="/admin/attendance-sessions" className="inline-flex min-h-10 items-center justify-center rounded-[9px] border border-[#E6E0DC] bg-white px-4 text-sm font-semibold text-text-primary hover:bg-[#F8F6F4]">
          Manage attendance sessions
        </Link>
      </header>

      <section aria-label="Attendance reporting period" className="rounded-[14px] border border-[#EBE7E4] bg-white p-4 shadow-[0_1px_2px_rgba(28,20,16,0.04)] sm:p-5">
        <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-text-primary">
          <CalendarDays size={16} className="text-primary" />
          Reporting period and organization filters
        </div>
        <div className="mb-3 grid gap-2 sm:grid-cols-2">
          <label className="text-xs font-medium text-text-secondary">
            From
            <input aria-label="Reporting period from" type="date" value={dateFrom} onChange={(event) => { setPage(1); setDateFrom(event.target.value); }} className={`${selectClassName} mt-1`} />
          </label>
          <label className="text-xs font-medium text-text-secondary">
            To
            <input aria-label="Reporting period to" type="date" value={dateTo} onChange={(event) => { setPage(1); setDateTo(event.target.value); }} className={`${selectClassName} mt-1`} />
          </label>
        </div>
        <OrganizationFilters
          areas={areas} services={services} governors={governors} bacentas={bacentas}
          areaId={areaId} serviceId={serviceId} governorId={governorId} bacentaId={bacentaId}
          onAreaChange={(value) => { setPage(1); setAreaId(value); setGovernorId(''); setBacentaId(''); }}
          onServiceChange={(value) => { setPage(1); setServiceId(value); setGovernorId(''); setBacentaId(''); }}
          onGovernorChange={(value) => { setPage(1); setGovernorId(value); setBacentaId(''); }}
          onBacentaChange={(value) => { setPage(1); setBacentaId(value); }}
        />
        <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_220px]">
          <label className="relative block">
            <span className="sr-only">Search attendance sessions</span>
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-secondary" />
            <input value={search} onChange={(event) => { setPage(1); setSearch(event.target.value); }} placeholder="Search Bacenta, Governor, Area or Service" className="h-10 w-full rounded-[9px] border border-[#E6E0DC] bg-white pl-9 pr-3 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15" />
          </label>
          <select aria-label="Filter by session status" value={status} onChange={(event) => { setPage(1); setStatus(event.target.value as typeof status); }} className={selectClassName}>
            <option value="">All session statuses</option>
            <option value="OPEN">Open</option>
            <option value="SUBMITTED">Awaiting review</option>
            <option value="REVIEWED">Reviewed</option>
            <option value="LOCKED">Locked (read-only)</option>
              <option value="CANCELLED">Cancelled</option>
          </select>
        </div>
      </section>

      {pageError && <StateMessage tone="error" title="Attendance data unavailable" description={pageError} action={<button type="button" onClick={() => void loadDirectory()} className="text-sm font-semibold text-primary">Try again</button>} />}
      {optionsError && <StateMessage tone="error" title="Organization options unavailable" description={optionsError} />}

      <section aria-label="Attendance overview">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="text-[17px] font-semibold text-text-primary">Attendance overview</h2>
            <p className="text-xs text-text-secondary">
              {dateFrom && dateTo ? `${dateFrom} to ${dateTo}` : 'All dates'} · rate uses marked attendance only (present ÷ present + absent).
            </p>
          </div>
          {directoryLoading && <span className="text-xs text-text-secondary">Refreshing…</span>}
        </div>
        {summary ? (
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-7">
            {[
              ['Total present', summary.presentCount.toLocaleString(), 'text-success'],
              ['Total absent', summary.absentCount.toLocaleString(), 'text-danger'],
              ['Marked attendance rate', `${summary.attendanceRate}%`, 'text-primary'],
              ['Open sessions', summary.openSessions.toLocaleString(), 'text-text-primary'],
              ['Awaiting review', summary.awaitingReview.toLocaleString(), 'text-text-primary'],
              ['Reviewed sessions', summary.reviewedSessions.toLocaleString(), 'text-text-primary'],
              ['Cancelled sessions', summary.cancelledSessions.toLocaleString(), 'text-text-secondary'],
            ].map(([label, value, tone]) => (
              <article key={label} className="min-h-[104px] rounded-[13px] border border-[#EBE7E4] bg-white p-4 shadow-[0_1px_2px_rgba(28,20,16,0.04)]">
                <p className="text-xs font-medium text-text-secondary">{label}</p>
                <p className={`mt-3 text-[24px] font-semibold leading-none ${tone}`}>{value}</p>
              </article>
            ))}
          </div>
        ) : directoryLoading ? <LoadingState label="Loading attendance summary..." /> : null}
      </section>

      <section aria-labelledby="attendance-entry-heading">
        <div className="mb-4 text-center">
          <h2 id="attendance-entry-heading" className="text-[20px] font-semibold text-text-primary" style={{ fontFamily: 'Georgia, serif' }}>Attendance Entry</h2>
          <p className="mt-1 text-sm text-text-secondary">Mark every eligible Bacenta member present or absent before submitting.</p>
        </div>

        <article className="mx-auto max-w-[460px] overflow-hidden rounded-[18px] border border-[#EBE7E4] bg-white shadow-[0_8px_28px_rgba(28,20,16,0.09)]">
          <div className="relative bg-gradient-to-br from-[#C1121F] to-[#8C0D16] px-5 pb-12 pt-5 text-white">
            <h3 className="text-[17px] font-bold">{entryBacentaName ?? 'Select a Bacenta'}</h3>
            <p className="mt-1 text-xs text-white/85">
              {entryBacentaName
                ? [entryGovernorName, entryServiceName].filter(Boolean).join(' · ')
                : 'Choose the Bacenta and attendance date below.'}
            </p>
            <p className="mt-1 text-xs text-white/85">{session ? formatDate(session.sundayDate) : formatDate(`${entryDate}T00:00:00.000Z`)}</p>
            {session && <div className="absolute right-4 top-4">{sessionStatus(session.status)}</div>}
            <div className="absolute bottom-[-20px] left-4 right-4 flex items-center justify-between rounded-[12px] border border-[#EBE7E4] bg-white px-4 py-3 text-text-primary shadow-[0_4px_14px_rgba(28,20,16,0.1)]">
              <div>
                <p className="text-[15px] font-bold">{markedCount} <span className="text-[12px] font-normal text-text-secondary">/ {members.length} marked</span></p>
                <p className="text-[11px] text-text-secondary">Eligible members</p>
              </div>
              <div className="text-right">
                <p className="text-[15px] font-bold text-primary">{completionPercent}%</p>
                <p className="text-[11px] text-text-secondary">Complete</p>
              </div>
            </div>
          </div>

          <div className="px-4 pb-4 pt-9">
            <form onSubmit={loadEntry} className="mb-4 grid gap-2">
              <label className="text-xs font-semibold text-text-secondary">
                Bacenta
                <select aria-label="Attendance entry Bacenta" required value={entryBacentaId} onChange={(event) => { setEntryBacentaId(event.target.value); setSession(null); setMembers([]); }} className={`${selectClassName} mt-1`}>
                  <option value="">Select a Bacenta</option>
                  {session && !eligibleBacentas.some((bacenta) => bacenta.id === session.bacentaId) && <option value={session.bacentaId}>{session.bacenta?.name ?? 'Inactive Bacenta'}</option>}
                  {eligibleBacentas.map((bacenta) => <option key={bacenta.id} value={bacenta.id}>{bacenta.name} · {bacenta.governor?.displayName ?? 'Governor unavailable'}</option>)}
                </select>
              </label>
              <div className="flex items-end gap-2">
                <label className="min-w-0 flex-1 text-xs font-semibold text-text-secondary">
                  Attendance date
                  <input aria-label="Attendance entry date" required type="date" value={entryDate} onChange={(event) => { setEntryDate(event.target.value); setSession(null); setMembers([]); }} className={`${selectClassName} mt-1`} />
                </label>
                <button type="submit" disabled={!entryBacentaId || !entryDate || entryLoading || optionsLoading} className="h-10 shrink-0 rounded-[9px] bg-[#F8EDEE] px-3 text-xs font-bold text-primary-dark hover:bg-[#F3DADB] disabled:cursor-not-allowed disabled:opacity-50">
                  {entryLoading ? 'Loading…' : 'Load roster'}
                </button>
              </div>
            </form>

            {entryError && <p role="alert" className="mb-3 rounded-[9px] bg-[#FFF1F0] px-3 py-2 text-sm text-danger">{entryError}</p>}

            {session && (
              <>
                <label className="relative mb-3 block">
                  <span className="sr-only">Search members in this Bacenta</span>
                  <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-secondary" />
                  <input aria-label="Search members" value={memberSearch} onChange={(event) => setMemberSearch(event.target.value)} placeholder="Search this Bacenta's members" className="h-10 w-full rounded-[9px] border border-[#E6E0DC] bg-white pl-9 pr-3 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15" />
                </label>
                <p className="mb-2 text-[11px] leading-5 text-text-secondary">First Timer badges show the existing Person classification only; this attendance action records Present or Absent and does not change person classification.</p>

                {members.length === 0 ? (
                  <div className="rounded-[10px] border border-dashed border-[#D9D3CE] px-4 py-8 text-center">
                    <p className="text-sm font-semibold text-text-primary">No eligible members</p>
                    <p className="mt-1 text-xs text-text-secondary">This Bacenta currently has no people in its roster.</p>
                  </div>
                ) : visibleMembers.length === 0 ? (
                  <div className="px-3 py-8 text-center text-sm text-text-secondary">No members match this search.</div>
                ) : (
                  <div className="max-h-[52vh] divide-y divide-[#F0ECE9] overflow-y-auto overscroll-contain">
                    {visibleMembers.map(({ person, state }) => (
                      <div key={person.id} className="flex min-h-[64px] items-center gap-2.5 py-2.5">
                        <Avatar name={person.fullName} size={36} />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[13px] font-semibold text-text-primary">{person.fullName}</p>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                            <span className="text-[11px] text-text-secondary">{person.stfCode}</span>
                            {person.isFirstTimer && <span className="inline-flex items-center gap-1 rounded-full bg-[#FFF5DF] px-1.5 py-0.5 text-[10px] font-semibold text-[#9A6500]"><Star size={10} fill="currentColor" /> First Timer</span>}
                          </div>
                        </div>
                        <div className="flex shrink-0 gap-1.5">
                          <button
                            type="button"
                            aria-label={`Mark ${person.fullName} present`}
                            aria-pressed={state === 'present'}
                            disabled={session.status !== 'OPEN' || saving || submitting}
                            onClick={() => setMark(person.id, 'present')}
                            className={`flex h-10 w-10 items-center justify-center rounded-[10px] border transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${state === 'present' ? 'border-[#2D9B58] bg-[#E9F7EE] text-[#158244]' : 'border-[#E6E0DC] bg-white text-text-secondary hover:border-[#2D9B58]'}`}
                          >
                            <Check size={18} />
                          </button>
                          <button
                            type="button"
                            aria-label={`Mark ${person.fullName} absent`}
                            aria-pressed={state === 'absent'}
                            disabled={session.status !== 'OPEN' || saving || submitting}
                            onClick={() => setMark(person.id, 'absent')}
                            className={`flex h-10 w-10 items-center justify-center rounded-[10px] border transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${state === 'absent' ? 'border-[#D84B45] bg-[#FFF0EF] text-[#B42318]' : 'border-[#E6E0DC] bg-white text-text-secondary hover:border-[#D84B45]'}`}
                          >
                            <X size={18} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {feedback && (
                  <p role={feedback.tone === 'error' ? 'alert' : 'status'} className={`mt-3 rounded-[9px] px-3 py-2 text-xs ${feedback.tone === 'success' ? 'bg-[#EAF7EF] text-success' : 'bg-[#FFF1F0] text-danger'}`}>
                    {feedback.message}
                  </p>
                )}

                {session.status === 'OPEN' && members.length > 0 && (
                  <div className="sticky bottom-0 z-10 -mx-4 mt-3 border-t border-[#EBE7E4] bg-white/95 px-4 pb-2 pt-3 backdrop-blur">
                    <button
                      type="button"
                      onClick={() => void saveMarks()}
                      disabled={saving || submitting || markedCount === 0}
                      className="mb-2 w-full rounded-[10px] border border-[#E6E0DC] bg-white px-4 py-2.5 text-sm font-semibold text-text-primary hover:bg-[#F8F6F4] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {saving ? 'Saving attendance…' : 'Save progress'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void submitAttendance()}
                      disabled={saving || submitting || unmarkedCount > 0 || members.length === 0}
                      className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-[10px] bg-gradient-to-r from-[#C1121F] to-[#A10E18] px-4 text-sm font-bold text-white shadow-[0_4px_12px_rgba(193,18,31,0.24)] hover:from-[#A10E18] hover:to-[#850C14] disabled:cursor-not-allowed disabled:bg-[#C8C2BD] disabled:bg-none disabled:shadow-none"
                    >
                      {submitting ? <><Clock3 size={16} /> Submitting…</> : <><Send size={16} /> Submit Attendance · {markedCount}/{members.length}</>}
                    </button>
                    {unmarkedCount > 0 && <p className="mt-2 text-center text-[11px] text-text-secondary">Mark all {unmarkedCount} remaining member{unmarkedCount === 1 ? '' : 's'} to enable submission.</p>}
                  </div>
                )}
              </>
            )}

            {session && session.status !== 'OPEN' && (
              <div className="mt-3 rounded-[10px] bg-[#F8F6F4] px-3 py-3 text-xs text-text-secondary">
                This session is {session.status.toLowerCase()} and is read-only here.
                <Link href={`/admin/attendance-sessions/${session.id}`} className="ml-1 font-semibold text-primary underline">Open session details</Link>
              </div>
            )}
          </div>
        </article>
      </section>

      <section aria-labelledby="attendance-records-heading" className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 id="attendance-records-heading" className="text-[17px] font-semibold text-text-primary">Attendance sessions</h2>
            <p className="text-xs text-text-secondary">{directoryTotal.toLocaleString()} matching session{directoryTotal === 1 ? '' : 's'} · marked counts use recorded Present/Absent records only.</p>
          </div>
          <Link href="/admin/attendance-sessions" className="text-sm font-semibold text-primary hover:text-primary-dark">Open session directory</Link>
        </div>
        {directoryLoading && !directoryRows.length ? <LoadingState label="Loading attendance sessions..." /> : <AdminAttendanceSessionsTable sessions={directoryRows} />}
        {directoryTotal > PAGE_SIZE && (
          <div className="flex items-center justify-between">
            <p className="text-xs text-text-secondary">Page {page} of {Math.ceil(directoryTotal / PAGE_SIZE)}</p>
            <div className="flex gap-2">
              <button type="button" onClick={() => setPage((current) => Math.max(1, current - 1))} disabled={page <= 1 || directoryLoading} className="h-9 rounded-[9px] border border-[#E6E0DC] bg-white px-3 text-sm disabled:opacity-50">Previous</button>
              <button type="button" onClick={() => setPage((current) => Math.min(Math.ceil(directoryTotal / PAGE_SIZE), current + 1))} disabled={page >= Math.ceil(directoryTotal / PAGE_SIZE) || directoryLoading} className="h-9 rounded-[9px] border border-[#E6E0DC] bg-white px-3 text-sm disabled:opacity-50">Next</button>
            </div>
          </div>
        )}
      </section>

      {optionsLoading && <div className="sr-only"><LoadingState label="Loading organization options..." /></div>}
    </div>
  );
}
