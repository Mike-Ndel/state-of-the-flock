'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ClipboardCheck } from 'lucide-react';
import { TopBar } from '@/components/mobile/TopBar';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { LoadingState, StateMessage } from '@/components/ui/StateMessage';
import { useAuth } from '@/lib/auth-context';
import { attendanceApi, AttendanceSession, ApiError } from '@/lib/api-client';

export default function SubmissionsPage() {
  const { accessToken } = useAuth();
  const router = useRouter();

  const [sessions, setSessions] = useState<AttendanceSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!accessToken) return;

    let cancelled = false;

    attendanceApi
      .list(accessToken, { status: 'SUBMITTED' })
      .then((data) => {
        if (!cancelled) setSessions(data);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof ApiError ? err.message : 'Could not load submissions.',
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [accessToken]);

  return (
    <>
      <TopBar title="Submissions" />
      <main className="flex flex-col gap-3 p-4">
        {loading && <LoadingState />}

        {error && (
          <StateMessage tone="error" title="Error" description={error} />
        )}

        {!loading && !error && sessions.length === 0 && (
          <StateMessage
            title="No submissions to review"
            description="Submitted attendance reports will appear here."
          />
        )}

        {!loading &&
          sessions.map((session) => {
            const sundayLabel = new Date(session.sundayDate).toLocaleDateString(
              undefined,
              { weekday: 'short', month: 'short', day: 'numeric' },
            );

            return (
              <Card
                key={session.id}
                className="cursor-pointer active:bg-bg-subtle"
                role="link"
                tabIndex={0}
                onClick={() =>
                  router.push(`/attendance/${session.id}/review`)
                }
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    router.push(`/attendance/${session.id}/review`);
                  }
                }}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-info/10">
                      <ClipboardCheck className="h-5 w-5 text-info" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-text-primary truncate">
                        {session.bacenta?.name ?? 'Bacenta'}
                      </p>
                      <p className="text-xs text-text-secondary">{sundayLabel}</p>
                      {session.bacenta?.governor && (
                        <p className="text-xs text-text-secondary truncate">
                          by {session.bacenta.governor.displayName}
                        </p>
                      )}
                    </div>
                  </div>
                  <Badge variant="info">Awaiting review</Badge>
                </div>

                {/* Counts — only shown when the API provides them */}
                {session.totalMarked != null && session.totalMarked > 0 && (
                  <div className="mt-3 flex gap-2 text-center">
                    <div className="flex-1 rounded bg-bg-subtle px-2 py-1">
                      <p className="text-sm font-bold text-success">
                        {session.presentCount ?? 0}
                      </p>
                      <p className="text-[10px] text-text-secondary">Present</p>
                    </div>
                    <div className="flex-1 rounded bg-bg-subtle px-2 py-1">
                      <p className="text-sm font-bold text-danger">
                        {session.absentCount ?? 0}
                      </p>
                      <p className="text-[10px] text-text-secondary">Absent</p>
                    </div>
                    <div className="flex-1 rounded bg-bg-subtle px-2 py-1">
                      <p className="text-sm font-bold text-text-primary">
                        {session.totalMarked}
                      </p>
                      <p className="text-[10px] text-text-secondary">Total</p>
                    </div>
                  </div>
                )}
              </Card>
            );
          })}
      </main>
    </>
  );
}
