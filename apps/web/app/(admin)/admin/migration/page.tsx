'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Database, FileSearch, RefreshCw, ShieldAlert, X } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { ApiError, MigrationBatchSummary, MigrationImportResult, MigrationReviewItem, migrationApi } from '@/lib/api-client';

type Report = Record<string, any>;
const STATUS_LABELS: Record<string, string> = {
  MIGRATION_READY: 'Ready', CONFIRMED: 'Confirmed', NEEDS_REVIEW: 'Needs review',
  DUPLICATE_CANDIDATE: 'Duplicate candidate', DATA_CONFLICT: 'Data conflict', UNRESOLVED: 'Unresolved',
  AWAITING_REVIEW: 'Awaiting review', IMPORTED: 'Imported',
};
const statusLabel = (value?: string | null) => value ? (STATUS_LABELS[value] ?? value.replace(/_/g, ' ')) : 'Not reviewed';
const dateLabel = (value?: string | null) => value ? new Date(value).toLocaleString() : '—';
const field = (value: unknown) => value === null || value === undefined || value === '' ? '—' : typeof value === 'object' ? JSON.stringify(value, null, 2) : String(value);

function Badge({ value }: { value?: string | null }) {
  const positive = value === 'MIGRATION_READY' || value === 'CONFIRMED' || value === 'IMPORTED' || value === 'APPROVE' || value === 'KEEP_SEPARATE';
  const danger = value === 'UNRESOLVED' || value === 'DATA_CONFLICT' || value === 'REJECT';
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${positive ? 'bg-green-50 text-green-700' : danger ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-800'}`}>{statusLabel(value)}</span>;
}

function ErrorBox({ message }: { message: string }) {
  return <div role="alert" className="flex gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800"><AlertCircle size={18} className="shrink-0" />{message}</div>;
}

const MAX_WORKBOOK_BYTES = 10 * 1024 * 1024;

export default function MigrationPage() {
  const { accessToken } = useAuth();
  const [batches, setBatches] = useState<MigrationBatchSummary[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [batch, setBatch] = useState<MigrationBatchSummary | null>(null);
  const [items, setItems] = useState<MigrationReviewItem[]>([]);
  const [itemTotal, setItemTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(100);
  const [report, setReport] = useState<Report | null>(null);
  const [selectedItemId, setSelectedItemId] = useState('');
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [importResult, setImportResult] = useState<MigrationImportResult | null>(null);
  const [notes, setNotes] = useState('');
  const [mergeTargetKey, setMergeTargetKey] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [resolutionFilter, setResolutionFilter] = useState('');
  const selectedIdRef = useRef(selectedId);
  const itemRequestId = useRef(0);
  const uploadController = useRef<AbortController | null>(null);
  const fileInput = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  selectedIdRef.current = selectedId;

  const selectedItem = items.find((item) => item.id === selectedItemId) ?? null;
  const isImported = batch?.status === 'IMPORTED';
  const canFinalize = Boolean(batch && !isImported && ((batch.eligibleForImportCount ?? 0) > 0 || ((batch.personCount ?? 0) > 0 && batch.finalDispositionCount === batch.personCount)));
  const statusCounts = batch?.countsByStatus ?? {};
  const reportStatuses = useMemo(() => report?.countsByStatus ?? {}, [report]);

  const refreshBatches = useCallback(async (preferredId?: string) => {
    if (!accessToken) return;
    setLoading(true); setError('');
    try {
      const result = await migrationApi.listBatches(accessToken);
      setBatches(result);
      const currentId = selectedIdRef.current;
      const nextId = preferredId ?? (result.some((row) => row.id === currentId) ? currentId : result[0]?.id ?? '');
      if (nextId !== currentId) {
        setPage(1);
        setSelectedItemId('');
        setBatch(null);
        setItems([]);
        setSelectedId(nextId);
      }
    } catch (e) {
      setError(e instanceof ApiError && e.status === 403 ? 'Your account does not have permission to manage migrations.' : e instanceof Error ? e.message : 'Could not load migration batches.');
    } finally { setLoading(false); }
  }, [accessToken]);

  useEffect(() => { void refreshBatches(); }, [refreshBatches]);

  const refreshBatch = useCallback(async (id: string) => {
    if (!accessToken || !id) { itemRequestId.current += 1; setBatch(null); setItems([]); return; }
    const requestId = ++itemRequestId.current;
    setLoading(true); setError('');
    try {
      const [details, rows] = await Promise.all([
        migrationApi.getBatch(accessToken, id),
        migrationApi.listItems(accessToken, id, {
          ...(statusFilter ? { status: statusFilter } : {}),
          ...(typeFilter ? { recordType: typeFilter } : {}),
          ...(resolutionFilter ? { resolution: resolutionFilter } : {}),
          page,
          pageSize,
        }),
      ]);
      if (requestId !== itemRequestId.current) return;
      const lastPage = Math.max(rows.totalPages, 1);
      const normalizedPage = Math.min(Math.max(rows.page, 1), lastPage);
      if (page > lastPage || normalizedPage !== page) {
        setPage(normalizedPage);
        setItems([]); setSelectedItemId(''); setItemTotal(rows.total); setTotalPages(rows.totalPages);
        return;
      }
      setBatch(details); setItems(rows.items); setItemTotal(rows.total); setTotalPages(rows.totalPages);
      setSelectedItemId((current) => rows.items.some((row) => row.id === current) ? current : rows.items[0]?.id ?? '');
    } catch (e) {
      if (requestId !== itemRequestId.current) return;
      setItems([]); setItemTotal(0); setTotalPages(0); setSelectedItemId('');
      setError(e instanceof ApiError && e.status === 403 ? 'Your account does not have permission to view migration data.' : e instanceof Error ? e.message : 'Could not load batch details.');
    } finally { if (requestId === itemRequestId.current) setLoading(false); }
  }, [accessToken, statusFilter, typeFilter, resolutionFilter, page, pageSize]);

  useEffect(() => { if (selectedId) void refreshBatch(selectedId); else { setBatch(null); setItems([]); } }, [selectedId, refreshBatch]);

  function selectBatch(id: string) {
    if (id === selectedId) return;
    itemRequestId.current += 1;
    setPage(1); setSelectedItemId(''); setBatch(null); setItems([]); setItemTotal(0); setTotalPages(0);
    setSelectedId(id);
  }

  function changeFilter(setter: (value: string) => void, value: string) {
    setPage(1);
    setter(value);
  }

  function changePageSize(value: string) {
    const nextSize = Number(value);
    if (!Number.isInteger(nextSize) || nextSize < 1) return;
    setPageSize(nextSize);
    setPage(1);
  }

  function selectWorkbook(file: File | undefined) {
    setError(''); setNotice(''); setUploadProgress(null);
    if (!file) { setSelectedFile(null); return; }
    if (!file.name.toLowerCase().endsWith('.xlsx')) {
      setSelectedFile(null); setError('Choose an Excel workbook with the .xlsx extension.');
      if (fileInput.current) fileInput.current.value = '';
      return;
    }
    if (file.size === 0) {
      setSelectedFile(null); setError('The selected workbook is empty.');
      if (fileInput.current) fileInput.current.value = '';
      return;
    }
    if (file.size > MAX_WORKBOOK_BYTES) {
      setSelectedFile(null); setError('Workbook exceeds the 10 MiB upload limit.');
      if (fileInput.current) fileInput.current.value = '';
      return;
    }
    setSelectedFile(file);
  }

  async function uploadWorkbook() {
    if (!accessToken || !selectedFile || working) return;
    setWorking(true); setError(''); setNotice(''); setReport(null);
    setUploadProgress(0);
    const controller = new AbortController();
    uploadController.current = controller;
    try {
      const result = await migrationApi.uploadWorkbook(accessToken, selectedFile, controller.signal, setUploadProgress);
      setReport(result.report as Report); setNotice('Dry-run completed. A review batch was created; no records were imported.');
      setSelectedFile(null);
      if (fileInput.current) fileInput.current.value = '';
      await refreshBatches(result.batchId);
    } catch (e) {
      if (e instanceof Error && e.name === 'AbortError') {
        setNotice('Upload request cancelled. Refresh batch history to check whether the server completed the dry-run.');
      } else {
        setError(e instanceof ApiError && e.status === 403 ? 'Your account does not have permission to upload a migration workbook.' : e instanceof Error ? e.message : 'Workbook upload failed.');
      }
    } finally { uploadController.current = null; setUploadProgress(null); setWorking(false); }
  }

  async function resolveItem(resolution: 'APPROVE' | 'REJECT' | 'KEEP_SEPARATE' | 'MERGE') {
    if (!accessToken || !batch || !selectedItem) return;
    if (resolution === 'MERGE' && !mergeTargetKey.trim()) {
      setError('Select one canonical person record as the merge target.');
      return;
    }
    setWorking(true); setError(''); setNotice('');
    try {
      const mergeTarget = mergeTargetKey.trim();
      await migrationApi.resolveItem(accessToken, batch.id, selectedItem.id, {
        resolution,
        ...(resolution === 'MERGE' ? { mergeIntoRecordKey: mergeTarget } : {}),
        notes: notes.trim() || undefined,
      });
      setNotes(''); setMergeTargetKey(''); setImportResult(null); setNotice(`Review saved: ${resolution === 'MERGE' ? `Merge into ${mergeTarget}` : statusLabel(resolution)}.`);
      await refreshBatch(batch.id); await refreshBatches(batch.id);
    } catch (e) { setError(e instanceof ApiError && e.status === 403 ? 'Your account does not have permission to resolve migration items.' : e instanceof Error ? e.message : 'Could not save the review.'); }
    finally { setWorking(false); }
  }

  async function approveImport() {
    if (!accessToken || !batch) return;
    const eligibleCount = batch.eligibleForImportCount ?? 0;
    const accepted = window.confirm(eligibleCount > 0
      ? `Import ${eligibleCount} eligible person records from this batch? This writes records to the live database and cannot be undone from this screen.`
      : 'Finalize this batch with its explicit final dispositions? No person records are currently eligible for import.');
    if (!accepted) return;
    setWorking(true); setError(''); setNotice(''); setImportResult(null);
    try {
      const result = await migrationApi.approveImport(accessToken, batch.id);
      setImportResult(result);
      const counts = `${result.createdCount} created, ${result.skippedExistingCount} already existed, ${result.rejectedCount} rejected, ${result.mergedCount} merged, ${result.invalidCount} invalid (included in ${result.unresolvedCount} unresolved)`;
      if (result.completed && result.batchStatus === 'IMPORTED') {
        setNotice(`Import complete: ${counts}. Batch status: ${result.batchStatus}.`);
      } else {
        setNotice(`Import incomplete: ${counts}. Batch remains ${result.batchStatus} and can be reviewed and retried.`);
      }
      await refreshBatch(batch.id); await refreshBatches(batch.id);
    } catch (e) {
      if (e instanceof ApiError && e.status === 403) {
        setError('Import failed: your account does not have permission to approve imports.');
      } else if (e instanceof ApiError && e.status >= 400 && e.status < 500 && e.status !== 408) {
        setError(`Import was rejected by the server: ${e.message}`);
      } else {
        try {
          const latest = await migrationApi.getBatch(accessToken, batch.id);
          setBatch(latest);
          await refreshBatches(batch.id);
          setNotice(`Import outcome unclear: the request did not return a result. The latest batch status is ${latest.status}. Review the batch before retrying.`);
        } catch {
          setError(`Import outcome unclear: ${e instanceof Error ? e.message : 'the request did not return a result'}. Batch status could not be reloaded; refresh before retrying.`);
        }
      }
    }
    finally { setWorking(false); }
  }

  const candidate = selectedItem?.candidateData ?? {};
  const source = (candidate.source as Record<string, unknown> | undefined) ?? {};
  const validationIssues = Array.isArray(candidate.issues) ? candidate.issues as Array<Record<string, unknown>> : [];
  const reasons = Array.isArray(candidate.statusReasons) ? candidate.statusReasons as string[] : [];
  const duplicateSignals = Array.isArray(candidate.duplicateSignals) ? candidate.duplicateSignals as Array<Record<string, unknown>> : [];

  return <div className="space-y-6">
    <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div><p className="text-xs font-bold uppercase tracking-wider text-primary">Super Admin</p><h1 className="mt-1 text-2xl font-semibold text-text-primary" style={{ fontFamily: 'Georgia, serif' }}>Data Migration</h1><p className="mt-1 max-w-2xl text-sm text-text-secondary">Validate source records, review exceptions, then explicitly approve eligible records for import.</p></div>
      <form className="flex flex-col gap-2 sm:min-w-[360px]" onSubmit={(event) => { event.preventDefault(); void uploadWorkbook(); }}>
        <label htmlFor="migration-workbook" className="text-xs font-semibold text-text-secondary">Excel workbook (.xlsx, up to 10 MiB)</label>
        <div className="flex flex-wrap items-center gap-2">
          <input ref={fileInput} id="migration-workbook" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" disabled={working} onChange={(event) => selectWorkbook(event.currentTarget.files?.[0])} className="min-h-10 min-w-0 flex-1 rounded-lg border border-border bg-white px-2 py-1.5 text-xs file:mr-2 file:rounded file:border-0 file:bg-bg-subtle file:px-2 file:py-1 file:text-xs" />
          <button type="submit" disabled={working || !selectedFile} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-white hover:bg-primary-dark disabled:opacity-60"><FileSearch size={16} />{working ? 'Uploading…' : 'Upload and validate'}</button>
          {working && <button type="button" onClick={() => uploadController.current?.abort()} className="inline-flex min-h-10 items-center gap-1 rounded-lg border border-border px-3 text-sm" aria-label="Cancel workbook upload"><X size={15} />Cancel</button>}
        </div>
        {selectedFile && <p className="text-xs text-text-secondary">Selected: {selectedFile.name} ({(selectedFile.size / (1024 * 1024)).toFixed(2)} MiB)</p>}
        {working && <div aria-live="polite" aria-busy="true" className="text-xs text-text-secondary"><p>{uploadProgress === null || uploadProgress >= 100 ? 'Running read-only workbook validation…' : `Uploading workbook… ${uploadProgress}%`}</p>{uploadProgress !== null && uploadProgress < 100 && <progress aria-label="Workbook upload progress" max={100} value={uploadProgress} className="mt-1 h-2 w-full accent-primary" />}</div>}
      </form>
    </header>

    <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"><div className="flex gap-2"><ShieldAlert size={18} className="shrink-0" /><p><strong>Dry-run only:</strong> Upload validates the selected workbook and creates a review batch. It does not import organization or member records. Import is a separate, confirmed action. Historical attendance is not imported.</p></div></div>
    {error && <ErrorBox message={error} />}{notice && <div role="status" className={`rounded-lg border p-3 text-sm ${notice.startsWith('Import incomplete:') || notice.startsWith('Import outcome unclear:') ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-green-200 bg-green-50 text-green-800'}`}>{notice}</div>}
    {(importResult?.invalidItems?.length || importResult?.pendingItems?.length) ? <section aria-label="Import issues" className="rounded-lg border border-amber-200 bg-white p-4"><h2 className="text-sm font-semibold text-amber-900">Records requiring attention</h2><ul className="mt-2 space-y-2 text-sm text-amber-900">{[...(importResult?.invalidItems ?? []), ...(importResult?.pendingItems ?? [])].map((entry) => <li key={entry.itemId}><span className="font-medium">{entry.recordKey ?? entry.itemId}</span><ul className="ml-5 mt-1 list-disc">{entry.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul></li>)}</ul></section> : null}

    {report && <section className="rounded-xl border border-border bg-white p-4 sm:p-5"><h2 className="font-semibold text-text-primary">Latest dry-run report</h2><p className="mt-1 break-all text-xs text-text-secondary">{field(report.sourceFile)} · {dateLabel(report.generatedAt)}</p><div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6"><div className="rounded-lg bg-bg-subtle p-3"><p className="text-xs text-text-secondary">Records discovered</p><p className="mt-1 text-xl font-semibold">{field(report.totalRecordsDiscovered)}</p></div>{Object.entries(reportStatuses).map(([key, value]) => <div key={key} className="rounded-lg bg-bg-subtle p-3"><p className="text-xs text-text-secondary">{statusLabel(key)}</p><p className="mt-1 text-xl font-semibold">{field(value)}</p></div>)}</div><div className="mt-4 grid gap-3 sm:grid-cols-2"><ReportList title="Data conflicts" rows={report.dataConflicts} /><ReportList title="Generated IDs" rows={report.generatedIds} /></div></section>}

    <div className="grid gap-5 xl:grid-cols-[minmax(260px,0.8fr)_minmax(0,2fr)]">
      <section className="rounded-xl border border-border bg-white p-4 sm:p-5"><div className="mb-4 flex items-center justify-between"><h2 className="font-semibold">Batch history</h2><button type="button" aria-label="Refresh batches" onClick={() => void refreshBatches()} className="rounded-md p-2 text-text-secondary hover:bg-bg-subtle"><RefreshCw size={16} /></button></div>
        {loading && !batches.length ? <p className="py-8 text-center text-sm text-text-secondary">Loading batches…</p> : batches.length === 0 ? <div className="rounded-lg bg-bg-subtle px-4 py-8 text-center"><Database className="mx-auto mb-2 text-text-secondary" size={22} /><p className="text-sm font-semibold">No migration batches yet</p><p className="mt-1 text-xs text-text-secondary">Start a dry-run to validate the configured source.</p></div> : <div className="space-y-2">{batches.map((row) => <button key={row.id} type="button" onClick={() => { selectBatch(row.id); setReport(null); }} aria-current={selectedId === row.id ? 'true' : undefined} className={`w-full rounded-lg border p-3 text-left transition-colors ${selectedId === row.id ? 'border-primary bg-primary-soft/40' : 'border-border hover:bg-bg-subtle'}`}><div className="flex items-center justify-between gap-2"><span className="truncate text-sm font-semibold">{row.sourceFile.split(/[\\/]/).pop() || row.sourceFile}</span><Badge value={row.status} /></div><p className="mt-1 text-xs text-text-secondary">Started {dateLabel(row.startedAt)}</p>{row.completedAt && <p className="mt-0.5 text-xs text-text-secondary">Completed {dateLabel(row.completedAt)}</p>}</button>)}</div>}
      </section>

      <section className="min-w-0 rounded-xl border border-border bg-white p-4 sm:p-5">
        {!selectedId ? <div className="py-12 text-center text-sm text-text-secondary">Select a batch to inspect its results.</div> : loading && !batch ? <div className="py-12 text-center text-sm text-text-secondary">Loading batch details…</div> : batch ? <>
          <div className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-start sm:justify-between"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h2 className="text-lg font-semibold">Batch details</h2><Badge value={batch.status} /></div><p className="mt-1 break-all text-xs text-text-secondary">{batch.sourceFile}</p><p className="mt-1 text-xs text-text-secondary">Started {dateLabel(batch.startedAt)}{batch.completedAt ? ` · Completed ${dateLabel(batch.completedAt)}` : ''}</p></div>{canFinalize && <button type="button" disabled={working} onClick={approveImport} className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-lg bg-green-700 px-3 py-2 text-sm font-semibold text-white hover:bg-green-800 disabled:opacity-50"><CheckCircle2 size={16} />{(batch.eligibleForImportCount ?? 0) > 0 ? 'Approve import' : 'Finalize batch'}</button>}</div>
          <div className="my-4 grid grid-cols-2 gap-2 sm:grid-cols-4"><Metric label="Total items" value={batch.totalItems} /><Metric label="Eligible people" value={batch.eligibleForImportCount} /><Metric label="Review needed" value={Object.entries(statusCounts).filter(([key]) => !['MIGRATION_READY','CONFIRMED'].includes(key)).reduce((sum, [,n]) => sum + Number(n), 0)} /><Metric label="Completed" value={batch.completedAt ? 'Yes' : 'No'} /></div>
          <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap"><select aria-label="Filter by status" value={statusFilter} onChange={(e) => changeFilter(setStatusFilter, e.target.value)} className="min-h-10 rounded-md border border-border px-3 text-sm"><option value="">All statuses</option>{['MIGRATION_READY','CONFIRMED','NEEDS_REVIEW','DUPLICATE_CANDIDATE','DATA_CONFLICT','UNRESOLVED'].map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}</select><select aria-label="Filter by record type" value={typeFilter} onChange={(e) => changeFilter(setTypeFilter, e.target.value)} className="min-h-10 rounded-md border border-border px-3 text-sm"><option value="">All record types</option><option value="PERSON">Person</option><option value="BACENTA_PAIR">Bacenta pair</option></select><select aria-label="Filter by resolution" value={resolutionFilter} onChange={(e) => changeFilter(setResolutionFilter, e.target.value)} className="min-h-10 rounded-md border border-border px-3 text-sm"><option value="">Any resolution</option><option value="unresolved">Unresolved</option><option value="APPROVE">Approved</option><option value="REJECT">Rejected</option><option value="KEEP_SEPARATE">Kept separate</option></select><select aria-label="Items per page" value={pageSize} onChange={(e) => changePageSize(e.target.value)} className="min-h-10 rounded-md border border-border px-3 text-sm"><option value={25}>25 per page</option><option value={50}>50 per page</option><option value={100}>100 per page</option><option value={200}>200 per page</option></select><p className="self-center text-xs text-text-secondary" aria-live="polite">{itemTotal === 0 ? '0 matching records' : `Showing ${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, itemTotal)} of ${itemTotal} matching records`}</p></div>
          {loading ? <p className="rounded-lg bg-bg-subtle px-4 py-8 text-center text-sm text-text-secondary" role="status">Loading migration items…</p> : items.length === 0 ? <p className="rounded-lg bg-bg-subtle px-4 py-8 text-center text-sm text-text-secondary">No review items match these filters.</p> : <div className="grid min-w-0 gap-3 lg:grid-cols-[minmax(220px,0.8fr)_minmax(0,1.2fr)]"><div className="max-h-[560px] space-y-2 overflow-auto">{items.map((item) => <button type="button" key={item.id} onClick={() => { setSelectedItemId(item.id); setNotes(item.conflictNotes ?? ''); }} className={`w-full rounded-lg border p-3 text-left ${selectedItemId === item.id ? 'border-primary bg-primary-soft/40' : 'border-border hover:bg-bg-subtle'}`}><div className="flex items-center justify-between gap-2"><span className="text-xs font-semibold">{item.recordType === 'PERSON' ? field(item.candidateData.fullNameNormalized) : 'Bacenta pair'}</span><Badge value={item.status} /></div><p className="mt-1 truncate text-xs text-text-secondary">{field(item.sourceRef.recordKey ?? item.sourceRef.worksheet ?? item.sourceRef.bacentaA)}</p><p className="mt-1 text-[11px] text-text-secondary">{item.resolution ? `Resolved: ${item.resolution}` : 'Awaiting resolution'}</p></button>)}</div>
            {selectedItem ? <div className="min-w-0 rounded-lg border border-border p-3 sm:p-4"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">Record inspection</h3><Badge value={selectedItem.status} /></div><dl className="mt-3 grid grid-cols-1 gap-x-4 gap-y-2 text-xs sm:grid-cols-2">{Object.entries(candidate).filter(([key]) => !['source','issues','duplicateSignals','statusReasons'].includes(key)).map(([key, value]) => <div key={key} className="min-w-0"><dt className="font-semibold text-text-secondary">{key}</dt><dd className="mt-0.5 break-words text-text-primary">{field(value)}</dd></div>)}<div><dt className="font-semibold text-text-secondary">Source worksheet</dt><dd className="mt-0.5">{field(source.worksheet)}</dd></div><div><dt className="font-semibold text-text-secondary">Source row</dt><dd className="mt-0.5">{field(source.rowNumber)}</dd></div></dl>
              {reasons.length > 0 && <IssueList title="Classification reasons" rows={reasons} />}{validationIssues.length > 0 && <IssueList title="Validation errors" rows={validationIssues.map((i) => `${field(i.code)}: ${field(i.detail)}`)} />}{duplicateSignals.length > 0 && <IssueList title="Duplicate warnings" rows={duplicateSignals.map((i) => `${field(i.type)} (${field(i.confidence)}): ${field(i.detail)}${Array.isArray(i.withRecordKeys) ? ` · ${i.withRecordKeys.join(', ')}` : ''}`)} />}
              {selectedItem.conflictNotes && <p className="mt-3 rounded-md bg-amber-50 p-2 text-xs text-amber-900">Review notes: {selectedItem.conflictNotes}</p>}
              {selectedItem.recordType === 'PERSON' && !isImported && <div className="mt-4 border-t border-border pt-3">
                <label className="text-xs font-semibold text-text-secondary" htmlFor="review-notes">Review notes</label>
                <textarea id="review-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className="mt-1 w-full rounded-md border border-border p-2 text-sm" placeholder="Optional context for this decision" />
                <div className="mt-2 flex flex-wrap gap-2">
                  <button type="button" disabled={working} onClick={() => void resolveItem('APPROVE')} className="rounded-md bg-primary px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">Approve record</button>
                  <button type="button" disabled={working} onClick={() => void resolveItem('KEEP_SEPARATE')} className="rounded-md border border-border px-3 py-2 text-xs font-semibold text-text-primary disabled:opacity-50">Keep separate</button>
                  <button type="button" disabled={working} onClick={() => void resolveItem('REJECT')} className="rounded-md border border-red-200 px-3 py-2 text-xs font-semibold text-danger disabled:opacity-50">Reject record</button>
                </div>
                <div className="mt-3 rounded-md border border-border p-3">
                  <label className="text-xs font-semibold text-text-secondary" htmlFor="merge-target">Canonical merge target</label>
                  <select id="merge-target" value={mergeTargetKey} onChange={(event) => setMergeTargetKey(event.target.value)} className="mt-1 w-full rounded-md border border-border px-2 py-2 text-sm">
                    <option value="">Select another person record</option>
                    {items.filter((item) => item.recordType === 'PERSON' && item.id !== selectedItem.id).map((item) => {
                      const recordKey = (item.sourceRef as Record<string, unknown>)?.recordKey;
                      if (typeof recordKey !== 'string') return null;
                      return <option key={item.id} value={recordKey}>{recordKey} · {field(item.candidateData.fullNameNormalized)}</option>;
                    })}
                  </select>
                  <button type="button" disabled={working || !mergeTargetKey} onClick={() => void resolveItem('MERGE')} className="mt-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 disabled:opacity-50">Merge into selected record</button>
                </div>
                <p className="mt-2 text-[11px] text-text-secondary">Resolution actions are recorded in the audit log. Merge retains the canonical target and does not import the selected source as a separate person.</p>
              </div>}
              {selectedItem.recordType === 'BACENTA_PAIR' && <div className="mt-3 rounded-md bg-bg-subtle p-3 text-xs text-text-secondary">Bacenta pair candidates are visible here. The backend resolver stores person review actions; it does not expose a bacenta-pair-specific resolution contract.</div>}
            </div> : <div className="py-8 text-center text-sm text-text-secondary">Choose an item to inspect.</div>}</div>}
          <nav aria-label="Migration items pagination" className="mt-4 flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between"><p className="text-xs text-text-secondary">Page {itemTotal === 0 ? 0 : page} of {totalPages} · {itemTotal} matching records</p><div className="flex items-center justify-between gap-2 sm:justify-end"><button type="button" aria-label="Previous page" onClick={() => setPage((current) => Math.max(1, current - 1))} disabled={loading || page <= 1 || totalPages === 0} className="min-h-10 rounded-md border border-border px-3 text-sm font-medium text-text-primary hover:bg-bg-subtle disabled:cursor-not-allowed disabled:opacity-50">Previous</button><span aria-current="page" className="min-w-20 text-center text-sm font-semibold">{itemTotal === 0 ? '0 / 0' : `${page} / ${totalPages}`}</span><button type="button" aria-label="Next page" onClick={() => setPage((current) => Math.min(totalPages, current + 1))} disabled={loading || totalPages === 0 || page >= totalPages} className="min-h-10 rounded-md border border-border px-3 text-sm font-medium text-text-primary hover:bg-bg-subtle disabled:cursor-not-allowed disabled:opacity-50">Next</button></div></nav>
        </> : <div className="py-12 text-center text-sm text-text-secondary">Batch details are unavailable.</div>}
      </section>
    </div>
  </div>;
}

function Metric({ label, value }: { label: string; value: unknown }) { return <div className="rounded-lg bg-bg-subtle p-3"><p className="text-[11px] text-text-secondary">{label}</p><p className="mt-1 text-lg font-semibold">{field(value)}</p></div>; }
function IssueList({ title, rows }: { title: string; rows: string[] }) { return <div className="mt-3 rounded-md border border-amber-200 bg-amber-50 p-3"><p className="mb-1 text-xs font-semibold text-amber-900">{title}</p><ul className="list-inside list-disc space-y-1 text-xs text-amber-900">{rows.map((row, index) => <li key={`${index}-${row}`}>{row}</li>)}</ul></div>; }
function ReportList({ title, rows }: { title: string; rows: unknown }) { const list = Array.isArray(rows) ? rows : []; return <div className="rounded-lg border border-border p-3"><h3 className="text-xs font-semibold">{title} ({list.length})</h3>{list.length ? <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-words text-[11px] text-text-secondary">{JSON.stringify(list, null, 2)}</pre> : <p className="mt-2 text-xs text-text-secondary">None reported.</p>}</div>; }
