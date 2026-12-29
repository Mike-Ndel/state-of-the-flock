'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  AlertCircle,
  Building2,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock3,
  HeartHandshake,
  Home,
  LucideIcon,
  Phone,
  TrendingUp,
  UserPlus,
  UserRoundCheck,
  UserRoundX,
  Users,
} from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { AdminDashboardSummary, ApiError, dashboardApi } from '@/lib/api-client';
import { LoadingState } from '@/components/ui/StateMessage';

type Trend = AdminDashboardSummary['attendanceTrend']['granularity'];

const numberFormat = new Intl.NumberFormat();
const areaColors = ['#C1121F', '#E5717B', '#F0A3A9', '#D99855', '#7F9B8C', '#9B8EB6', '#6D91B3'];

function mondayOf(value: string): string {
  const date = new Date(`${value}T00:00:00.000Z`);
  const day = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - day);
  return date.toISOString().slice(0, 10);
}

function addDays(value: string, days: number): string {
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function currentWeekStart(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Douala',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const part = (type: string) => parts.find((value) => value.type === type)?.value ?? '';
  return mondayOf(`${part('year')}-${part('month')}-${part('day')}`);
}

function formatDay(value: string, options: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }): string {
  return new Intl.DateTimeFormat('en', { ...options, timeZone: 'UTC' }).format(new Date(`${value}T00:00:00.000Z`));
}

function weekLabel(start: string): string {
  return `${formatDay(start)} – ${formatDay(addDays(start, 6))}`;
}

function StatCard({
  icon: Icon,
  label,
  value,
  note,
  tint,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  note: string;
  tint: string;
}) {
  return (
    <article className="flex min-h-[148px] flex-col justify-between rounded-[14px] border border-[#EBE7E4] bg-white p-4 shadow-[0_1px_2px_rgba(28,20,16,0.04)] sm:p-[18px]">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[12px] font-semibold text-text-secondary">{label}</p>
          <p className="mt-2 text-[25px] font-semibold leading-none text-text-primary" style={{ fontFamily: 'Georgia, serif' }}>
            {value}
          </p>
        </div>
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px]" style={{ backgroundColor: tint }}>
          <Icon size={18} className="text-primary" aria-hidden="true" />
        </span>
      </div>
      <p className="mt-3 text-[11px] leading-relaxed text-text-secondary">{note}</p>
    </article>
  );
}

function Panel({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <section className={`rounded-[14px] border border-[#EBE7E4] bg-white p-4 shadow-[0_1px_2px_rgba(28,20,16,0.04)] sm:p-5 ${className}`}>{children}</section>;
}

function PanelHeading({ title, note, children }: { title: string; note?: string; children?: React.ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 className="text-[14.5px] font-bold text-text-primary">{title}</h2>
        {note && <p className="mt-0.5 text-[11.5px] text-text-secondary">{note}</p>}
      </div>
      {children}
    </div>
  );
}

function TrendChart({ points, granularity }: { points: AdminDashboardSummary['attendanceTrend']['points']; granularity: Trend }) {
  const width = 720;
  const height = 220;
  const left = 44;
  const right = 12;
  const top = 14;
  const bottom = 36;
  const max = Math.max(1, ...points.flatMap((point) => [point.presentCount, point.absentCount]));
  const step = (width - left - right) / Math.max(points.length - 1, 1);
  const y = (value: number) => height - bottom - (value / max) * (height - top - bottom);
  const line = (values: number[]) => values.map((value, index) => `${index === 0 ? 'M' : 'L'} ${left + index * step} ${y(value)}`).join(' ');
  const dateOptions: Intl.DateTimeFormatOptions = granularity === 'monthly' ? { month: 'short', year: '2-digit' } : { month: 'short', day: 'numeric' };

  return (
    <div>
      <div className="h-[220px] w-full overflow-hidden">
        <svg viewBox={`0 0 ${width} ${height}`} className="h-full w-full" role="img" aria-label={`${granularity} attendance trend for present and explicitly absent records`}>
          {[0, 1, 2, 3].map((lineIndex) => {
            const value = Math.round((max * lineIndex) / 3);
            const yPosition = y(value);
            return (
              <g key={lineIndex}>
                <line x1={left} x2={width - right} y1={yPosition} y2={yPosition} stroke="#EBE7E4" strokeDasharray="3 4" />
                <text x={left - 8} y={yPosition + 4} textAnchor="end" fill="#7A746F" fontSize="10">{numberFormat.format(value)}</text>
              </g>
            );
          })}
          <path d={line(points.map((point) => point.presentCount))} fill="none" stroke="#C1121F" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />
          <path d={line(points.map((point) => point.absentCount))} fill="none" stroke="#D99855" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
          {points.map((point, index) => (
            <g key={point.periodStart}>
              <circle cx={left + index * step} cy={y(point.presentCount)} r="3.5" fill="#C1121F" />
              <text x={left + index * step} y={height - 10} textAnchor="middle" fill="#7A746F" fontSize="9">
                {formatDay(point.periodStart, dateOptions)}
              </text>
            </g>
          ))}
        </svg>
      </div>
      <div className="mt-1 flex flex-wrap gap-4 text-[11px] text-text-secondary">
        <span className="inline-flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-[#C1121F]" />Present records</span>
        <span className="inline-flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-[#D99855]" />Explicitly absent</span>
      </div>
    </div>
  );
}

function AreaDistribution({ areas }: { areas: AdminDashboardSummary['areaDistribution'] }) {
  const total = areas.reduce((sum, area) => sum + area.presentCount, 0);
  if (!areas.length) return <p className="py-12 text-center text-sm text-text-secondary">No attendance records for this week.</p>;
  if (!total) return <p className="py-12 text-center text-sm text-text-secondary">No present marks were recorded this week.</p>;

  let offset = 0;
  const circumference = 2 * Math.PI * 68;
  const segments = areas.map((area, index) => {
    const length = (area.presentCount / total) * circumference;
    const segment = { ...area, color: areaColors[index % areaColors.length], length, offset };
    offset += length;
    return segment;
  });

  return (
    <div className="flex flex-col items-center gap-5 sm:flex-row sm:justify-center">
      <svg viewBox="0 0 170 170" className="h-[165px] w-[165px] shrink-0" role="img" aria-label="Attendance present records by area">
        <circle cx="85" cy="85" r="68" fill="none" stroke="#F5F5F5" strokeWidth="23" />
        {segments.map((segment) => (
          <circle
            key={segment.name}
            cx="85"
            cy="85"
            r="68"
            fill="none"
            stroke={segment.color}
            strokeWidth="23"
            strokeDasharray={`${segment.length} ${circumference - segment.length}`}
            strokeDashoffset={-segment.offset}
            transform="rotate(-90 85 85)"
          />
        ))}
        <text x="85" y="81" textAnchor="middle" fill="#1D1B1A" fontSize="22" fontWeight="700">{numberFormat.format(total)}</text>
        <text x="85" y="100" textAnchor="middle" fill="#7A746F" fontSize="10">present</text>
      </svg>
      <ul className="w-full space-y-2.5 sm:max-w-[220px]">
        {segments.map((area) => (
          <li key={area.name} className="flex items-center justify-between gap-3 text-[12px]">
            <span className="flex min-w-0 items-center gap-2 text-text-secondary">
              <i className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: area.color }} />
              <span className="truncate">{area.name}</span>
            </span>
            <span className="shrink-0 font-semibold text-text-primary">{area.sharePercent}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ServiceDistribution({ services }: { services: AdminDashboardSummary['serviceDistribution'] }) {
  const max = Math.max(1, ...services.map((service) => service.presentCount));
  if (!services.length) return <p className="py-8 text-center text-sm text-text-secondary">No attendance records for this week.</p>;

  return (
    <ul className="space-y-4">
      {services.map((service) => (
        <li key={service.name}>
          <div className="mb-1.5 flex justify-between gap-3 text-[12px]">
            <span className="truncate font-medium text-text-primary">{service.name}</span>
            <span className="shrink-0 text-text-secondary">{numberFormat.format(service.presentCount)}</span>
          </div>
          <div className="h-[7px] overflow-hidden rounded-full bg-[#F5F5F5]">
            <div className="h-full rounded-full bg-primary" style={{ width: `${(service.presentCount / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

function RegistrationChart({ registrations }: { registrations: AdminDashboardSummary['monthlyRegistrations'] }) {
  const width = 500;
  const height = 175;
  const padding = 28;
  const max = Math.max(1, ...registrations.map((month) => month.count));
  const slot = (width - padding * 2) / Math.max(registrations.length, 1);

  return (
    <div>
      <svg viewBox={`0 0 ${width} ${height}`} className="h-[175px] w-full" role="img" aria-label="Monthly member registrations">
        {[0, 1, 2, 3].map((index) => {
          const value = Math.round((max * index) / 3);
          const y = height - 27 - (value / max) * (height - 47);
          return (
            <g key={index}>
              <line x1={padding} x2={width - padding} y1={y} y2={y} stroke="#EBE7E4" strokeDasharray="3 4" />
              <text x={padding - 7} y={y + 3} textAnchor="end" fill="#7A746F" fontSize="9">{numberFormat.format(value)}</text>
            </g>
          );
        })}
        {registrations.map((month, index) => {
          const barHeight = (month.count / max) * (height - 47);
          return (
            <g key={month.month}>
              <rect x={padding + index * slot + slot * 0.25} y={height - 27 - barHeight} width={slot * 0.5} height={barHeight} rx="4" fill="#158244" opacity="0.82" />
              <text x={padding + index * slot + slot / 2} y={height - 9} textAnchor="middle" fill="#7A746F" fontSize="9">
                {formatDay(month.month, { month: 'short' })}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function statusStyle(status: AdminDashboardSummary['bacentaSubmissions'][number]['status']) {
  if (status === 'REVIEWED' || status === 'LOCKED') return 'bg-[#E9FBF0] text-[#158244]';
  if (status === 'SUBMITTED') return 'bg-[#E8F0FE] text-[#315EA8]';
  return 'bg-[#FEF6E7] text-[#B4740E]';
}

function ActivityTime({ value }: { value: string }) {
  return <time dateTime={value}>{new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))}</time>;
}

export default function AdminDashboardPage() {
  const { profile, accessToken } = useAuth();
  const [weekStart, setWeekStart] = useState(currentWeekStart);
  const [trend, setTrend] = useState<Trend>('weekly');
  const [summary, setSummary] = useState<AdminDashboardSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    if (!accessToken) {
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    setError(null);
    setSummary(null);
    dashboardApi.getAdminSummary(accessToken, { weekStart, trend })
      .then((result) => {
        if (active) setSummary(result);
      })
      .catch((cause) => {
        if (active) setError(cause instanceof ApiError ? cause.message : 'Could not load the administration dashboard.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [accessToken, weekStart, trend, retryKey]);

  if (!profile) return null;

  const greetingName = profile.email?.split('@')[0] || profile.phone || 'Admin';
  const nextWeekStart = addDays(weekStart, 7);
  const previousWeekStart = addDays(weekStart, -7);
  const onWeekDateChange = (value: string) => {
    if (value) setWeekStart(mondayOf(value));
  };

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-semibold tracking-tight text-text-primary" style={{ fontFamily: 'Georgia, serif' }}>
            Welcome back, {greetingName}
          </h1>
          <p className="mt-1 text-[13.5px] text-text-secondary">Here&apos;s how the flock is doing across all areas this week.</p>
          <p className="mt-1 text-[11px] text-text-secondary">Reporting timezone: Africa/Douala</p>
        </div>
        <div className="flex items-center gap-2 rounded-[10px] border border-[#E1DCD8] bg-white p-1.5">
          <button type="button" aria-label="Previous week" onClick={() => setWeekStart(previousWeekStart)} className="flex h-8 w-8 items-center justify-center rounded-md text-text-secondary hover:bg-[#F5F5F5]">
            <ChevronLeft size={17} />
          </button>
          <label className="relative flex min-w-[170px] items-center justify-center gap-2 px-1 text-[12px] font-semibold text-text-primary">
            <CalendarDays size={15} className="text-primary" aria-hidden="true" />
            <span>{weekLabel(weekStart)}</span>
            <input
              aria-label="Select week"
              type="date"
              value={weekStart}
              onChange={(event) => onWeekDateChange(event.target.value)}
              className="absolute inset-0 cursor-pointer opacity-0"
            />
          </label>
          <button type="button" aria-label="Next week" onClick={() => setWeekStart(nextWeekStart)} className="flex h-8 w-8 items-center justify-center rounded-md text-text-secondary hover:bg-[#F5F5F5]">
            <ChevronRight size={17} />
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="mb-4 flex items-start gap-2 rounded-[12px] border border-[#FBD8D9] bg-[#FDECEC] p-4 text-sm text-[#8C0D16]">
          <AlertCircle size={17} className="mt-0.5 shrink-0" />
          <div className="flex flex-1 flex-wrap items-center justify-between gap-3">
            <span>{error}</span>
            <button type="button" onClick={() => setRetryKey((value) => value + 1)} className="font-semibold underline underline-offset-2">Try again</button>
          </div>
        </div>
      )}
      {!summary && loading && <LoadingState label="Loading administration dashboard…" />}

      {summary && (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <StatCard icon={Users} label="Total Members" value={numberFormat.format(summary.kpis.totalMembers)} note={summary.kpis.totalMembersNote} tint="#FDECEC" />
            <StatCard icon={UserRoundCheck} label="Attendance This Week" value={numberFormat.format(summary.kpis.attendancePresentRecords)} note={`${numberFormat.format(summary.kpis.attendanceMarkedRecords)} attendance records marked`} tint="#E9FBF0" />
            <StatCard icon={UserPlus} label="First Timers" value={numberFormat.format(summary.kpis.firstTimersRegistered)} note={summary.kpis.firstTimersNote} tint="#FEF6E7" />
            <StatCard icon={UserRoundX} label="Explicitly Absent" value={numberFormat.format(summary.kpis.explicitlyAbsentRecords)} note="Absent marks only; unrecorded people are not counted." tint="#FDECEC" />
            <StatCard icon={TrendingUp} label="Member Growth" value={summary.kpis.growthPercentage === null ? '—' : `${summary.kpis.growthPercentage}%`} note={summary.kpis.growthUnavailableReason} tint="#E9FBF0" />
            <StatCard icon={ClipboardList} label="Pending Reports" value={numberFormat.format(summary.kpis.pendingReports)} note={summary.kpis.pendingReportsNote} tint="#F5F5F5" />
          </div>

          <div className="mb-4 grid gap-4 xl:grid-cols-[1.55fr_1fr]">
            <Panel>
              <PanelHeading title="Attendance Trend" note="Recorded present and absent marks across the last 8 periods">
                <div role="tablist" aria-label="Attendance trend period" className="flex rounded-lg bg-[#F5F5F5] p-[3px] text-[11.5px] font-semibold">
                  {(['weekly', 'monthly'] as const).map((value) => (
                    <button
                      key={value}
                      type="button"
                      role="tab"
                      aria-selected={trend === value}
                      onClick={() => setTrend(value)}
                      className={`rounded-md px-3 py-1.5 capitalize ${trend === value ? 'bg-white text-text-primary shadow-sm' : 'text-text-secondary'}`}
                    >
                      {value}
                    </button>
                  ))}
                </div>
              </PanelHeading>
              <TrendChart points={summary.attendanceTrend.points} granularity={summary.attendanceTrend.granularity} />
              <p className="mt-3 flex items-start gap-1.5 text-[11px] leading-relaxed text-text-secondary">
                <AlertCircle size={13} className="mt-0.5 shrink-0" />
                Expected attendance is unavailable because historical roster snapshots are not stored.
              </p>
            </Panel>
            <Panel>
              <PanelHeading title="Attendance by Area" note="Share of present marks this week" />
              <AreaDistribution areas={summary.areaDistribution} />
            </Panel>
          </div>

          <div className="mb-4 grid gap-4 lg:grid-cols-3">
            <Panel>
              <PanelHeading title="Monthly Registrations" note="New person records; not net membership growth" />
              <RegistrationChart registrations={summary.monthlyRegistrations} />
            </Panel>
            <Panel>
              <PanelHeading title="Attendance by Service" note="Present marks this week" />
              <ServiceDistribution services={summary.serviceDistribution} />
            </Panel>
            <Panel>
              <PanelHeading title="Member Classification" note="All members" />
              <div className="flex min-h-[168px] flex-col items-center justify-center rounded-[10px] bg-[#FBFAF9] px-4 text-center">
                <Building2 size={22} className="mb-2 text-text-secondary" />
                <p className="text-[12px] font-semibold text-text-primary">Classification data unavailable</p>
                <p className="mt-1 max-w-[250px] text-[11px] leading-relaxed text-text-secondary">{summary.memberClassification.reason}</p>
              </div>
            </Panel>
          </div>

          <div className="mb-4 grid gap-4 xl:grid-cols-[1.45fr_1fr]">
            <Panel>
              <PanelHeading title="Bacenta Submission Status" note={summary.submissionNote}>
                <span className="rounded-full bg-[#FEF6E7] px-2.5 py-1 text-[10.5px] font-bold text-[#B4740E]">
                  {summary.kpis.pendingReports} pending
                </span>
              </PanelHeading>
              {summary.bacentaSubmissions.length ? (
                <div className="max-h-[390px] overflow-auto">
                  <table className="w-full min-w-[540px] text-left text-[12px]">
                    <thead className="sticky top-0 bg-white text-[10px] uppercase tracking-wide text-text-secondary">
                      <tr>
                        <th className="border-b border-[#EBE7E4] px-2 py-2 font-semibold">Bacenta</th>
                        <th className="border-b border-[#EBE7E4] px-2 py-2 font-semibold">Area · Service</th>
                        <th className="border-b border-[#EBE7E4] px-2 py-2 font-semibold">Marked</th>
                        <th className="border-b border-[#EBE7E4] px-2 py-2 font-semibold">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {summary.bacentaSubmissions.map((submission) => (
                        <tr key={submission.id} className="border-b border-[#EBE7E4] last:border-0">
                          <td className="px-2 py-3">
                            <span className="block font-semibold text-text-primary">{submission.bacentaName}</span>
                            <span className="text-[10.5px] text-text-secondary">{submission.governorName}</span>
                          </td>
                          <td className="px-2 py-3 text-text-secondary">{submission.areaName} · {submission.serviceName}</td>
                          <td className="px-2 py-3 font-semibold text-text-primary">{numberFormat.format(submission.markedCount)}</td>
                          <td className="px-2 py-3">
                            <span className={`rounded-full px-2 py-1 text-[10px] font-bold ${statusStyle(submission.status)}`}>{submission.status}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="rounded-[10px] bg-[#FBFAF9] px-4 py-8 text-center text-[12px] text-text-secondary">No attendance sessions were opened for this week.</p>
              )}
            </Panel>

            <Panel>
              <PanelHeading title="Recent Activity" note="Recent recorded system activity" />
              {summary.recentActivity.length ? (
                <ol className="divide-y divide-[#EBE7E4]">
                  {summary.recentActivity.map((item, index) => (
                    <li key={`${item.entityId}-${item.action}-${item.createdAt}`} className="flex gap-3 py-3 first:pt-0 last:pb-0">
                      <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] ${index === 0 ? 'bg-[#FDECEC] text-primary' : 'bg-[#F5F5F5] text-text-secondary'}`}>
                        <Activity size={15} />
                      </span>
                      <div className="min-w-0">
                        <p className="text-[12px] font-semibold text-text-primary">{item.description}</p>
                        <p className="mt-0.5 truncate text-[10.5px] text-text-secondary">{item.actor} · <ActivityTime value={item.createdAt} /></p>
                      </div>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="rounded-[10px] bg-[#FBFAF9] px-4 py-8 text-center text-[12px] text-text-secondary">No recent activity is available.</p>
              )}
            </Panel>
          </div>

          <div className="mb-2 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-[15.5px] font-bold text-text-primary">Follow-Up Snapshot</h2>
              <p className="mt-0.5 text-[11px] text-text-secondary">Current open follow-up workload</p>
            </div>
            {loading && <span className="text-[11px] text-text-secondary">Updating…</span>}
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <FollowUpCard icon={HeartHandshake} value={summary.followUps.needFollowUp} label="Need follow-up" tag="Open or overdue tasks" tone="red" />
            <FollowUpCard icon={Home} value={summary.followUps.overdueVisits} label="Overdue visits" tag="Past due" tone="amber" />
            <FollowUpCard icon={CheckCircle2} value={summary.followUps.upcomingCounselling} label="Upcoming counselling" tag="Scheduled from tomorrow" tone="green" />
            <FollowUpCard icon={Phone} value={summary.followUps.callRemindersToday} label="Call reminders today" tag="Due today" tone="gray" />
          </div>

        </>
      )}

      {!summary && !loading && !error && (
        <div className="mt-5 flex items-center gap-2 rounded-[12px] border border-[#EBE7E4] bg-white p-4 text-sm text-text-secondary">
          <Clock3 size={16} />
          No dashboard data is available for this period.
        </div>
      )}

      <div className="mb-3 mt-8">
        <h2 className="text-[14.5px] font-bold text-text-primary">Admin Sections</h2>
        <p className="mt-0.5 text-[12px] text-text-secondary">Open an administration area to manage the platform.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {[
          { label: 'User Management', href: '/admin/users', description: 'Manage user accounts and role access.' },
          { label: 'Organization Structure', href: '/admin/organization', description: 'View areas, services, governors, and bacentas.' },
          { label: 'Audit Logs', href: '/admin/audit-logs', description: 'Review recorded system activity.' },
          { label: 'Data Migration', href: '/admin/migration', description: 'Review migration batches and imports.' },
        ].map((section) => (
          <Link key={section.href} href={section.href} className="group rounded-[14px] border border-[#EBE7E4] bg-white p-4 shadow-[0_1px_2px_rgba(28,20,16,0.04)] transition hover:border-[#E1DCD8] hover:shadow-[0_6px_20px_-6px_rgba(28,20,16,0.12)]">
            <span className="text-[13px] font-semibold text-text-primary group-hover:text-primary">{section.label}</span>
            <span className="mt-1 block text-[11.5px] text-text-secondary">{section.description}</span>
          </Link>
        ))}
      </div>
    </div>
  );
}

function FollowUpCard({
  icon: Icon,
  value,
  label,
  tag,
  tone,
}: {
  icon: LucideIcon;
  value: number;
  label: string;
  tag: string;
  tone: 'red' | 'amber' | 'green' | 'gray';
}) {
  const tagStyles = {
    red: 'bg-[#FDECEC] text-[#8C0D16]',
    amber: 'bg-[#FEF6E7] text-[#B4740E]',
    green: 'bg-[#E9FBF0] text-[#158244]',
    gray: 'bg-[#F5F5F5] text-text-secondary',
  };
  return (
    <article className="rounded-[14px] border border-[#EBE7E4] bg-white p-4 shadow-[0_1px_2px_rgba(28,20,16,0.04)]">
      <div className="flex items-center justify-between">
        <p className="text-[28px] font-semibold leading-none text-text-primary" style={{ fontFamily: 'Georgia, serif' }}>{numberFormat.format(value)}</p>
        <Icon size={18} className="text-text-secondary" />
      </div>
      <p className="mt-2 text-[12px] font-semibold text-text-secondary">{label}</p>
      <span className={`mt-3 inline-flex rounded-full px-2 py-1 text-[10.5px] font-bold ${tagStyles[tone]}`}>{tag}</span>
    </article>
  );
}
