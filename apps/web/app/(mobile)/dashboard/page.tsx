'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { TopBar } from '@/components/mobile/TopBar';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { LoadingState, StateMessage } from '@/components/ui/StateMessage';
import { useAuth } from '@/lib/auth-context';
import { dashboardApi, DashboardSummary, UserProfile, ApiError } from '@/lib/api-client';
import { Users, UserCheck, UserPlus, UserX, ClipboardList, ClipboardCheck, Clock, LucideIcon } from 'lucide-react';

function greeting() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

function statusBadge(status: DashboardSummary['submissionStatus']) {
  switch (status) {
    case 'NOT_OPENED':
      return <Badge variant="neutral">Not opened yet</Badge>;
    case 'OPEN':
      return <Badge variant="warning">In progress</Badge>;
    case 'SUBMITTED':
      return <Badge variant="info">Awaiting review</Badge>;
    case 'REVIEWED':
      return <Badge variant="success">Reviewed</Badge>;
    case 'MIXED':
      return <Badge variant="warning">Mixed status</Badge>;
  }
}

function StatCell({ icon: Icon, color, bg, value, label }: { icon: LucideIcon; color: string; bg: string; value: string | number; label: string }) {
  return (
    <div className="flex items-center gap-3">
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-pill" style={{ backgroundColor: bg }}>
        <Icon size={18} className={color} />
      </div>
      <div>
        <p className="text-lg font-bold leading-tight text-text-primary">{value}</p>
        <p className="text-xs leading-tight text-text-secondary">{label}</p>
      </div>
    </div>
  );
}

function GovernorLeaderDashboard({ summary }: { summary: DashboardSummary }) {
  const firstOpenOrSubmitted = summary.openSessionIds[0] ?? summary.submittedSessionIds[0];

  return (
    <>
      <Card>
        <div className="mb-3 flex items-center justify-between">
          <p className="text-sm font-semibold text-text-primary">This Week Overview</p>
          <p className="text-xs text-text-secondary">{new Date(summary.sundayDate).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</p>
        </div>
        <div className="grid grid-cols-2 gap-y-4">
          <StatCell icon={Users} color="text-primary" bg="#FDE8E9" value={summary.totalMembers} label="My Members" />
          <StatCell icon={UserCheck} color="text-success" bg="#DCFCE7" value={summary.presentCount} label={summary.attendancePercent !== null ? `Present (${summary.attendancePercent}%)` : 'Present'} />
          <StatCell icon={UserPlus} color="text-warning" bg="#FEF3C7" value={summary.firstTimerCount} label="First Timers" />
          <StatCell icon={UserX} color="text-danger" bg="#FDE8E9" value={summary.absentCount} label="Absentees" />
        </div>
      </Card>

      <Card className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ClipboardList size={18} className="text-primary" />
            <p className="text-sm font-semibold text-text-primary">Attendance Submission</p>
          </div>
          {statusBadge(summary.submissionStatus)}
        </div>
        <Link href={firstOpenOrSubmitted ? `/attendance/${firstOpenOrSubmitted}/record` : '/attendance'} className="flex min-h-[48px] items-center justify-center rounded-sm bg-primary text-sm font-semibold text-white">
          Record Attendance
        </Link>
      </Card>

      {summary.pendingFollowUps > 0 && (
        <Link href="/follow-ups">
          <Card className="flex items-center justify-between">
            <p className="text-sm font-medium text-text-primary">Pending Follow-Ups</p>
            <Badge variant="warning">{summary.pendingFollowUps}</Badge>
          </Card>
        </Link>
      )}
    </>
  );
}

function OverseerDashboard({ summary }: { summary: DashboardSummary }) {
  const groups = summary.bacentaSubmissionSummary;

  return (
    <>
      <Card>
        <div className="mb-3 flex items-center justify-between">
          <p className="text-sm font-semibold text-text-primary">Area Overview</p>
          <p className="text-xs text-text-secondary">{new Date(summary.sundayDate).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</p>
        </div>
        <div className="grid grid-cols-2 gap-y-4">
          <StatCell icon={Users} color="text-primary" bg="#FDE8E9" value={summary.totalMembers} label="Total Members" />
          <StatCell icon={UserCheck} color="text-success" bg="#DCFCE7" value={summary.attendancePercent !== null ? `${summary.attendancePercent}%` : '—'} label="Attendance" />
          {groups && (
            <>
              <StatCell icon={ClipboardCheck} color="text-info" bg="#DBEAFE" value={`${groups.submittedOrReviewedBacentas} / ${groups.totalBacentas}`} label="Groups Submitted" />
              <StatCell icon={Clock} color="text-warning" bg="#FEF3C7" value={groups.pendingSubmissionsCount} label="Pending Submissions" />
            </>
          )}
        </div>
      </Card>

      <Link href="/submissions" className="flex min-h-[48px] items-center justify-center rounded-sm bg-primary text-sm font-semibold text-white">
        Review Submissions
      </Link>

      {summary.pendingFollowUps > 0 && (
        <Link href="/follow-ups">
          <Card className="flex items-center justify-between">
            <p className="text-sm font-medium text-text-primary">Pending Follow-Ups</p>
            <Badge variant="warning">{summary.pendingFollowUps}</Badge>
          </Card>
        </Link>
      )}
    </>
  );
}

function contextLabelFor(profile: UserProfile | null) {
  if (!profile) return '';
  if (profile.governor) return `${profile.governor.displayName} · ${profile.governor.area.name}`;
  if (profile.bacenta) return `${profile.bacenta.name} · ${profile.bacenta.governor.displayName}`;
  if (profile.area) return `${profile.area.name} · Overseer`;
  return '';
}

export default function DashboardPage() {
  const { accessToken, profile } = useAuth();
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!accessToken) return;
    dashboardApi
      .getSummary(accessToken)
      .then(setSummary)
      .catch((err) => setError(err instanceof ApiError ? err.message : 'Could not load dashboard.'))
      .finally(() => setLoading(false));
  }, [accessToken]);

  return (
    <>
      <TopBar title="Dashboard" />
      <main className="flex flex-col gap-4 p-4">
        <div>
          <h2 className="text-xl font-semibold text-text-primary">
            {greeting()}, {profile?.governor?.displayName ?? profile?.email ?? 'there'} 👋
          </h2>
          {contextLabelFor(profile ?? null) && <p className="mt-0.5 text-sm text-text-secondary">{contextLabelFor(profile ?? null)}</p>}
        </div>

        {loading && <LoadingState label="Loading your dashboard…" />}
        {error && <StateMessage tone="error" title="Couldn't load your dashboard" description={error} />}

        {summary && profile?.roleName === 'OVERSEER' && <OverseerDashboard summary={summary} />}
        {summary && profile?.roleName !== 'OVERSEER' && <GovernorLeaderDashboard summary={summary} />}
      </main>
    </>
  );
}
