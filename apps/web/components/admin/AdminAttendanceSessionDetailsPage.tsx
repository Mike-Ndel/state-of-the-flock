'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, Ban, Check, CheckCircle2, RotateCcw, Users, X } from 'lucide-react';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { LoadingState, StateMessage } from '@/components/ui/StateMessage';
import { useAuth } from '@/lib/auth-context';
import { ApiError, AttendanceSession, Person, attendanceApi, peopleApi } from '@/lib/api-client';

interface AttendanceRow {
  id: string;
  person: Person;
  present: boolean | null;
}

function badge(status: AttendanceSession['status']) {
  switch (status) {
    case 'OPEN': return <Badge variant="warning">Open</Badge>;
    case 'SUBMITTED': return <Badge variant="info">Awaiting review</Badge>;
    case 'REVIEWED': return <Badge variant="success">Reviewed</Badge>;
    case 'LOCKED': return <Badge variant="neutral">Locked · read-only</Badge>;
    case 'CANCELLED': return <Badge variant="danger">Cancelled · read-only</Badge>;
  }
}

function dateLabel(value: string) {
  return new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(value));
}

function actorLabel(actor: AttendanceSession['submittedBy'], id?: string | null) {
  return actor?.email ?? actor?.phone ?? (id ? `User ${id.slice(0, 8)}` : null);
}

export default function AdminAttendanceSessionDetailsPage() {
  const { id } = useParams<{ id: string }>();
  const { accessToken, profile } = useAuth();
  const [session, setSession] = useState<AttendanceSession | null>(null);
  const [rows, setRows] = useState<AttendanceRow[]>([]);
  const [currentRosterSize, setCurrentRosterSize] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reviewNotes, setReviewNotes] = useState('');
  const [reviewing, setReviewing] = useState(false);
  const [cancellationReason, setCancellationReason] = useState('');
  const [cancelConfirming, setCancelConfirming] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error'; message: string } | null>(null);

  const load = useCallback(async () => {
    if (!accessToken || !id) return;
    setLoading(true);
    setError(null);
    try {
      const details = await attendanceApi.get(accessToken, id);
      const records = details.records ?? [];
      const recordRows: AttendanceRow[] = records.map((record) => ({
        id: record.id,
        person: record.person,
        present: record.present,
      }));
      if (details.status === 'OPEN') {
        const roster = await peopleApi.list(accessToken, undefined, details.bacentaId);
        const marked = new Map(records.map((record) => [record.personId, record]));
        const knownIds = new Set(roster.map((person) => person.id));
        const currentRows = roster.map((person) => {
          const record = marked.get(person.id);
          return { id: record?.id ?? person.id, person, present: record?.present ?? null };
        });
        const movedRecords = recordRows.filter((row) => !knownIds.has(row.person.id));
        setRows([...currentRows, ...movedRecords].sort((a, b) => a.person.fullName.localeCompare(b.person.fullName)));
        setCurrentRosterSize(roster.length);
      } else {
        setRows(recordRows.sort((a, b) => {
          if (a.present !== b.present) return a.present ? -1 : 1;
          return a.person.fullName.localeCompare(b.person.fullName);
        }));
        setCurrentRosterSize(null);
      }
      setSession(details);
    } catch (failure) {
      setError(failure instanceof ApiError ? failure.message : 'Could not load attendance session details.');
    } finally {
      setLoading(false);
    }
  }, [accessToken, id]);

  useEffect(() => { void load(); }, [load]);

  const presentCount = useMemo(() => (session?.records ?? []).filter((record) => record.present).length, [session]);
  const absentCount = useMemo(() => (session?.records ?? []).filter((record) => !record.present).length, [session]);
  const currentRosterIds = new Set(rows.filter((row) => row.person.bacentaId === session?.bacentaId).map((row) => row.person.id));
  const markedCurrentCount = (session?.records ?? []).filter((record) => currentRosterIds.has(record.personId)).length;
  const unmarkedCount = currentRosterSize === null ? 0 : Math.max(0, currentRosterSize - markedCurrentCount);

  async function review(decision: 'APPROVE' | 'RETURN') {
    if (!accessToken || !session || session.status !== 'SUBMITTED' || reviewing) return;
    if (decision === 'RETURN' && !reviewNotes.trim()) {
      setFeedback({ tone: 'error', message: 'A review explanation is required to return this session.' });
      return;
    }
    setReviewing(true);
    setFeedback(null);
    try {
      await attendanceApi.review(accessToken, session.id, decision, decision === 'RETURN' ? reviewNotes.trim() : undefined);
      setFeedback({ tone: 'success', message: decision === 'APPROVE' ? 'Attendance approved.' : 'Attendance returned to OPEN for correction.' });
      await load();
    } catch (failure) {
      setFeedback({ tone: 'error', message: failure instanceof ApiError ? failure.message : 'Could not update the attendance review.' });
    } finally {
      setReviewing(false);
    }
  }

  async function cancelSession() {
    if (!accessToken || !session || session.status !== 'OPEN' || cancelling) return;
    const reason = cancellationReason.trim();
    if (!reason) {
      setFeedback({ tone: 'error', message: 'A cancellation reason is required.' });
      return;
    }
    setCancelling(true);
    setFeedback(null);
    try {
      await attendanceApi.cancel(accessToken, session.id, reason);
      setCancelConfirming(false);
      setFeedback({ tone: 'success', message: 'Attendance session cancelled. Existing attendance marks were preserved.' });
      await load();
    } catch (failure) {
      setFeedback({ tone: 'error', message: failure instanceof ApiError ? failure.message : 'Could not cancel the attendance session.' });
    } finally {
      setCancelling(false);
    }
  }

  if (loading) return <LoadingState label="Loading attendance session..." />;
  if (error) return <StateMessage tone="error" title="Attendance session unavailable" description={error} action={<button type="button" onClick={() => void load()} className="text-sm font-semibold text-primary">Try again</button>} />;
  if (!session) return null;

  const bacenta = session.bacenta;
  const movedRows = session.status === 'OPEN' ? rows.filter((row) => row.present !== null && row.person.bacentaId !== session.bacentaId) : [];

  return (
    <div className="space-y-6">
      <Link href="/admin/attendance-sessions" className="inline-flex items-center gap-2 text-sm font-semibold text-primary"><ArrowLeft size={16} /> Back to Attendance Sessions</Link>
      <header className="rounded-[15px] border border-[#EBE7E4] bg-white p-5 shadow-[0_1px_2px_rgba(28,20,16,0.04)] sm:p-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-primary">Attendance session</p>
            <h1 className="mt-1 text-[24px] font-semibold text-text-primary" style={{ fontFamily: 'Georgia, serif' }}>{bacenta?.name ?? 'Bacenta details unavailable'}</h1>
            <p className="mt-1 text-sm text-text-secondary">{bacenta?.governor?.displayName ?? 'Governor unavailable'} · {bacenta?.governor?.area?.name ?? 'Area unavailable'} · {bacenta?.governor?.service?.name ?? 'Service unavailable'}</p>
            <p className="mt-2 text-sm text-text-secondary">{dateLabel(session.sundayDate)}</p>
          </div>
          <div className="flex flex-col items-start gap-2 sm:items-end">
            {badge(session.status)}
            {session.status === 'OPEN' && <Link href={`/admin/attendance?sessionId=${session.id}`} className="rounded-[9px] bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary-dark">Continue attendance entry</Link>}
          </div>
        </div>
        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            ['Present', presentCount, 'text-success'],
            ['Absent', absentCount, 'text-danger'],
            ['Marked', presentCount + absentCount, 'text-text-primary'],
            ['Unmarked', session.status === 'OPEN' ? unmarkedCount : '—', 'text-text-secondary'],
          ].map(([label, count, color]) => (
            <div key={label} className="rounded-[10px] bg-[#F8F6F4] p-3">
              <p className="text-xs text-text-secondary">{label}</p>
              <p className={`mt-1 text-lg font-bold ${color}`}>{count}</p>
            </div>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-xs text-text-secondary">
          {session.submittedAt && <span>Submitted {new Date(session.submittedAt).toLocaleString()}{actorLabel(session.submittedBy, session.submittedById) ? ` · ${actorLabel(session.submittedBy, session.submittedById)}` : ''}</span>}
          {session.reviewedAt && <span>Reviewed {new Date(session.reviewedAt).toLocaleString()}{actorLabel(session.reviewedBy, session.reviewedById) ? ` · ${actorLabel(session.reviewedBy, session.reviewedById)}` : ''}</span>}
          {session.cancelledAt && <span>Cancelled {new Date(session.cancelledAt).toLocaleString()}{actorLabel(session.cancelledBy ?? null, session.cancelledById) ? ` · ${actorLabel(session.cancelledBy ?? null, session.cancelledById)}` : ''}</span>}
        </div>
        {session.status === 'CANCELLED' && session.cancellationReason && <p className="mt-3 rounded-[9px] bg-[#F8F6F4] px-3 py-2 text-sm text-text-secondary">Cancellation reason: {session.cancellationReason}</p>}
      </header>

      {session.status !== 'OPEN' && (
        <p className="rounded-[10px] border border-[#E6E0DC] bg-white px-4 py-3 text-xs leading-5 text-text-secondary">
          {session.status === 'CANCELLED'
            ? 'This session was cancelled. Its existing attendance marks remain preserved and the session cannot be edited or reopened.'
            : 'Completed sessions retain their submitted records. The schema does not snapshot the historical roster, so unmarked members are not inferred from today’s membership.'}
        </p>
      )}

      <section className="rounded-[14px] border border-[#EBE7E4] bg-white p-4 shadow-[0_1px_2px_rgba(28,20,16,0.04)] sm:p-5">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-text-primary">Attendance marks</h2>
            <p className="text-xs text-text-secondary">{session.status === 'OPEN' ? `${currentRosterSize ?? 0} current eligible members` : `${session.records?.length ?? 0} saved records`}</p>
          </div>
          {session.reviewNotes && <p className="max-w-xl text-xs text-text-secondary">Review note: {session.reviewNotes}</p>}
        </div>
        {!rows.length ? (
          <p className="rounded-[10px] bg-[#F8F6F4] p-4 text-sm text-text-secondary">{session.status === 'OPEN' ? 'No people are currently assigned to this Bacenta.' : 'No attendance marks were recorded for this session.'}</p>
        ) : (
          <div className="divide-y divide-[#F0ECE9]">
            {rows.map((row) => {
              const moved = session.status === 'OPEN' && row.present !== null && row.person.bacentaId !== session.bacentaId;
              return (
                <div key={row.id} className="flex items-center gap-3 py-3">
                  <Avatar name={row.person.fullName} size={36} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-text-primary">{row.person.fullName}</p>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                      <span className="text-xs text-text-secondary">{row.person.stfCode}</span>
                      {row.person.isFirstTimer && <Badge variant="info">First Timer</Badge>}
                      {moved && <span className="text-[10px] text-text-secondary">No longer on the current Bacenta roster</span>}
                    </div>
                  </div>
                  {row.present === true ? <Badge variant="success"><span className="inline-flex items-center gap-1"><Check size={12} /> Present</span></Badge>
                    : row.present === false ? <Badge variant="danger"><span className="inline-flex items-center gap-1"><X size={12} /> Absent</span></Badge>
                      : <Badge variant="neutral">Unmarked</Badge>}
                </div>
              );
            })}
          </div>
        )}
        {session.status === 'OPEN' && unmarkedCount > 0 && <p className="mt-3 text-xs text-text-secondary">Submission remains disabled until all current eligible members are marked.</p>}
        {movedRows.length > 0 && <p className="mt-3 text-xs text-text-secondary">Existing marks for transferred people are shown for history and are not included in the current-roster completion count.</p>}
      </section>

      {feedback && <p role={feedback.tone === 'error' ? 'alert' : 'status'} className={`rounded-[10px] px-4 py-3 text-sm ${feedback.tone === 'success' ? 'bg-[#EAF7EF] text-success' : 'bg-[#FFF1F0] text-danger'}`}>{feedback.message}</p>}

      {session.status === 'OPEN' && profile?.permissions?.includes('attendance:cancel') && (
        <section className="rounded-[14px] border border-[#F0D8D6] bg-white p-4 shadow-[0_1px_2px_rgba(28,20,16,0.04)] sm:p-5">
          {!cancelConfirming ? (
            <button type="button" onClick={() => setCancelConfirming(true)} className="inline-flex min-h-10 items-center gap-2 rounded-[9px] border border-[#F0D8D6] px-4 text-sm font-semibold text-danger"><Ban size={15} /> Cancel open session</button>
          ) : (
            <div className="space-y-3">
              <p className="text-sm font-semibold text-text-primary">Cancel this session? Existing attendance marks will be kept. This action cannot be undone.</p>
              <label className="block text-xs font-semibold text-text-secondary">
                Reason (required)
                <textarea maxLength={1000} rows={3} value={cancellationReason} onChange={(event) => setCancellationReason(event.target.value)} disabled={cancelling} className="mt-1 w-full rounded-[9px] border border-[#E6E0DC] px-3 py-2 text-sm font-normal text-text-primary focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15" />
              </label>
              <div className="flex gap-2">
                <button type="button" onClick={() => setCancelConfirming(false)} disabled={cancelling} className="h-9 rounded-[8px] border border-[#E6E0DC] px-3 text-xs font-semibold">Keep open</button>
                <button type="button" onClick={() => void cancelSession()} disabled={cancelling || !cancellationReason.trim()} className="h-9 rounded-[8px] bg-danger px-3 text-xs font-semibold text-white disabled:opacity-50">{cancelling ? 'Cancelling…' : 'Confirm cancellation'}</button>
              </div>
            </div>
          )}
        </section>
      )}

      {session.status === 'SUBMITTED' && (
        <section className="rounded-[14px] border border-[#EBE7E4] bg-white p-4 shadow-[0_1px_2px_rgba(28,20,16,0.04)] sm:p-5">
          <div className="mb-3 flex items-center gap-2"><CheckCircle2 size={17} className="text-primary" /><h2 className="text-base font-semibold text-text-primary">Super Admin review</h2></div>
          <label className="block text-xs font-semibold text-text-secondary">
            Return explanation (required only when returning)
            <textarea rows={3} value={reviewNotes} onChange={(event) => setReviewNotes(event.target.value)} disabled={reviewing} placeholder="Explain what needs to be corrected..." className="mt-1 w-full rounded-[9px] border border-[#E6E0DC] px-3 py-2 text-sm font-normal text-text-primary focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15" />
          </label>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <button type="button" onClick={() => void review('RETURN')} disabled={reviewing || !reviewNotes.trim()} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-[9px] border border-[#E6E0DC] px-4 text-sm font-semibold text-text-primary disabled:cursor-not-allowed disabled:opacity-50"><RotateCcw size={15} /> {reviewing ? 'Saving review…' : 'Return to OPEN'}</button>
            <button type="button" onClick={() => void review('APPROVE')} disabled={reviewing} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-[9px] bg-primary px-4 text-sm font-semibold text-white hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-50"><CheckCircle2 size={15} /> {reviewing ? 'Approving…' : 'Approve attendance'}</button>
          </div>
        </section>
      )}

      {session.status === 'REVIEWED' && (
        <section className="rounded-[14px] border border-[#D5EADF] bg-[#F4FBF6] p-4">
          <div className="flex items-center gap-2 text-success"><CheckCircle2 size={17} /><p className="text-sm font-semibold">This session has been reviewed.</p></div>
          {session.reviewNotes && <p className="mt-2 text-sm text-text-secondary">Review note: {session.reviewNotes}</p>}
        </section>
      )}
    </div>
  );
}
