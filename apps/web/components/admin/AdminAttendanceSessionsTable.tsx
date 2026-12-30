import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { AttendanceSession } from '@/lib/api-client';
import { Badge } from '@/components/ui/Badge';

function sessionBadge(status: AttendanceSession['status']) {
  switch (status) {
    case 'OPEN':
      return <Badge variant="warning">Open</Badge>;
    case 'SUBMITTED':
      return <Badge variant="info">Awaiting review</Badge>;
    case 'REVIEWED':
      return <Badge variant="success">Reviewed</Badge>;
    case 'LOCKED':
      return <Badge variant="neutral">Locked</Badge>;
    case 'CANCELLED':
      return <Badge variant="danger">Cancelled</Badge>;
  }
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(value));
}

function organizationLabel(session: AttendanceSession) {
  const governor = session.bacenta?.governor;
  return [
    governor?.area?.name,
    governor?.service?.name,
    governor?.displayName,
  ].filter(Boolean).join(' · ') || 'Organization details unavailable';
}

function actorLabel(actor: AttendanceSession['submittedBy'], fallbackId?: string | null) {
  return actor?.email ?? actor?.phone ?? (fallbackId ? `User ${fallbackId.slice(0, 8)}` : null);
}

export function AdminAttendanceSessionsTable({ sessions }: { sessions: AttendanceSession[] }) {
  if (!sessions.length) {
    return (
      <div className="rounded-[14px] border border-dashed border-[#D9D3CE] bg-white px-5 py-12 text-center">
        <p className="text-sm font-semibold text-text-primary">No attendance sessions found</p>
        <p className="mt-1 text-sm text-text-secondary">Adjust the selected date range or filters.</p>
      </div>
    );
  }

  return (
    <>
      <div className="space-y-3 sm:hidden">
        {sessions.map((session) => (
          <article key={session.id} className="rounded-[14px] border border-[#EBE7E4] bg-white p-4 shadow-[0_1px_2px_rgba(28,20,16,0.04)]">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-semibold text-text-primary">{session.bacenta?.name ?? 'Bacenta unavailable'}</p>
                <p className="mt-1 text-xs text-text-secondary">{organizationLabel(session)}</p>
                <p className="mt-2 text-xs text-text-secondary">{formatDate(session.sundayDate)}</p>
                {session.submittedAt && <p className="mt-1 text-[11px] text-text-secondary">Submitted {new Date(session.submittedAt).toLocaleString()} · {actorLabel(session.submittedBy, session.submittedById)}</p>}
                {session.reviewedAt && <p className="mt-1 text-[11px] text-text-secondary">Reviewed {new Date(session.reviewedAt).toLocaleString()} · {actorLabel(session.reviewedBy, session.reviewedById)}</p>}
              </div>
              {sessionBadge(session.status)}
            </div>
            <div className="mt-4 flex items-center justify-between border-t border-[#F0ECE9] pt-3 text-xs">
              <span><b className="text-success">{session.presentCount ?? 0}</b> present</span>
              <span><b className="text-danger">{session.absentCount ?? 0}</b> absent</span>
              <Link className="inline-flex items-center gap-1 font-semibold text-primary" href={`/admin/attendance-sessions/${session.id}`}>
                View <ArrowUpRight size={14} />
              </Link>
            </div>
          </article>
        ))}
      </div>

      <div className="hidden overflow-hidden rounded-[14px] border border-[#EBE7E4] bg-white shadow-[0_1px_2px_rgba(28,20,16,0.04)] sm:block">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-left text-sm">
            <thead className="border-b border-[#EBE7E4] bg-[#F8F6F4] text-[11px] uppercase tracking-wide text-text-secondary">
              <tr>
                <th className="px-4 py-3 font-semibold">Date</th>
                <th className="px-4 py-3 font-semibold">Bacenta / Organization</th>
                <th className="px-4 py-3 text-right font-semibold">Present</th>
                <th className="px-4 py-3 text-right font-semibold">Absent</th>
                <th className="px-4 py-3 text-right font-semibold">Marked</th>
                <th className="px-4 py-3 font-semibold">Lifecycle activity</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 text-right font-semibold">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0ECE9]">
              {sessions.map((session) => (
                <tr key={session.id} className="hover:bg-[#FCFBFA]">
                  <td className="whitespace-nowrap px-4 py-3.5 text-text-secondary">{formatDate(session.sundayDate)}</td>
                  <td className="px-4 py-3.5">
                    <p className="font-semibold text-text-primary">{session.bacenta?.name ?? 'Bacenta unavailable'}</p>
                    <p className="mt-0.5 text-xs text-text-secondary">{organizationLabel(session)}</p>
                  </td>
                  <td className="px-4 py-3.5 text-right font-semibold text-success">{session.presentCount ?? 0}</td>
                  <td className="px-4 py-3.5 text-right font-semibold text-danger">{session.absentCount ?? 0}</td>
                  <td className="px-4 py-3.5 text-right text-text-primary">{session.totalMarked ?? 0}</td>
                  <td className="px-4 py-3.5 text-xs text-text-secondary">
                    {session.submittedAt && <p>Submitted {new Date(session.submittedAt).toLocaleDateString()} · {actorLabel(session.submittedBy, session.submittedById)}</p>}
                    {session.reviewedAt && <p>Reviewed {new Date(session.reviewedAt).toLocaleDateString()} · {actorLabel(session.reviewedBy, session.reviewedById)}</p>}
                    {!session.submittedAt && !session.reviewedAt && '—'}
                  </td>
                  <td className="px-4 py-3.5">{sessionBadge(session.status)}</td>
                  <td className="px-4 py-3.5 text-right">
                    <Link className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:text-primary-dark" href={`/admin/attendance-sessions/${session.id}`}>
                      View details <ArrowUpRight size={14} />
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
