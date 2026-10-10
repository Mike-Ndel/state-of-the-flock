import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuthenticatedUser } from '../../common/types/authenticated-user.type';
import { personWhereForScope, attendanceSessionWhereForScope, followUpWhereForScope } from '../../common/scope/scope.util';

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
  constructor(private readonly prisma: PrismaService) {}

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
}
