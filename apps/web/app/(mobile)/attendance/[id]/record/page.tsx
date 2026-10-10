'use client';

import { useEffect, useState, useCallback, useMemo } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Check, X, Save, Send } from 'lucide-react';
import { TopBar } from '@/components/mobile/TopBar';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Avatar } from '@/components/ui/Avatar';
import { LoadingState, StateMessage } from '@/components/ui/StateMessage';
import { Card } from '@/components/ui/Card';
import { useAuth } from '@/lib/auth-context';
import { attendanceApi, peopleApi, AttendanceSession, Person, ApiError } from '@/lib/api-client';

type MarkState = 'present' | 'absent' | 'unmarked';

interface MemberMark {
  person: Person;
  state: MarkState;
}

export default function AttendanceRecordPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { accessToken } = useAuth();

  const [session, setSession] = useState<AttendanceSession | null>(null);
  const [members, setMembers] = useState<MemberMark[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  // Load session and member roster
  useEffect(() => {
    if (!accessToken || !id) return;

    let cancelled = false;

    async function load() {
      try {
        const sess = await attendanceApi.get(accessToken!, id);

        if (sess.status !== 'OPEN') {
          router.replace(`/attendance/${id}/review`);
          return;
        }

        setSession(sess);

        // Load full bacenta roster
        const roster = await peopleApi.list(accessToken!, undefined, sess.bacentaId);

        // Merge existing records with roster
        const existingByPersonId = new Map(
          (sess.records ?? []).map((r) => [r.personId, r.present]),
        );

        const merged: MemberMark[] = roster.map((person) => {
          const existing = existingByPersonId.get(person.id);
          return {
            person,
            state: existing === true ? 'present' : existing === false ? 'absent' : 'unmarked',
          };
        });

        // Sort: unmarked first, then by name
        merged.sort((a, b) => {
          if (a.state === 'unmarked' && b.state !== 'unmarked') return -1;
          if (a.state !== 'unmarked' && b.state === 'unmarked') return 1;
          return a.person.fullName.localeCompare(b.person.fullName);
        });

        if (!cancelled) setMembers(merged);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.message : 'Could not load attendance data.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => { cancelled = true; };
  }, [accessToken, id, router]);

  const toggleMark = useCallback((personId: string) => {
    setMembers((prev) =>
      prev.map((m) => {
        if (m.person.id !== personId) return m;
        const next: MarkState =
          m.state === 'unmarked' ? 'present' : m.state === 'present' ? 'absent' : 'present';
        return { ...m, state: next };
      }),
    );
    setSaveMessage(null);
  }, []);

  const counts = useMemo(() => {
    let present = 0;
    let absent = 0;
    let unmarked = 0;
    for (const m of members) {
      if (m.state === 'present') present++;
      else if (m.state === 'absent') absent++;
      else unmarked++;
    }
    return { present, absent, unmarked, total: members.length };
  }, [members]);

  // Build marks array from current state (only marked members)
  function getMarkedEntries() {
    return members
      .filter((m) => m.state !== 'unmarked')
      .map((m) => ({ personId: m.person.id, present: m.state === 'present' }));
  }

  async function handleSave() {
    if (!accessToken || !id) return;
    const marks = getMarkedEntries();
    if (marks.length === 0) {
      setSaveMessage('Mark at least one member before saving.');
      return;
    }
    setSaving(true);
    setSaveMessage(null);
    try {
      await attendanceApi.recordMarks(accessToken, id, marks);
      setSaveMessage('Progress saved.');
    } catch (err) {
      setSaveMessage(err instanceof ApiError ? err.message : 'Could not save. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  async function handleSubmit() {
    if (!accessToken || !id) return;

    if (counts.unmarked > 0) {
      setSaveMessage(`Mark all ${counts.unmarked} remaining member${counts.unmarked === 1 ? '' : 's'} before submitting.`);
      return;
    }

    const marks = getMarkedEntries();
    if (marks.length === 0) return;

    setSubmitting(true);
    setSaveMessage(null);
    try {
      await attendanceApi.recordMarks(accessToken, id, marks);
      await attendanceApi.submit(accessToken, id);
      router.push(`/attendance/${id}/confirmation`);
    } catch (err) {
      setSaveMessage(err instanceof ApiError ? err.message : 'Submission failed. Please try again.');
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <>
        <TopBar title="Record Attendance" />
        <main className="p-4"><LoadingState /></main>
      </>
    );
  }

  if (error) {
    return (
      <>
        <TopBar title="Record Attendance" />
        <main className="p-4">
          <StateMessage tone="error" title="Error" description={error} />
        </main>
      </>
    );
  }

  if (!session) return null;

  const sundayLabel = new Date(session.sundayDate).toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  });

  return (
    <>
      <TopBar title="Record Attendance" />
      <main className="flex flex-col gap-3 p-4 pb-48">
        {/* Session info */}
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-semibold text-text-primary">
              {session.bacenta?.name ?? 'Bacenta'}
            </p>
            <p className="text-xs text-text-secondary">{sundayLabel}</p>
          </div>
          <Badge variant="warning">In progress</Badge>
        </div>

        {/* Counts */}
        <div className="flex gap-2">
          <div className="flex-1 rounded-md border border-border bg-white px-3 py-2 text-center">
            <p className="text-lg font-bold text-success">{counts.present}</p>
            <p className="text-xs text-text-secondary">Present</p>
          </div>
          <div className="flex-1 rounded-md border border-border bg-white px-3 py-2 text-center">
            <p className="text-lg font-bold text-danger">{counts.absent}</p>
            <p className="text-xs text-text-secondary">Absent</p>
          </div>
          <div className="flex-1 rounded-md border border-border bg-white px-3 py-2 text-center">
            <p className="text-lg font-bold text-text-secondary">{counts.unmarked}</p>
            <p className="text-xs text-text-secondary">Unmarked</p>
          </div>
        </div>

        {/* Member list */}
        {members.length === 0 ? (
          <StateMessage title="No members" description="No members found in this bacenta." />
        ) : (
          <Card className="flex flex-col divide-y divide-border !p-0">
            {members.map((m) => (
              <button
                key={m.person.id}
                type="button"
                className="flex items-center gap-3 px-4 py-3 text-left"
                onClick={() => toggleMark(m.person.id)}
                disabled={saving || submitting}
              >
                <Avatar name={m.person.fullName} size={36} />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-text-primary truncate">
                    {m.person.fullName}
                  </p>
                  {m.person.isFirstTimer && (
                    <Badge variant="info">First Timer</Badge>
                  )}
                </div>
                <div className="shrink-0">
                  {m.state === 'present' && (
                    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-success/10" aria-label="Present">
                      <Check className="h-4 w-4 text-success" />
                    </span>
                  )}
                  {m.state === 'absent' && (
                    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-danger/10" aria-label="Absent">
                      <X className="h-4 w-4 text-danger" />
                    </span>
                  )}
                  {m.state === 'unmarked' && (
                    <span className="flex h-8 w-8 items-center justify-center rounded-full border border-border bg-white" aria-label="Unmarked">
                      <span className="h-2 w-2 rounded-full bg-border" />
                    </span>
                  )}
                </div>
              </button>
            ))}
          </Card>
        )}

        {/* Feedback message */}
        {saveMessage && (
          <p className={`text-sm text-center ${saveMessage.includes('saved') ? 'text-success' : 'text-danger'}`}>
            {saveMessage}
          </p>
        )}

        {/* Action buttons */}
        {members.length > 0 && (
          <div className="fixed bottom-16 left-0 right-0 border-t border-border bg-white px-4 py-3 flex gap-3">
            <Button
              variant="outline"
              fullWidth
              onClick={handleSave}
              disabled={saving || submitting}
            >
              <Save className="mr-2 h-4 w-4" />
              {saving ? 'Saving…' : 'Save Progress'}
            </Button>
            <Button
              fullWidth
              onClick={handleSubmit}
              disabled={saving || submitting || counts.unmarked > 0}
            >
              <Send className="mr-2 h-4 w-4" />
              {submitting ? 'Submitting…' : 'Submit'}
            </Button>
          </div>
        )}
      </main>
    </>
  );
}
