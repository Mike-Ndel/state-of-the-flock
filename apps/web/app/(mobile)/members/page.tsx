'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Search, Plus } from 'lucide-react';
import { TopBar } from '@/components/mobile/TopBar';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Avatar } from '@/components/ui/Avatar';
import { LoadingState, StateMessage } from '@/components/ui/StateMessage';
import { useAuth } from '@/lib/auth-context';
import { peopleApi, Person, ApiError } from '@/lib/api-client';

export default function MembersPage() {
  const { accessToken } = useAuth();
  const [people, setPeople] = useState<Person[] | null>(null);
  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!accessToken) return;
    setLoading(true);
    const handle = setTimeout(() => {
      peopleApi
        .list(accessToken, search || undefined)
        .then(setPeople)
        .catch((err) => setError(err instanceof ApiError ? err.message : 'Could not load members.'))
        .finally(() => setLoading(false));
    }, 250);
    return () => clearTimeout(handle);
  }, [accessToken, search]);

  return (
    <>
      <TopBar title="My Members" />
      <main className="flex flex-col gap-3 p-4">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-secondary" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search members…"
              className="min-h-[44px] w-full rounded-sm border border-border bg-white pl-9 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
            />
          </div>
          <Link href="/members/new" aria-label="Add member" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-pill bg-primary text-white">
            <Plus size={20} />
          </Link>
        </div>

        {loading && <LoadingState />}
        {error && <StateMessage tone="error" title="Couldn't load members" description={error} />}
        {!loading && !error && people && people.length === 0 && (
          <StateMessage title="No members found" description={search ? `No matches for "${search}".` : 'No members are assigned to your unit yet.'} />
        )}

        {!loading &&
          people?.map((person) => (
            <Link key={person.id} href={`/members/${person.id}`}>
              <Card className="flex items-center gap-3 !p-4">
                <Avatar name={person.fullName} />
                <div className="flex-1">
                  <p className="text-sm font-semibold text-text-primary">{person.fullName}</p>
                  <p className="text-xs text-text-secondary">{person.stfCode}{person.phone ? ` · ${person.phone}` : ''}</p>
                </div>
                {person.isFirstTimer && <Badge variant="warning">First Timer</Badge>}
              </Card>
            </Link>
          ))}
      </main>
    </>
  );
}
