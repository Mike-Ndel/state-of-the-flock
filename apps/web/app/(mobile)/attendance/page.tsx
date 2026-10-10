'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { TopBar } from '@/components/mobile/TopBar';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { LoadingState, StateMessage } from '@/components/ui/StateMessage';
import { useAuth } from '@/lib/auth-context';
import { attendanceApi, AttendanceSession, ApiError } from '@/lib/api-client';
import { currentSundayIso } from '@/lib/sunday';

function statusBadge(status: AttendanceSession['status']) {
  switch (status) {
    case 'OPEN':
      return <Badge variant="warning">In progress</Badge>;
    case 'SUBMITTED':
      return <Badge variant="info">Awaiting review</Badge>;
    case 'REVIEWED':
      return <Badge variant="success">Reviewed</Badge>;
    case 'LOCKED':
      return <Badge variant="neutral">Locked</Badge>;
  }
}

export default function AttendancePage() {
  const { accessToken, profile } = useAuth();
  const router = useRouter();
  const [sessions, setSessions] = useState<AttendanceSession[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [openingBacentaId, setOpeningBacentaId] = useState<string | null>(null);

  const bacentas = profile?.governor?.bacentas ?? (profile?.bacenta ? [profile.bacenta] : []);
  const sundayDate = currentSundayIso();

  useEffect(() => {
    if (!accessToken) return;
    attendanceApi
      .list(accessToken)
      .then(setSessions)
      .catch((err) => setError(err instanceof ApiError ? err.message : 'Could not load attendance sessions.'))
      .finally(() => setLoading(false));
  }, [accessToken]);

  async function handleOpen(bacentaId: string) {
    if (!accessToken) return;
    setOpeningBacentaId(bacentaId);
    setError(null);
    try {
      const session = await attendanceApi.openSession(accessToken, bacentaId, sundayDate);
      if (session.status === 'OPEN') {
        router.push(`/attendance/${session.id}/record`);
      } else {
        router.push(`/attendance/${session.id}/review`);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not open attendance session.');
    } finally {
      setOpeningBacentaId(null);
    }
  }

  function sessionFor(bacentaId: string) {
    return sessions.find((s) => s.bacentaId === bacentaId && s.sundayDate.slice(0, 10) === sundayDate);
  }

  return (
    <>
      <TopBar title="Attendance" />
      <main className="flex flex-col gap-3 p-4">
        <p className="text-sm text-text-secondary">
          Sunday {new Date(sundayDate).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })}
        </p>

        {loading && <LoadingState />}
        {error && <StateMessage tone="error" title="Something went wrong" description={error} />}

        {!loading && bacentas.length === 0 && (
          <StateMessage title="No Bacenta assigned" description="Contact your Super Admin to be assigned to a Bacenta." />
        )}

        {!loading &&
          bacentas.map((bacenta) => {
            const existing = sessionFor(bacenta.id);
            return (
              <Card key={bacenta.id} className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-semibold text-text-primary">{bacenta.name}</p>
                  <p className="text-xs text-text-secondary">{existing ? 'Session opened' : 'No attendance session has been opened yet.'}</p>
                </div>
                <div className="flex items-center gap-2">
                  {existing && statusBadge(existing.status)}
                  {existing ? (
                    <Button variant="outline" onClick={() => router.push(`/attendance/${existing.id}/${existing.status === 'OPEN' ? 'record' : 'review'}`)}>
                      {existing.status === 'OPEN' ? 'Continue' : 'View'}
                    </Button>
                  ) : (
                    <Button onClick={() => handleOpen(bacenta.id)} disabled={openingBacentaId === bacenta.id}>
                      {openingBacentaId === bacenta.id ? 'Opening…' : 'Open'}
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
      </main>
    </>
  );
}
