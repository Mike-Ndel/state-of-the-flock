'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { TopBar } from '@/components/mobile/TopBar';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { LoadingState, StateMessage } from '@/components/ui/StateMessage';
import { useAuth } from '@/lib/auth-context';
import { peopleApi, Person, ApiError } from '@/lib/api-client';

export default function MemberDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { accessToken } = useAuth();
  const [person, setPerson] = useState<Person | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!accessToken) return;
    peopleApi
      .get(accessToken, id)
      .then(setPerson)
      .catch((err) => setError(err instanceof ApiError ? (err.status === 403 ? 'You do not have permission to view this member.' : err.message) : 'Could not load this member.'))
      .finally(() => setLoading(false));
  }, [accessToken, id]);

  return (
    <>
      <TopBar title="Member" showBack />
      <main className="flex flex-col gap-3 p-4">
        {loading && <LoadingState />}
        {error && <StateMessage tone="error" title="Couldn't load member" description={error} />}

        {person && (
          <Card className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-text-primary">{person.fullName}</h2>
              {person.isFirstTimer && <Badge variant="warning">First Timer</Badge>}
            </div>
            <dl className="flex flex-col gap-2 text-sm">
              <div className="flex justify-between border-b border-border pb-2">
                <dt className="text-text-secondary">STF ID</dt>
                <dd className="font-medium text-text-primary">{person.stfCode}</dd>
              </div>
              <div className="flex justify-between border-b border-border pb-2">
                <dt className="text-text-secondary">Phone</dt>
                <dd className="font-medium text-text-primary">{person.phone ?? '—'}</dd>
              </div>
              {person.bacenta && (
                <>
                  <div className="flex justify-between border-b border-border pb-2">
                    <dt className="text-text-secondary">Bacenta</dt>
                    <dd className="font-medium text-text-primary">{person.bacenta.name}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-text-secondary">Governor</dt>
                    <dd className="font-medium text-text-primary">{person.bacenta.governor.displayName}</dd>
                  </div>
                </>
              )}
            </dl>
          </Card>
        )}
      </main>
    </>
  );
}
