'use client';

import { useEffect, useState, useMemo, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Check, X, RotateCcw, CheckCircle } from 'lucide-react';
import { TopBar } from '@/components/mobile/TopBar';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Avatar } from '@/components/ui/Avatar';
import { Card } from '@/components/ui/Card';
import { LoadingState, StateMessage } from '@/components/ui/StateMessage';
import { useAuth } from '@/lib/auth-context';
import { attendanceApi, AttendanceSession, ApiError } from '@/lib/api-client';

/** Roles that the frontend allows to see review actions.
 *  The backend remains authoritative — it checks `attendance:review` permission. */
const REVIEW_ROLES = new Set(['OVERSEER', 'SUPER_ADMIN']);

export default function AttendanceReviewPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { accessToken, profile } = useAuth();

  const [session, setSession] = useState<AttendanceSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  /* Review form state */
  const [reviewNotes, setReviewNotes] = useState('');
  const [reviewing, setReviewing] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);

  useEffect(() => {
    if (!accessToken || !id) return;

    let cancelled = false;

    async function load() {
      try {
        const sess = await attendanceApi.get(accessToken!, id);

        if (sess.status === 'OPEN') {
          router.replace(`/attendance/${id}/record`);
          return;
        }

        if (!cancelled) setSession(sess);
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof ApiError ? err.message : 'Could not load session.',
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [accessToken, id, router]);

  const counts = useMemo(() => {
    const records = session?.records ?? [];
    const present = records.filter((r) => r.present).length;
    const absent = records.filter((r) => !r.present).length;
    return { present, absent, total: records.length };
  }, [session]);

  const canReview =
    session?.status === 'SUBMITTED' &&
    profile != null &&
    REVIEW_ROLES.has(profile.roleName);

  const handleReview = useCallback(
    async (decision: 'APPROVE' | 'RETURN') => {
      if (!accessToken || !id || reviewing) return;

      if (decision === 'RETURN' && !reviewNotes.trim()) return;

      setReviewing(true);
      setReviewError(null);
      try {
        await attendanceApi.review(
          accessToken,
          id,
          decision,
          decision === 'RETURN' ? reviewNotes.trim() : undefined,
        );
        router.push('/submissions');
      } catch (err) {
        setReviewError(
          err instanceof ApiError ? err.message : 'Review failed. Please try again.',
        );
        setReviewing(false);
      }
    },
    [accessToken, id, reviewing, reviewNotes, router],
  );

  /* ---------- Render ---------- */

  if (loading) {
    return (
      <>
        <TopBar title="Review Attendance" showBack />
        <main className="p-4">
          <LoadingState />
        </main>
      </>
    );
  }

  if (error) {
    return (
      <>
        <TopBar title="Review Attendance" showBack />
        <main className="p-4">
          <StateMessage tone="error" title="Error" description={error} />
        </main>
      </>
    );
  }

  if (!session) return null;

  const sundayLabel = new Date(session.sundayDate).toLocaleDateString(
    undefined,
    { weekday: 'long', month: 'short', day: 'numeric' },
  );

  const records = session.records ?? [];

  // Sort records: present first, then absent, alphabetically within each group
  const sortedRecords = [...records].sort((a, b) => {
    if (a.present !== b.present) return a.present ? -1 : 1;
    return a.person.fullName.localeCompare(b.person.fullName);
  });

  function statusBadge(status: string) {
    switch (status) {
      case 'SUBMITTED':
        return <Badge variant="info">Submitted</Badge>;
      case 'REVIEWED':
        return <Badge variant="success">Reviewed</Badge>;
      case 'LOCKED':
        return <Badge variant="neutral">Locked</Badge>;
      default:
        return <Badge variant="neutral">{status}</Badge>;
    }
  }

  return (
    <>
      <TopBar title="Review Attendance" showBack />
      <main className={`flex flex-col gap-3 p-4 ${canReview ? 'pb-48' : 'pb-4'}`}>
        {/* Session header */}
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-semibold text-text-primary">
              {session.bacenta?.name ?? 'Bacenta'}
            </p>
            <p className="text-xs text-text-secondary">{sundayLabel}</p>
          </div>
          {statusBadge(session.status)}
        </div>

        {/* Submitter info */}
        {session.submittedAt && (
          <p className="text-xs text-text-secondary">
            Submitted{' '}
            {new Date(session.submittedAt).toLocaleString(undefined, {
              month: 'short',
              day: 'numeric',
              hour: 'numeric',
              minute: '2-digit',
            })}
            {session.bacenta?.governor
              ? ` by ${session.bacenta.governor.displayName}`
              : ''}
          </p>
        )}

        {/* Counts */}
        <div className="flex gap-2">
          <div className="flex-1 rounded-md border border-border bg-bg-subtle px-3 py-2 text-center">
            <p className="text-lg font-bold text-success">{counts.present}</p>
            <p className="text-xs text-text-secondary">Present</p>
          </div>
          <div className="flex-1 rounded-md border border-border bg-bg-subtle px-3 py-2 text-center">
            <p className="text-lg font-bold text-danger">{counts.absent}</p>
            <p className="text-xs text-text-secondary">Absent</p>
          </div>
          <div className="flex-1 rounded-md border border-border bg-bg-subtle px-3 py-2 text-center">
            <p className="text-lg font-bold text-text-primary">
              {counts.total}
            </p>
            <p className="text-xs text-text-secondary">Total</p>
          </div>
        </div>

        {/* Already reviewed info */}
        {session.status === 'REVIEWED' && (
          <Card className="bg-success/5 border-success/20">
            <div className="flex items-center gap-2 text-success">
              <CheckCircle className="h-4 w-4" />
              <p className="text-sm font-semibold">Approved</p>
            </div>
            {session.reviewedAt && (
              <p className="mt-1 text-xs text-text-secondary">
                Reviewed{' '}
                {new Date(session.reviewedAt).toLocaleString(undefined, {
                  month: 'short',
                  day: 'numeric',
                  hour: 'numeric',
                  minute: '2-digit',
                })}
              </p>
            )}
            {session.reviewNotes && (
              <p className="mt-1 text-xs text-text-secondary">
                Notes: {session.reviewNotes}
              </p>
            )}
          </Card>
        )}

        {/* Member list */}
        {sortedRecords.length === 0 ? (
          <StateMessage
            title="No records"
            description="No attendance records found for this session."
          />
        ) : (
          <Card className="flex flex-col divide-y divide-border !p-0">
            {sortedRecords.map((record) => (
              <div
                key={record.id}
                className="flex items-center gap-3 px-4 py-3"
              >
                <Avatar name={record.person.fullName} size={36} />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-text-primary truncate">
                    {record.person.fullName}
                  </p>
                  {record.person.isFirstTimer && (
                    <Badge variant="info">First Timer</Badge>
                  )}
                </div>
                <div className="shrink-0">
                  {record.present ? (
                    <span
                      className="flex h-8 w-8 items-center justify-center rounded-full bg-success/10"
                      aria-label="Present"
                    >
                      <Check className="h-4 w-4 text-success" />
                    </span>
                  ) : (
                    <span
                      className="flex h-8 w-8 items-center justify-center rounded-full bg-danger/10"
                      aria-label="Absent"
                    >
                      <X className="h-4 w-4 text-danger" />
                    </span>
                  )}
                </div>
              </div>
            ))}
          </Card>
        )}

        {/* Review error */}
        {reviewError && (
          <p className="text-sm text-center text-danger">{reviewError}</p>
        )}

        {/* Review actions — only for SUBMITTED sessions viewed by reviewers */}
        {canReview && (
          <div className="fixed bottom-16 left-0 right-0 border-t border-border bg-white px-4 py-3">
            {/* Notes input for return */}
            <textarea
              className="mb-3 w-full rounded-md border border-border px-3 py-2 text-sm placeholder:text-text-secondary focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
              placeholder="Review notes (required to return)"
              rows={2}
              value={reviewNotes}
              onChange={(e) => setReviewNotes(e.target.value)}
              disabled={reviewing}
            />
            <div className="flex gap-3">
              <Button
                variant="outline"
                fullWidth
                onClick={() => handleReview('RETURN')}
                disabled={reviewing || !reviewNotes.trim()}
              >
                <RotateCcw className="mr-2 h-4 w-4" />
                {reviewing ? 'Returning…' : 'Return'}
              </Button>
              <Button
                fullWidth
                onClick={() => handleReview('APPROVE')}
                disabled={reviewing}
              >
                <CheckCircle className="mr-2 h-4 w-4" />
                {reviewing ? 'Approving…' : 'Approve'}
              </Button>
            </div>
          </div>
        )}

        {/* Non-reviewer or non-SUBMITTED: show back link */}
        {!canReview && (
          <Button
            variant="outline"
            fullWidth
            onClick={() => router.back()}
          >
            Back
          </Button>
        )}
      </main>
    </>
  );
}
