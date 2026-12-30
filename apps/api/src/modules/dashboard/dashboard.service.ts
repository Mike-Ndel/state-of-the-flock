import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { AuthenticatedUser } from '../../common/types/authenticated-user.type';
import { personWhereForScope, attendanceSessionWhereForScope, followUpWhereForScope } from '../../common/scope/scope.util';
import { AdminDashboardQueryDto } from './dto/admin-dashboard-query.dto';

const REPORTING_TIME_ZONE = 'Africa/Douala';
const CAMEROON_UTC_OFFSET_HOURS = 1;

interface AttendanceAggregateRow {
  bucket: string;
  areaName: string;
  serviceName: string;
  presentCount: number | bigint;
  absentCount: number | bigint;
}

interface RegistrationAggregateRow {
  month: string;
  count: number | bigint;
}

interface SessionWithRecords {
  id: string;
  status: string;
  records: { present: boolean }[];
}

function mostRecentSunday(): Date {
  const now = new Date();
  const day = now.getUTCDay();
  const diff = now.getUTCDate() - day;
  const sunday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), diff));
  return sunday;
}

@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService, private readonly auditService: AuditService) {}

  /**
   * Every number here is a real query against the current scope — nothing
   * is hardcoded or estimated. If a session hasn't been opened yet for the
   * current Sunday, presentCount/absentCount/submissionStatus reflect that
   * honestly (nulls / "NOT_OPENED") rather than showing a fabricated 0%.
   */
  async getSummaryForUser(user: AuthenticatedUser) {
    const personWhere = personWhereForScope(user.scope);
    const sundayDate = mostRecentSunday();

    const totalMembers = await this.prisma.person.count({ where: personWhere });
    const firstTimerCount = await this.prisma.person.count({ where: { ...personWhere, isFirstTimer: true } });

    const sessionWhere: any = { ...attendanceSessionWhereForScope(user.scope), sundayDate };
    const sessions: SessionWithRecords[] = await this.prisma.attendanceSession.findMany({
      where: sessionWhere,
      include: { records: true },
    });

    const presentCount = sessions.reduce((sum: number, s: SessionWithRecords) => sum + s.records.filter((r) => r.present).length, 0);
    const absentCount = sessions.reduce((sum: number, s: SessionWithRecords) => sum + s.records.filter((r) => !r.present).length, 0);

    let submissionStatus: 'NOT_OPENED' | 'OPEN' | 'SUBMITTED' | 'REVIEWED' | 'MIXED' = 'NOT_OPENED';
    if (sessions.length > 0) {
      const statuses = new Set(sessions.map((s: SessionWithRecords) => s.status));
      submissionStatus = statuses.size === 1 ? (Array.from(statuses)[0] as any) : 'MIXED';
    }

    const followUpWhere = followUpWhereForScope(user.scope);
    const pendingFollowUps = await this.prisma.followUp.count({ where: { ...followUpWhere, status: { in: ['OPEN', 'OVERDUE'] } } });

    // Overseer-specific: real per-Bacenta submission coverage for their
    // Area, computed from actual AttendanceSession rows — never estimated.
    let bacentaSubmissionSummary:
      | { totalBacentas: number; submittedOrReviewedBacentas: number; pendingSubmissionsCount: number }
      | undefined;

    if (user.scope.type === 'AREA') {
      const bacentaWhere = { governor: { areaId: user.scope.areaId } };
      const totalBacentas = await this.prisma.bacenta.count({ where: bacentaWhere });

      const distinctSubmittedBacentaIds = await this.prisma.attendanceSession.findMany({
        where: { AND: [sessionWhere, { status: { in: ['SUBMITTED', 'REVIEWED'] } }] },
        distinct: ['bacentaId'],
        select: { bacentaId: true },
      });

      const pendingSubmissionsCount = await this.prisma.attendanceSession.count({
        where: { AND: [sessionWhere, { status: 'SUBMITTED' }] },
      });

      bacentaSubmissionSummary = {
        totalBacentas,
        submittedOrReviewedBacentas: distinctSubmittedBacentaIds.length,
        pendingSubmissionsCount,
      };
    }

    return {
      sundayDate,
      totalMembers,
      firstTimerCount,
      presentCount,
      absentCount,
      attendancePercent: presentCount + absentCount > 0 ? Math.round((presentCount / (presentCount + absentCount)) * 100) : null,
      submissionStatus,
      pendingFollowUps,
      bacentaSubmissionSummary,
      openSessionIds: sessions.filter((s: SessionWithRecords) => s.status === 'OPEN').map((s) => s.id),
      submittedSessionIds: sessions.filter((s: SessionWithRecords) => s.status === 'SUBMITTED').map((s) => s.id),
    };
  }

  async getAdminSummary(user: AuthenticatedUser, query: AdminDashboardQueryDto = {}) {
    if (user.roleName !== 'SUPER_ADMIN' || user.scope.type !== 'ALL') {
      throw new ForbiddenException('The administration dashboard is restricted to Super Admin.');
    }

    const weekStart = query.weekStart ?? currentWeekStart();
    const weekStartDate = parseDateOnly(weekStart);
    if (weekStartDate.getUTCDay() !== 1) {
      throw new BadRequestException('weekStart must be a Monday in the Africa/Douala reporting timezone.');
    }
    const trend = query.trend ?? 'weekly';
    const weekEnd = addDays(weekStart, 7);
    const weekRange = { start: localMidnightUtc(weekStart), end: localMidnightUtc(weekEnd) };

    const selectedMonth = monthStart(weekStart);
    const registrationStartMonth = addMonths(selectedMonth, -5);
    const registrationEndMonth = addMonths(selectedMonth, 1);
    const registrationRange = {
      start: localMidnightUtc(registrationStartMonth),
      end: localMidnightUtc(registrationEndMonth),
    };

    const trendStart = trend === 'weekly'
      ? addDays(weekStart, -7 * 7)
      : addMonths(selectedMonth, -7);
    const trendEnd = trend === 'weekly' ? weekEnd : registrationEndMonth;
    const trendRange = { start: localMidnightUtc(trendStart), end: localMidnightUtc(trendEnd) };
    const now = new Date();
    const today = currentLocalDate(now);
    const tomorrow = addDays(today, 1);

    const [
      totalMembers,
      firstTimersRegistered,
      selectedAttendanceRows,
      trendAttendanceRows,
      registrationRows,
      sessions,
      needFollowUp,
      overdueVisits,
      upcomingCounselling,
      callRemindersToday,
      activityRows,
    ] = await Promise.all([
      this.prisma.person.count(),
      this.prisma.person.count({
        where: {
          isFirstTimer: true,
          createdAt: { gte: weekRange.start, lt: weekRange.end },
        },
      }),
      trend === 'weekly' ? Promise.resolve(null) : this.queryAttendanceAggregates(weekRange),
      this.queryTrendAggregates(trendRange, trend),
      this.queryRegistrations(registrationRange),
      this.prisma.attendanceSession.findMany({
        where: { sundayDate: { gte: weekRange.start, lt: weekRange.end } },
        select: {
          id: true,
          sundayDate: true,
          status: true,
          _count: { select: { records: true } },
          bacenta: {
            select: {
              id: true,
              name: true,
              governor: {
                select: {
                  displayName: true,
                  area: { select: { name: true } },
                  service: { select: { name: true } },
                },
              },
            },
          },
        },
        orderBy: [{ sundayDate: 'asc' }, { bacenta: { name: 'asc' } }],
      }),
      this.prisma.followUp.count({ where: { status: { in: ['OPEN', 'OVERDUE'] } } }),
      this.prisma.followUp.count({
        where: {
          type: 'HOME_VISIT',
          status: { in: ['OPEN', 'OVERDUE'] },
          dueDate: { lt: now },
        },
      }),
      this.prisma.followUp.count({
        where: {
          type: 'COUNSELING',
          status: 'OPEN',
          dueDate: { gte: localMidnightUtc(tomorrow) },
        },
      }),
      this.prisma.followUp.count({
        where: {
          type: 'PHONE_CALL',
          status: 'OPEN',
          dueDate: { gte: localMidnightUtc(today), lt: localMidnightUtc(tomorrow) },
        },
      }),
      this.auditService.listRecentDashboardActivity(user, 8),
    ]);

    const trendRows = trendAttendanceRows;
    const selectedRows = selectedAttendanceRows ?? trendRows.filter((row) => row.bucket === weekStart);
    const selectedPresent = selectedRows.reduce((sum, row) => sum + numberValue(row.presentCount), 0);
    const selectedAbsent = selectedRows.reduce((sum, row) => sum + numberValue(row.absentCount), 0);
    const selectedMarked = selectedPresent + selectedAbsent;

    const sessionsByStatus = { OPEN: 0, SUBMITTED: 0, REVIEWED: 0, LOCKED: 0, CANCELLED: 0 };
    const bacentaSubmissions = sessions.map((session) => {
      sessionsByStatus[session.status] += 1;
      return {
        id: session.id,
        sundayDate: dateOnly(session.sundayDate),
        status: session.status,
        markedCount: session._count.records,
        bacentaName: session.bacenta.name,
        governorName: session.bacenta.governor.displayName,
        areaName: session.bacenta.governor.area.name,
        serviceName: session.bacenta.governor.service.name,
      };
    });

    const areaDistribution = selectedRows.reduce((areas: Record<string, number>, row) => {
      areas[row.areaName] = (areas[row.areaName] ?? 0) + numberValue(row.presentCount);
      return areas;
    }, {});
    const serviceDistribution = selectedRows.reduce((services: Record<string, number>, row) => {
      services[row.serviceName] = (services[row.serviceName] ?? 0) + numberValue(row.presentCount);
      return services;
    }, {});

    const trendPoints = fillTrendPeriods(trendStart, trend, trendRows);
    const registrationPoints = fillRegistrationMonths(registrationStartMonth, registrationRows);
    const activity = activityRows.map((row) => ({
      action: row.action,
      description: describeActivity(row.action, row.entityType),
      entityId: row.entityId,
      createdAt: row.createdAt,
      actor: row.user?.email ?? row.user?.phone ?? 'System',
    }));

    return {
      reportingTimeZone: REPORTING_TIME_ZONE,
      period: { weekStart, weekEnd: addDays(weekStart, 6) },
      kpis: {
        totalMembers: numberValue(totalMembers),
        totalMembersNote: 'All stored Person records; the data model has no active-member flag.',
        attendancePresentRecords: selectedPresent,
        attendanceMarkedRecords: selectedMarked,
        firstTimersRegistered: numberValue(firstTimersRegistered),
        firstTimersNote: 'People marked first-time and created during this reporting week.',
        explicitlyAbsentRecords: selectedAbsent,
        growthPercentage: null,
        growthUnavailableReason: 'Historical membership snapshots and deactivation history are not stored.',
        pendingReports: sessionsByStatus.OPEN + sessionsByStatus.SUBMITTED,
        sessionCounts: sessionsByStatus,
        pendingReportsNote: 'Count of recorded OPEN and SUBMITTED sessions. Bacentas without a session are not assumed to owe a report.',
      },
      attendanceTrend: {
        granularity: trend,
        points: trendPoints,
        expectedSeriesAvailable: false,
        expectedSeriesUnavailableReason: 'Historical roster snapshots are not stored; current roster size is not used as a past expected count.',
      },
      areaDistribution: Object.entries(areaDistribution).map(([name, count]) => ({ name, presentCount: count, sharePercent: selectedPresent ? Math.round((count / selectedPresent) * 1000) / 10 : 0 })).sort((a, b) => b.presentCount - a.presentCount),
      serviceDistribution: Object.entries(serviceDistribution).map(([name, count]) => ({ name, presentCount: count })).sort((a, b) => b.presentCount - a.presentCount),
      monthlyRegistrations: registrationPoints,
      memberClassification: {
        available: false,
        reason: 'Classification rules and persisted classification results are not implemented.',
      },
      bacentaSubmissions,
      submissionNote: 'Marked counts are actual records. A historical eligible-roster denominator is unavailable; no missing Bacenta session is inferred as pending.',
      recentActivity: activity,
      followUps: { needFollowUp, overdueVisits, upcomingCounselling, callRemindersToday },
    };
  }

  private queryAttendanceAggregates(range: { start: Date; end: Date }) {
    return this.prisma.$queryRaw<AttendanceAggregateRow[]>`
      SELECT
        TO_CHAR(DATE_TRUNC('week', s."sundayDate"), 'YYYY-MM-DD') AS bucket,
        a.name AS "areaName",
        sv.name AS "serviceName",
        COUNT(*) FILTER (WHERE ar.present)::int AS "presentCount",
        COUNT(*) FILTER (WHERE NOT ar.present)::int AS "absentCount"
      FROM attendance_records ar
      INNER JOIN attendance_sessions s ON s.id = ar."sessionId"
      INNER JOIN bacentas b ON b.id = ar."bacentaId"
      INNER JOIN governors g ON g.id = b."governorId"
      INNER JOIN areas a ON a.id = g."areaId"
      INNER JOIN services sv ON sv.id = g."serviceId"
      WHERE s."sundayDate" >= ${range.start} AND s."sundayDate" < ${range.end}
      GROUP BY bucket, a.name, sv.name
    `;
  }

  private queryTrendAggregates(range: { start: Date; end: Date }, trend: 'weekly' | 'monthly') {
    if (trend === 'monthly') {
      return this.prisma.$queryRaw<AttendanceAggregateRow[]>`
        SELECT
          TO_CHAR(DATE_TRUNC('month', s."sundayDate"), 'YYYY-MM-DD') AS bucket,
          a.name AS "areaName",
          sv.name AS "serviceName",
          COUNT(*) FILTER (WHERE ar.present)::int AS "presentCount",
          COUNT(*) FILTER (WHERE NOT ar.present)::int AS "absentCount"
        FROM attendance_records ar
        INNER JOIN attendance_sessions s ON s.id = ar."sessionId"
        INNER JOIN bacentas b ON b.id = ar."bacentaId"
        INNER JOIN governors g ON g.id = b."governorId"
        INNER JOIN areas a ON a.id = g."areaId"
        INNER JOIN services sv ON sv.id = g."serviceId"
        WHERE s."sundayDate" >= ${range.start} AND s."sundayDate" < ${range.end}
        GROUP BY bucket, a.name, sv.name
      `;
    }
    return this.prisma.$queryRaw<AttendanceAggregateRow[]>`
      SELECT
        TO_CHAR(DATE_TRUNC('week', s."sundayDate"), 'YYYY-MM-DD') AS bucket,
        a.name AS "areaName",
        sv.name AS "serviceName",
        COUNT(*) FILTER (WHERE ar.present)::int AS "presentCount",
        COUNT(*) FILTER (WHERE NOT ar.present)::int AS "absentCount"
      FROM attendance_records ar
      INNER JOIN attendance_sessions s ON s.id = ar."sessionId"
      INNER JOIN bacentas b ON b.id = ar."bacentaId"
      INNER JOIN governors g ON g.id = b."governorId"
      INNER JOIN areas a ON a.id = g."areaId"
      INNER JOIN services sv ON sv.id = g."serviceId"
      WHERE s."sundayDate" >= ${range.start} AND s."sundayDate" < ${range.end}
      GROUP BY bucket, a.name, sv.name
    `;
  }

  private queryRegistrations(range: { start: Date; end: Date }) {
    return this.prisma.$queryRaw<RegistrationAggregateRow[]>`
      SELECT
        TO_CHAR(DATE_TRUNC('month', p."createdAt" + INTERVAL '1 hour'), 'YYYY-MM-DD') AS month,
        COUNT(*)::int AS count
      FROM people p
      WHERE p."createdAt" >= ${range.start} AND p."createdAt" < ${range.end}
      GROUP BY DATE_TRUNC('month', p."createdAt" + INTERVAL '1 hour')
      ORDER BY month ASC
    `;
  }
}

function currentLocalDate(now = new Date()): string {
  const values = new Intl.DateTimeFormat('en-CA', {
    timeZone: REPORTING_TIME_ZONE,
    year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const part = (type: string) => values.find((value) => value.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

function currentWeekStart(): string {
  return mondayOf(currentLocalDate());
}

function parseDateOnly(value: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new BadRequestException('weekStart must be a valid YYYY-MM-DD date.');
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new BadRequestException('weekStart must be a valid YYYY-MM-DD date.');
  }
  return parsed;
}

function mondayOf(value: string): string {
  const date = parseDateOnly(value);
  const day = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - day);
  return date.toISOString().slice(0, 10);
}

function addDays(value: string, amount: number): string {
  const date = parseDateOnly(value);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}

function monthStart(value: string): string {
  return `${value.slice(0, 7)}-01`;
}

function addMonths(value: string, amount: number): string {
  const date = parseDateOnly(monthStart(value));
  date.setUTCMonth(date.getUTCMonth() + amount);
  return date.toISOString().slice(0, 10);
}

function localMidnightUtc(value: string): Date {
  const date = parseDateOnly(value);
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), -CAMEROON_UTC_OFFSET_HOURS));
}

function dateOnly(value: Date | string): string {
  if (typeof value === 'string') return value.slice(0, 10);
  return value.toISOString().slice(0, 10);
}

function numberValue(value: number | bigint): number {
  return typeof value === 'bigint' ? Number(value) : value;
}

function fillTrendPeriods(start: string, trend: 'weekly' | 'monthly', rows: AttendanceAggregateRow[]) {
  const totals = rows.reduce((result: Record<string, { present: number; absent: number }>, row) => {
    const point = result[row.bucket] ?? { present: 0, absent: 0 };
    point.present += numberValue(row.presentCount);
    point.absent += numberValue(row.absentCount);
    result[row.bucket] = point;
    return result;
  }, {});
  return Array.from({ length: 8 }, (_, index) => {
    const bucket = trend === 'weekly' ? addDays(start, index * 7) : addMonths(start, index);
    const values = totals[bucket] ?? { present: 0, absent: 0 };
    return { periodStart: bucket, presentCount: values.present, absentCount: values.absent };
  });
}

function fillRegistrationMonths(start: string, rows: RegistrationAggregateRow[]) {
  const counts = new Map(rows.map((row) => [row.month, numberValue(row.count)]));
  return Array.from({ length: 6 }, (_, index) => {
    const month = addMonths(start, index);
    return { month, count: counts.get(month) ?? 0 };
  });
}

function describeActivity(action: string, entityType: string): string {
  const descriptions: Record<string, string> = {
    PERSON_CREATED: 'Member registered',
    PERSON_UPDATED: 'Member record updated',
    ATTENDANCE_SUBMITTED: 'Attendance submitted',
    ATTENDANCE_APPROVED: 'Attendance reviewed',
    ATTENDANCE_RETURNED: 'Attendance returned for correction',
    ATTENDANCE_CANCELLED: 'Attendance session cancelled',
    FOLLOW_UP_CREATED: 'Follow-up created',
    FOLLOW_UP_UPDATED: 'Follow-up updated',
    FOLLOW_UP_COMPLETED: 'Follow-up completed',
    USER_CREATED: 'User account created',
    USER_UPDATED: 'User account updated',
    USER_DEACTIVATED: 'User account deactivated',
    AREA_CREATED: 'Area created',
    SERVICE_CREATED: 'Service created',
    GOVERNOR_CREATED: 'Governor created',
    BACENTA_CREATED: 'Bacenta created',
    MIGRATION_IMPORT_COMPLETED: 'Migration batch imported',
    MIGRATION_IMPORT_PARTIAL: 'Migration batch partially imported',
    MIGRATION_IMPORT_FAILED: 'Migration batch import failed',
    MIGRATION_DRY_RUN_STARTED: 'Migration dry run started',
    MIGRATION_ITEM_RESOLVED: 'Migration item reviewed',
  };
  return descriptions[action] ?? `${entityType} activity recorded`;
}
