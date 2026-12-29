'use client';

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Download, Plus, Search } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { LoadingState, StateMessage } from '@/components/ui/StateMessage';
import { ApiError, AdminPeopleDirectoryFilters, Area, Bacenta, FirstTimerSummary, FollowUp, FollowUpAssignee, Governor, Person, areasApi, bacentasApi, followUpApi, governorsApi, peopleApi } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';

const PAGE_SIZE_OPTIONS = [
  { value: '10', label: '10 per page' },
  { value: '20', label: '20 per page' },
  { value: '50', label: '50 per page' },
];

const FOLLOW_UP_TYPE_OPTIONS = [
  { value: 'PHONE_CALL', label: 'Phone call' },
  { value: 'WHATSAPP', label: 'WhatsApp' },
  { value: 'HOME_VISIT', label: 'Home visit' },
  { value: 'COUNSELING', label: 'Counseling' },
  { value: 'OTHER', label: 'Other' },
];

const FOLLOW_UP_STATUS_VARIANT: Record<FollowUp['status'], 'warning' | 'success' | 'danger'> = {
  OPEN: 'warning',
  OVERDUE: 'danger',
  DONE: 'success',
};

function localDateInput(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function currentMonthRange(): { from: string; to: string } {
  const today = new Date();
  return {
    from: localDateInput(new Date(today.getFullYear(), today.getMonth(), 1)),
    to: localDateInput(today),
  };
}

function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(date);
}

function bacentaLabel(bacenta: Bacenta): string {
  const governor = bacenta.governor;
  const context = [
    governor?.displayName,
    governor?.area?.name,
    governor?.service?.name,
  ].filter(Boolean);
  return `${bacenta.name}${context.length ? ` — ${context.join(' · ')}` : ''}`;
}

type PersonFollowUp = NonNullable<Person['followUps']>[number];

function getFollowUp(person: Person): PersonFollowUp | undefined {
  return person.followUps?.[0];
}

function getFollowUpStatus(followUp: PersonFollowUp): FollowUp['status'] {
  if (followUp.status === 'OPEN' && followUp.dueDate && new Date(followUp.dueDate).getTime() < Date.now()) {
    return 'OVERDUE';
  }
  return followUp.status;
}

function latestAttendance(person: Person): string {
  const attendance = person.attendance?.[0];
  if (!attendance) return 'Not recorded';
  return `${attendance.present ? 'Present' : 'Absent'} · ${formatDate(attendance.session.sundayDate)}`;
}

function displayContact(assignee: FollowUpAssignee): string {
  return assignee.email ?? assignee.phone ?? assignee.role;
}

export function AdminPeopleDirectory({ firstTimersOnly = false }: { firstTimersOnly?: boolean }) {
  const { accessToken, profile } = useAuth();
  const [people, setPeople] = useState<Person[]>([]);
  const [loadedFilterKey, setLoadedFilterKey] = useState<string | null>(null);
  const peopleRequestId = useRef(0);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [areaId, setAreaId] = useState('');
  const [governorId, setGovernorId] = useState('');
  const [bacentaId, setBacentaId] = useState('');
  const [firstTimerFilter, setFirstTimerFilter] = useState('');
  const [sort, setSort] = useState<AdminPeopleDirectoryFilters['sort']>('NEWEST');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [areas, setAreas] = useState<Area[]>([]);
  const [governors, setGovernors] = useState<Governor[]>([]);
  const [bacentas, setBacentas] = useState<Bacenta[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingOptions, setLoadingOptions] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [optionsError, setOptionsError] = useState<string | null>(null);
  const [summary, setSummary] = useState<FirstTimerSummary | null>(null);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [newBacentaId, setNewBacentaId] = useState('');
  const [newIsFirstTimer, setNewIsFirstTimer] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [followUpPerson, setFollowUpPerson] = useState<Person | null>(null);
  const [followUpType, setFollowUpType] = useState<FollowUp['type']>('PHONE_CALL');
  const [followUpNote, setFollowUpNote] = useState('');
  const [followUpDueDate, setFollowUpDueDate] = useState('');
  const [followUpAssigneeId, setFollowUpAssigneeId] = useState('');
  const [assignees, setAssignees] = useState<FollowUpAssignee[]>([]);
  const [assigneeError, setAssigneeError] = useState<string | null>(null);
  const [loadingAssignees, setLoadingAssignees] = useState(false);
  const [creatingFollowUp, setCreatingFollowUp] = useState(false);
  const [followUpError, setFollowUpError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const monthRange = useMemo(currentMonthRange, []);
  const assignableBacentas = useMemo(
    () => bacentas.filter((bacenta) =>
      bacenta.isActive !== false &&
      bacenta.governor?.isActive !== false &&
      bacenta.governor?.area?.isActive !== false &&
      bacenta.governor?.service?.isActive !== false),
    [bacentas],
  );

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
      governorsApi.list(accessToken),
      bacentasApi.list(accessToken),
    ])
      .then(([areaRows, governorRows, bacentaRows]) => {
        if (!active) return;
        setAreas(areaRows);
        setGovernors(governorRows);
        setBacentas(bacentaRows);
      })
      .catch((err) => {
        if (active) setOptionsError(err instanceof ApiError ? err.message : 'Could not load organization options.');
      })
      .finally(() => { if (active) setLoadingOptions(false); });
    return () => { active = false; };
  }, [accessToken]);

  const filters = useMemo<AdminPeopleDirectoryFilters>(() => ({
    search: debouncedSearch || undefined,
    isFirstTimer: firstTimersOnly ? true : firstTimerFilter === '' ? undefined : firstTimerFilter === 'true',
    areaId: areaId || undefined,
    governorId: governorId || undefined,
    bacentaId: bacentaId || undefined,
    dateFrom: firstTimersOnly && dateFrom && dateTo ? dateFrom : undefined,
    dateTo: firstTimersOnly && dateFrom && dateTo ? dateTo : undefined,
    sort,
    page,
    pageSize,
  }), [debouncedSearch, firstTimersOnly, firstTimerFilter, areaId, governorId, bacentaId, dateFrom, dateTo, sort, page, pageSize]);
  const filterKey = JSON.stringify(filters);
  const resultsLoading = loading || loadedFilterKey !== filterKey;
  const governorBacentas = useMemo(
    () => governorId ? bacentas.filter((bacenta) => bacenta.governorId === governorId) : bacentas,
    [bacentas, governorId],
  );

  const loadPeople = useCallback(async () => {
    if (!accessToken) return;
    const requestId = ++peopleRequestId.current;
    const requestedFilterKey = JSON.stringify(filters);
    setLoading(true);
    setError(null);
    try {
      const result = await peopleApi.adminDirectory(accessToken, filters);
      if (requestId !== peopleRequestId.current) return;
      setPeople(result.items);
      setTotal(result.total);
      setPage(result.page);
      setPageSize(result.pageSize);
      setSelectedIds(new Set());
      setLoadedFilterKey(requestedFilterKey);
    } catch (err) {
      if (requestId === peopleRequestId.current) setError(err instanceof ApiError ? err.message : 'Could not load the people directory.');
    } finally {
      if (requestId === peopleRequestId.current) setLoading(false);
    }
  }, [accessToken, filters]);

  useEffect(() => {
    void loadPeople();
    return () => { peopleRequestId.current += 1; };
  }, [loadPeople, refreshKey]);

  useEffect(() => {
    if (!firstTimersOnly || !accessToken) return;
    if ((dateFrom && !dateTo) || (!dateFrom && dateTo)) {
      setSummaryError('Choose both registration dates to calculate the selected period.');
      setSummary(null);
      return;
    }
    let active = true;
    setSummaryLoading(true);
    setSummaryError(null);
    peopleApi.firstTimerSummary(accessToken, {
      dateFrom: dateFrom || monthRange.from,
      dateTo: dateTo || monthRange.to,
      areaId: areaId || undefined,
      governorId: governorId || undefined,
      bacentaId: bacentaId || undefined,
    })
      .then((result) => { if (active) setSummary(result); })
      .catch((err) => {
        if (active) setSummaryError(err instanceof ApiError ? err.message : 'Could not load First Timer overview.');
      })
      .finally(() => { if (active) setSummaryLoading(false); });
    return () => { active = false; };
  }, [accessToken, firstTimersOnly, dateFrom, dateTo, areaId, governorId, bacentaId, monthRange, refreshKey]);

  useEffect(() => {
    if (!followUpPerson || !accessToken) return;
    let active = true;
    setLoadingAssignees(true);
    setAssigneeError(null);
    setAssignees([]);
    followUpApi.listAssignees(accessToken, followUpPerson.id)
      .then((rows) => { if (active) setAssignees(rows); })
      .catch((err) => {
        if (active) setAssigneeError(err instanceof ApiError ? err.message : 'Could not load eligible follow-up assignees.');
      })
      .finally(() => { if (active) setLoadingAssignees(false); });
    return () => { active = false; };
  }, [accessToken, followUpPerson]);

  const totalPages = Math.ceil(total / pageSize);
  const hasPartialDateRange = firstTimersOnly && Boolean(dateFrom) !== Boolean(dateTo);
  const pageStart = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const pageEnd = Math.min(page * pageSize, total);
  const isAllSelected = people.length > 0 && people.every((person) => selectedIds.has(person.id));

  function resetPage() {
    setPage(1);
  }

  function changeGovernor(nextGovernorId: string) {
    setGovernorId(nextGovernorId);
    const selectedBacenta = bacentas.find((bacenta) => bacenta.id === bacentaId);
    if (bacentaId && (!selectedBacenta || (nextGovernorId && selectedBacenta.governorId !== nextGovernorId))) {
      setBacentaId('');
    }
    resetPage();
  }

  function resetFilters() {
    setSearch('');
    setDebouncedSearch('');
    setAreaId('');
    setGovernorId('');
    setBacentaId('');
    setFirstTimerFilter('');
    setDateFrom('');
    setDateTo('');
    setSort('NEWEST');
    setPage(1);
  }

  async function exportCsv() {
    if (!accessToken) return;
    setExporting(true);
    setExportError(null);
    try {
      const csv = await peopleApi.exportDirectory(accessToken, {
        ...filters,
        page: undefined,
        pageSize: undefined,
      });
      const objectUrl = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = `${firstTimersOnly ? 'stf-first-timers' : 'stf-members'}-${localDateInput(new Date())}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(objectUrl);
      setSuccess(`CSV export prepared for ${total} ${firstTimersOnly ? 'First Timers' : 'people'}.`);
    } catch (err) {
      setExportError(err instanceof ApiError ? err.message : 'Could not export the current directory.');
    } finally {
      setExporting(false);
    }
  }

  async function addMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!accessToken || adding) return;
    const cleanName = fullName.trim();
    if (!cleanName) {
      setAddError('Full name is required.');
      return;
    }
    if (cleanName.length > 160) {
      setAddError('Full name must be 160 characters or fewer.');
      return;
    }
    if (!newBacentaId) {
      setAddError('Select a Bacenta.');
      return;
    }

    setAdding(true);
    setAddError(null);
    try {
      const created = await peopleApi.create(accessToken, {
        fullName: cleanName,
        phone: phone.trim() || undefined,
        isFirstTimer: newIsFirstTimer,
        bacentaId: newBacentaId,
      });
      setAddOpen(false);
      setFullName('');
      setPhone('');
      setNewBacentaId('');
      setNewIsFirstTimer(false);
      setSearch('');
      setDebouncedSearch('');
      setAreaId('');
      setGovernorId('');
      setBacentaId('');
      setFirstTimerFilter('');
      setPage(1);
      setSuccess(`${created.fullName} was added with STF code ${created.stfCode}.`);
      setRefreshKey((value) => value + 1);
    } catch (err) {
      setAddError(err instanceof ApiError ? err.message : 'Could not add this member.');
    } finally {
      setAdding(false);
    }
  }

  async function createFollowUp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!accessToken || !followUpPerson || creatingFollowUp) return;
    setCreatingFollowUp(true);
    setFollowUpError(null);
    try {
      await followUpApi.create(accessToken, {
        personId: followUpPerson.id,
        type: followUpType,
        note: followUpNote.trim() || undefined,
        dueDate: followUpDueDate ? new Date(followUpDueDate).toISOString() : undefined,
        assignedToId: followUpAssigneeId || undefined,
      });
      setFollowUpPerson(null);
      setFollowUpNote('');
      setFollowUpDueDate('');
      setFollowUpAssigneeId('');
      setSuccess(`Follow-up created for ${followUpPerson.fullName}.`);
      setRefreshKey((value) => value + 1);
    } catch (err) {
      setFollowUpError(err instanceof ApiError ? err.message : 'Could not create the follow-up.');
    } finally {
      setCreatingFollowUp(false);
    }
  }

  function togglePerson(personId: string, checked: boolean) {
    setSelectedIds((previous) => {
      const next = new Set(previous);
      if (checked) next.add(personId);
      else next.delete(personId);
      return next;
    });
  }

  function togglePage(checked: boolean) {
    setSelectedIds((previous) => {
      const next = new Set(previous);
      for (const person of people) {
        if (checked) next.add(person.id);
        else next.delete(person.id);
      }
      return next;
    });
  }

  const title = firstTimersOnly ? 'First Timers' : 'Members';

  return (
    <section className="flex flex-col gap-5">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">People</p>
          <h1 className="mt-1 text-[26px] font-semibold tracking-tight text-text-primary" style={{ fontFamily: 'Georgia, serif' }}>{title}</h1>
          <p className="mt-1 text-sm text-text-secondary">
            {firstTimersOnly ? 'Follow and support people marked as First Timers.' : 'Search and manage people records across the organization.'}
            {!firstTimersOnly && !resultsLoading && <span className="ml-2 font-medium text-text-primary">{total.toLocaleString()} {total === 1 ? 'person' : 'people'}</span>}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={() => void exportCsv()} disabled={exporting || resultsLoading}>
            <Download size={16} className="mr-2" />{exporting ? 'Preparing CSV…' : 'Export CSV'}
          </Button>
          {firstTimersOnly && <Link href="/follow-ups" className="inline-flex min-h-11 items-center justify-center rounded-sm border border-border bg-white px-4 py-2 text-sm font-medium text-text-primary hover:bg-bg-subtle">Manage Follow-Ups</Link>}
          {!firstTimersOnly && <Button type="button" onClick={() => { setAddError(null); setAddOpen(true); }}>
            <Plus size={16} className="mr-2" />Add Member
          </Button>}
        </div>
      </header>

      {success && <div role="status" className="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">{success}<button type="button" className="ml-3 font-semibold underline" onClick={() => setSuccess(null)}>Dismiss</button></div>}
      {exportError && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{exportError}</p>}

      {firstTimersOnly && (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[
            { label: 'Total First Timers', value: summary?.total },
            { label: `Registered ${dateFrom || dateTo ? 'in selected range' : 'this month'}`, value: summary?.registeredInRange },
            { label: 'With outstanding follow-ups', value: summary?.withOutstandingFollowUps },
            { label: 'With completed follow-ups', value: summary?.withCompletedFollowUps },
          ].map((metric) => (
            <Card key={metric.label} className="!rounded-xl !border-[#EBE7E4] !p-4 !shadow-[0_1px_3px_rgba(28,20,16,0.06)]">
              <p className="text-xs font-medium text-text-secondary">{metric.label}</p>
              <p className="mt-2 text-2xl font-semibold text-text-primary">{summaryLoading ? '…' : metric.value?.toLocaleString() ?? '—'}</p>
            </Card>
          ))}
        </div>
      )}

      <Card className="!rounded-xl !border-[#EBE7E4] !p-4 !shadow-[0_1px_3px_rgba(28,20,16,0.06)]">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="flex flex-col gap-1.5 text-[13px] font-medium text-text-secondary">
            Search
            <div className="relative">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-secondary" />
              <input aria-label="Search people" type="search" value={search} onChange={(event) => { setSearch(event.target.value); resetPage(); }} placeholder="Name, STF code or phone" className="min-h-[44px] w-full rounded-sm border border-border bg-white pl-9 pr-3 text-sm text-text-primary focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary" />
            </div>
          </label>
          <Select label="Area" value={areaId} onChange={(event) => { setAreaId(event.target.value); resetPage(); }} placeholder="All areas" options={areas.map((area) => ({ value: area.id, label: area.name }))} />
          <Select label="Governor" value={governorId} onChange={(event) => changeGovernor(event.target.value)} placeholder="All governors" options={governors.map((governor) => ({ value: governor.id, label: governor.displayName }))} />
          <Select label="Bacenta" value={bacentaId} onChange={(event) => { setBacentaId(event.target.value); resetPage(); }} placeholder="All Bacentas" options={governorBacentas.map((bacenta) => ({ value: bacenta.id, label: bacentaLabel(bacenta) }))} />
          {!firstTimersOnly && <Select label="First Timer" value={firstTimerFilter} onChange={(event) => { setFirstTimerFilter(event.target.value); resetPage(); }} options={[
            { value: '', label: 'All people' },
            { value: 'true', label: 'First Timers' },
            { value: 'false', label: 'Not First Timers' },
          ]} />}
          <Select label="Sort" value={sort} onChange={(event) => { setSort(event.target.value as AdminPeopleDirectoryFilters['sort']); resetPage(); }} options={[
            { value: 'NEWEST', label: 'Newest first' },
            { value: 'OLDEST', label: 'Oldest first' },
            { value: 'NAME_ASC', label: 'Name A–Z' },
            { value: 'NAME_DESC', label: 'Name Z–A' },
          ]} />
          {firstTimersOnly && <>
            <Input label="Registered from" type="date" value={dateFrom} onChange={(event) => { setDateFrom(event.target.value); resetPage(); }} />
            <Input label="Registered to" type="date" value={dateTo} onChange={(event) => { setDateTo(event.target.value); resetPage(); }} />
          </>}
        </div>
        {(optionsError || summaryError || hasPartialDateRange) && (
          <div className="mt-3 space-y-2">
            {optionsError && <p role="alert" className="text-sm text-danger">{optionsError}</p>}
            {summaryError && <p role="alert" className="text-sm text-danger">{summaryError}</p>}
            {hasPartialDateRange && <p role="alert" className="text-sm text-danger">Choose both registration dates or clear both dates.</p>}
          </div>
        )}
        {loadingOptions && <p className="mt-3 text-xs text-text-secondary">Loading organization filters…</p>}
        {selectedIds.size > 0 && <p role="status" className="mt-3 text-xs text-text-secondary">{selectedIds.size} people selected on the current result set.</p>}
      </Card>

      {resultsLoading && <LoadingState label={`Loading ${title.toLowerCase()}…`} />}
      {!resultsLoading && error && <StateMessage tone="error" title={`Could not load ${title.toLowerCase()}`} description={error} action={<button type="button" onClick={() => void loadPeople()} className="text-sm font-semibold text-primary">Try again</button>} />}
      {!resultsLoading && !error && people.length === 0 && <StateMessage title={`No ${title.toLowerCase()} found`} description={debouncedSearch || areaId || governorId || bacentaId ? 'Try adjusting the search or filters.' : firstTimersOnly ? 'No people are currently marked as First Timers.' : 'No people records are available.'} />}

      {!resultsLoading && !error && people.length > 0 && (
        <Card className="!overflow-hidden !rounded-xl !border-[#EBE7E4] !p-0 !shadow-[0_1px_3px_rgba(28,20,16,0.06)]">
          <div className="overflow-x-auto">
            <table className="min-w-[1180px] w-full text-left text-sm">
              <thead className="bg-[#F8F6F4] text-xs font-semibold uppercase tracking-wide text-text-secondary">
                <tr>
                  <th scope="col" className="w-10 px-4 py-3"><input type="checkbox" aria-label="Select all people on this page" checked={isAllSelected} onChange={(event) => togglePage(event.target.checked)} /></th>
                  <th scope="col" className="px-4 py-3">Member</th>
                  <th scope="col" className="px-4 py-3">Phone</th>
                  <th scope="col" className="px-4 py-3">Area / Bacenta</th>
                  <th scope="col" className="px-4 py-3">Service</th>
                  <th scope="col" className="px-4 py-3">Governor</th>
                  <th scope="col" className="px-4 py-3">Attendance</th>
                  <th scope="col" className="px-4 py-3">Follow-up</th>
                  <th scope="col" className="px-4 py-3">Classification</th>
                  <th scope="col" className="px-4 py-3">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {people.map((person) => {
                  const latestFollowUp = getFollowUp(person);
                  const areaName = person.bacenta?.governor.area?.name ?? '—';
                  const serviceName = person.bacenta?.governor.service?.name ?? '—';
                  const followUpLabel = latestFollowUp ? getFollowUpStatus(latestFollowUp) : undefined;
                  return (
                    <tr key={person.id} className="align-top hover:bg-[#FBFAF9]">
                      <td className="px-4 py-4"><input type="checkbox" aria-label={`Select ${person.fullName}`} checked={selectedIds.has(person.id)} onChange={(event) => togglePerson(person.id, event.target.checked)} /></td>
                      <td className="px-4 py-4">
                        <Link href={`/admin/people/${person.id}`} className="font-semibold text-text-primary hover:text-primary">{person.fullName}</Link>
                        <p className="mt-1 text-xs text-text-secondary">{person.stfCode}{person.isFirstTimer && <span className="ml-2"><Badge variant="warning">First Timer</Badge></span>}</p>
                        {person.createdAt && <p className="mt-1 text-xs text-text-secondary">Registered {formatDate(person.createdAt)}</p>}
                      </td>
                      <td className="px-4 py-4 text-text-primary">{person.phone ?? '—'}</td>
                      <td className="px-4 py-4">
                        <p className="font-medium text-text-primary">{areaName}</p>
                        <p className="mt-1 text-xs text-text-secondary">{person.bacenta?.name ?? '—'}</p>
                      </td>
                      <td className="px-4 py-4 text-text-primary">{serviceName}</td>
                      <td className="px-4 py-4 text-text-primary">{person.bacenta?.governor.displayName ?? '—'}</td>
                      <td className="px-4 py-4 text-text-secondary">{latestAttendance(person)}</td>
                      <td className="px-4 py-4">{followUpLabel ? <Badge variant={FOLLOW_UP_STATUS_VARIANT[followUpLabel]}>{followUpLabel}</Badge> : <span className="text-text-secondary">None</span>}</td>
                      <td className="px-4 py-4"><span className="text-text-secondary">Not classified</span></td>
                      <td className="px-4 py-4">
                        <div className="flex items-center gap-3 whitespace-nowrap">
                          <Link href={`/admin/people/${person.id}`} className="font-medium text-primary hover:underline">View</Link>
                          {profile?.permissions?.includes('person:manage') && <Link href={`/admin/people/${person.id}/edit`} className="font-medium text-primary hover:underline">Edit</Link>}
                          {firstTimersOnly && <button type="button" onClick={() => {
                            setFollowUpType('PHONE_CALL');
                            setFollowUpNote('');
                            setFollowUpDueDate('');
                            setFollowUpAssigneeId('');
                            setFollowUpError(null);
                            setFollowUpPerson(person);
                          }} className="font-medium text-primary hover:underline">Follow up</button>}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <footer className="flex flex-col gap-3 border-t border-border px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between">
            <p className="text-text-secondary">Showing {pageStart}–{pageEnd} of {total.toLocaleString()} {firstTimersOnly ? 'First Timers' : 'people'}</p>
            <div className="flex flex-wrap items-center gap-2">
              <label className="sr-only" htmlFor="people-page-size">Rows per page</label>
              <select id="people-page-size" value={pageSize} onChange={(event) => { setPageSize(Number(event.target.value)); setPage(1); }} className="min-h-10 rounded-sm border border-border bg-white px-2 text-sm">
                {PAGE_SIZE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
              <Button type="button" variant="outline" className="!min-h-10 !py-2" disabled={page <= 1} onClick={() => setPage((value) => Math.max(1, value - 1))}>Previous</Button>
              <span aria-live="polite" className="px-1 text-xs text-text-secondary">Page {page} of {totalPages}</span>
              <Button type="button" variant="outline" className="!min-h-10 !py-2" disabled={page >= totalPages} onClick={() => setPage((value) => Math.min(totalPages, value + 1))}>Next</Button>
            </div>
          </footer>
        </Card>
      )}

      {addOpen && !firstTimersOnly && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 p-4" role="presentation">
          <section role="dialog" aria-modal="true" aria-labelledby="add-member-title" className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-xl bg-white p-5 shadow-xl sm:p-6">
            <h2 id="add-member-title" className="text-xl font-semibold text-text-primary" style={{ fontFamily: 'Georgia, serif' }}>Add Member</h2>
            <p className="mt-1 text-sm text-text-secondary">A unique STF code will be generated after the record is saved.</p>
            <form onSubmit={addMember} className="mt-5 flex flex-col gap-4">
              <Input label="Full name" value={fullName} onChange={(event) => setFullName(event.target.value)} maxLength={160} required autoComplete="name" />
              <Input label="Phone number (optional)" type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} maxLength={40} autoComplete="tel" />
              <Select id="new-member-bacenta" label="Bacenta" value={newBacentaId} onChange={(event) => setNewBacentaId(event.target.value)} placeholder="Select a Bacenta" options={assignableBacentas.map((bacenta) => ({ value: bacenta.id, label: bacentaLabel(bacenta) }))} required />
              {optionsError && <p role="alert" className="text-sm text-danger">{optionsError}</p>}
              {!loadingOptions && assignableBacentas.length === 0 && <p className="text-sm text-text-secondary">No active Bacentas are available. Create or activate the organization structure first.</p>}
              <label className="flex min-h-11 items-center gap-3 text-sm text-text-primary">
                <input type="checkbox" checked={newIsFirstTimer} onChange={(event) => setNewIsFirstTimer(event.target.checked)} className="h-4 w-4 accent-primary" />
                This person is a First Timer
              </label>
              {addError && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{addError}</p>}
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button type="button" variant="outline" onClick={() => setAddOpen(false)}>Cancel</Button>
                <Button type="submit" disabled={adding || loadingOptions || bacentas.length === 0}>{adding ? 'Saving…' : 'Save Member'}</Button>
              </div>
            </form>
          </section>
        </div>
      )}

      {followUpPerson && firstTimersOnly && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 p-4" role="presentation">
          <section role="dialog" aria-modal="true" aria-labelledby="new-follow-up-title" className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-xl bg-white p-5 shadow-xl sm:p-6">
            <h2 id="new-follow-up-title" className="text-xl font-semibold text-text-primary" style={{ fontFamily: 'Georgia, serif' }}>New follow-up</h2>
            <p className="mt-1 text-sm text-text-secondary">For {followUpPerson.fullName} · {followUpPerson.stfCode}</p>
            <form onSubmit={createFollowUp} className="mt-5 flex flex-col gap-4">
              <Select label="Follow-up type" value={followUpType} onChange={(event) => setFollowUpType(event.target.value as FollowUp['type'])} options={FOLLOW_UP_TYPE_OPTIONS} />
              <Input label="Due date (optional)" type="datetime-local" value={followUpDueDate} onChange={(event) => setFollowUpDueDate(event.target.value)} />
              <Select label="Assign to" value={followUpAssigneeId} onChange={(event) => setFollowUpAssigneeId(event.target.value)} placeholder="Assign to me" options={assignees.map((assignee) => ({ value: assignee.id, label: `${displayContact(assignee)} · ${assignee.role}` }))} />
              {loadingAssignees && <p className="text-xs text-text-secondary">Loading eligible assignees…</p>}
              {assigneeError && <p role="alert" className="text-sm text-danger">{assigneeError}</p>}
              <label className="flex flex-col gap-1.5 text-[13px] font-medium text-text-secondary">
                Note (optional)
                <textarea value={followUpNote} onChange={(event) => setFollowUpNote(event.target.value)} maxLength={2000} rows={3} className="rounded-sm border border-border px-3 py-2 text-sm text-text-primary focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary" />
              </label>
              <p className="text-xs text-text-secondary">New follow-ups are managed in the existing Follow-Ups workflow; status is supplied by the API.</p>
              {followUpError && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{followUpError}</p>}
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button type="button" variant="outline" onClick={() => setFollowUpPerson(null)}>Cancel</Button>
                <Button type="submit" disabled={creatingFollowUp || loadingAssignees || Boolean(assigneeError)}>{creatingFollowUp ? 'Creating…' : 'Create Follow-up'}</Button>
              </div>
            </form>
          </section>
        </div>
      )}
    </section>
  );
}
