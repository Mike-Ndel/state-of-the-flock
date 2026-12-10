'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Search } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { LoadingState, StateMessage } from '@/components/ui/StateMessage';
import { useAuth } from '@/lib/auth-context';
import { ApiError, Person, peopleApi } from '@/lib/api-client';

export default function AdminPeoplePage() {
  const { accessToken } = useAuth();
  const [people, setPeople] = useState<Person[] | null>(null);
  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    const saved = sessionStorage.getItem('stf_people_update');
    if (saved) {
      try { setSuccess(`${JSON.parse(saved).name} was updated.`); } catch { setSuccess('Person record updated.'); }
      sessionStorage.removeItem('stf_people_update');
    }
  }, []);

  useEffect(() => {
    if (!accessToken) return;
    let active = true;
    setLoading(true);
    setError(null);
    const timer = setTimeout(() => peopleApi.list(accessToken, search.trim() || undefined)
      .then((rows) => { if (active) setPeople(rows); })
      .catch((err) => { if (active) setError(err instanceof ApiError ? err.message : 'Could not load people.'); })
      .finally(() => { if (active) setLoading(false); }), 250);
    return () => { active = false; clearTimeout(timer); };
  }, [accessToken, search]);

  return <section className="flex flex-col gap-5">
    <div><p className="text-xs font-semibold uppercase tracking-widest text-primary">Directory</p><h1 className="mt-1 text-2xl font-bold text-text-primary">People</h1><p className="mt-1 text-sm text-text-secondary">Search people and correct their records.</p></div>
    {success && <p role="status" className="rounded-sm border border-green-200 bg-green-50 px-4 py-3 text-sm font-medium text-green-800">{success}</p>}
    <div className="relative max-w-xl"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-secondary" /><input aria-label="Search people" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name" className="min-h-11 w-full rounded-sm border border-border bg-white pl-9 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary" /></div>
    {loading && <LoadingState label="Loading people…" />}
    {error && <StateMessage tone="error" title="Could not load people" description={error} />}
    {!loading && !error && people?.length === 0 && <StateMessage title="No people found" description={search ? 'Try a different search.' : 'No people are available.'} />}
    {!loading && !error && people?.map((person) => <Link key={person.id} href={`/admin/people/${person.id}`}><Card className="flex items-center gap-3 !p-4 hover:border-primary"><div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary-soft text-sm font-semibold text-primary">{person.fullName.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase()}</div><div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold text-text-primary">{person.fullName}</p><p className="text-xs text-text-secondary">{person.stfCode}{person.phone ? ` · ${person.phone}` : ''}{person.bacenta ? ` · ${person.bacenta.name} (${person.bacenta.governor.displayName})` : ''}</p></div>{person.isFirstTimer && <Badge variant="warning">First Timer</Badge>}<span className="text-sm font-medium text-primary">View</span></Card></Link>)}
  </section>;
}
