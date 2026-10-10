'use client';

import { useEffect, useState, useMemo } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { CheckCircle, Home } from 'lucide-react';
import { TopBar } from '@/components/mobile/TopBar';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { LoadingState, StateMessage } from '@/components/ui/StateMessage';
import { useAuth } from '@/lib/auth-context';
import { attendanceApi, AttendanceSession, ApiError } from '@/lib/api-client';

export default function AttendanceConfirmationPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { accessToken } = useAuth();

  const [session, setSession] = useState<AttendanceSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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

  // Derive counts from session.records (the get endpoint returns the full
  // records array but NOT the computed presentCount/absentCount/totalMarked
  // fields — those are only populated by the list endpoint).
  const counts = useMemo(() => {
    const records = session?.records ?? [];
    const present = records.filter((r) => r.present).length;
    const absent = records.filter((r) => !r.present).length;
    return { present, absent, total: records.length };
  }, [session]);

  if (loading) {
    return (
      <>
        <TopBar title="Confirmation" />
        <main className="p-4">
          <LoadingState />
        </main>
      </>
    );
  }

  if (error) {
    return (
      <>
        <TopBar title="Confirmation" />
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

  return (
    <>
      <TopBar title="Confirmation" />
      <main className="flex flex-col items-center gap-4 p-4">
        {/* Success icon */}
        <div className="mt-4 flex h-16 w-16 items-center justify-center rounded-full bg-success/10">
          <CheckCircle className="h-8 w-8 text-success" />
        </div>

        {/* Success message */}
        <div className="text-center">
          <h2 className="text-lg font-bold text-text-primary">
            Attendance Submitted
          </h2>
          <p className="mt-1 text-sm text-text-secondary">
            Your attendance report has been submitted for review.
          </p>
        </div>

        {/* Session details */}
        <Card className="w-full">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-semibold text-text-primary">
                {session.bacenta?.name ?? 'Bacenta'}
              </p>
              <p className="text-xs text-text-secondary">{sundayLabel}</p>
            </div>
            <Badge variant="info">Submitted</Badge>
          </div>

          {/* Counts */}
          <div className="mt-4 flex gap-2">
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
        </Card>

        {/* Dashboard action */}
        <Button fullWidth onClick={() => router.push('/dashboard')}>
          <Home className="mr-2 h-4 w-4" />
          Back to Dashboard
        </Button>
      </main>
    </>
  );
}
