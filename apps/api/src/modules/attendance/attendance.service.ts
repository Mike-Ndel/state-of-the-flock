import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { OpenSessionDto } from './dto/open-session.dto';
import { RecordAttendanceDto } from './dto/record-attendance.dto';
import { ReviewSessionDto } from './dto/review-session.dto';
import { AdminAttendanceDirectoryQueryDto } from './dto/admin-attendance-directory-query.dto';
import { CancelSessionDto } from './dto/cancel-session.dto';
import { AuthenticatedUser } from '../../common/types/authenticated-user.type';
import { assertInScope, attendanceSessionWhereForScope } from '../../common/scope/scope.util';
import { PaginatedResult } from '../../common/types/paginated-result.type';
import { cancelLockedOpenAttendanceSession, normalizedCancellationReason } from './attendance-session-cancellation';
import { Prisma } from '@prisma/client';

const ADMIN_DIRECTORY_INCLUDE = {
  bacenta: {
    include: {
      governor: {
        include: { area: true, service: true },
      },
    },
  },
  records: { select: { present: true } },
} satisfies Prisma.AttendanceSessionInclude;

type AdminDirectorySession = Prisma.AttendanceSessionGetPayload<{ include: typeof ADMIN_DIRECTORY_INCLUDE }>;
type AdminDirectoryRow = Omit<AdminDirectorySession, 'records'> & {
  presentCount: number;
  absentCount: number;
  totalMarked: number;
  submittedBy: { id: string; email: string | null; phone: string | null } | null;
  reviewedBy: { id: string; email: string | null; phone: string | null } | null;
};

@Injectable()
export class AttendanceService {
  constructor(private readonly prisma: PrismaService) {}

  private assertSuperAdmin(actor: AuthenticatedUser): void {
    if (actor.roleName !== 'SUPER_ADMIN' || actor.scope.type !== 'ALL') {
      throw new ForbiddenException('Only Super Admins can access the attendance administration directory.');
    }
  }

  private adminDirectoryWhere(query: AdminAttendanceDirectoryQueryDto): Prisma.AttendanceSessionWhereInput {
    const conditions: Prisma.AttendanceSessionWhereInput[] = [];
    if (query.status) conditions.push({ status: query.status });
    if (query.bacentaId) conditions.push({ bacentaId: query.bacentaId });
    if (query.governorId) conditions.push({ bacenta: { governorId: query.governorId } });
    if (query.areaId) conditions.push({ bacenta: { governor: { areaId: query.areaId } } });
    if (query.serviceId) conditions.push({ bacenta: { governor: { serviceId: query.serviceId } } });
    if (query.search?.trim()) {
      const search = query.search.trim();
      conditions.push({
        bacenta: {
          OR: [
            { name: { contains: search, mode: 'insensitive' } },
            { governor: { displayName: { contains: search, mode: 'insensitive' } } },
            { governor: { area: { name: { contains: search, mode: 'insensitive' } } } },
            { governor: { service: { name: { contains: search, mode: 'insensitive' } } } },
          ],
        },
      });
    }
    if (query.dateFrom || query.dateTo) {
      if (!query.dateFrom || !query.dateTo) {
        throw new BadRequestException('Both dateFrom and dateTo are required when filtering attendance dates.');
      }
      const from = new Date(query.dateFrom);
      const to = new Date(query.dateTo);
      to.setUTCHours(23, 59, 59, 999);
      if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from > to) {
        throw new BadRequestException('The attendance date range is invalid.');
      }
      conditions.push({ sundayDate: { gte: from, lte: to } });
    }
    return conditions.length ? { AND: conditions } : {};
  }

  /**
   * Serialize writes and state transitions for one session. PostgreSQL keeps
   * this row lock until the surrounding transaction commits or rolls back.
   */
  private async findLockedSessionForUser(tx: any, sessionId: string, actor: AuthenticatedUser) {
    const [locator] = await tx.$queryRaw<Array<{ bacentaId: string }>>`
      SELECT "bacentaId" FROM attendance_sessions WHERE id = ${sessionId}
    `;
    if (!locator) throw new NotFoundException(`Attendance session ${sessionId} does not exist.`);

    // All session writes acquire locks in Bacenta -> AttendanceSession order.
    // Bacenta closure uses the same order before transitioning any OPEN sessions.
    await tx.$queryRaw`SELECT id FROM bacentas WHERE id = ${locator.bacentaId} FOR SHARE`;
    await tx.$queryRaw`SELECT id FROM attendance_sessions WHERE id = ${sessionId} FOR UPDATE`;

    const session = await tx.attendanceSession.findUnique({
      where: { id: sessionId },
      include: { bacenta: { include: { governor: true } } },
    });
    if (!session) throw new NotFoundException(`Attendance session ${sessionId} does not exist.`);

    assertInScope(actor.scope, { bacentaId: session.bacentaId, governorId: session.bacenta.governorId, areaId: session.bacenta.governor.areaId });

    return session;
  }

  async openSession(dto: OpenSessionDto, actor: AuthenticatedUser) {
    return this.prisma.$transaction(async (tx: any) => {
      await tx.$queryRaw`SELECT id FROM bacentas WHERE id = ${dto.bacentaId} FOR SHARE`;
      const bacenta = await tx.bacenta.findUnique({
        where: { id: dto.bacentaId },
        include: { governor: { include: { area: true, service: true } } },
      });
      if (!bacenta) throw new NotFoundException(`Bacenta ${dto.bacentaId} does not exist.`);

      assertInScope(actor.scope, { bacentaId: bacenta.id, governorId: bacenta.governorId, areaId: bacenta.governor.areaId });
      if (!bacenta.isActive || !bacenta.governor.isActive || !bacenta.governor.area.isActive || !bacenta.governor.service.isActive) {
        throw new ConflictException('An attendance session cannot be opened for an inactive organization.');
      }

      const sundayDate = new Date(dto.sundayDate);

      // The compound unique key makes this safe under concurrent opens too. The
      // empty update preserves existing workflow state on retries.
      const session = await tx.attendanceSession.upsert({
        where: { bacentaId_sundayDate: { bacentaId: dto.bacentaId, sundayDate } },
        create: { bacentaId: dto.bacentaId, sundayDate, status: 'OPEN' },
        update: {},
      });
      if (session.status === 'CANCELLED') {
        throw new ConflictException('This attendance session was cancelled and cannot be reopened.');
      }
      return session;
    });
  }

  async cancelSession(sessionId: string, dto: CancelSessionDto, actor: AuthenticatedUser) {
    const reason = normalizedCancellationReason(dto.reason);
    return this.prisma.$transaction(async (tx: any) => {
      const session = await this.findLockedSessionForUser(tx, sessionId, actor);
      return cancelLockedOpenAttendanceSession(tx, session, actor.userId, reason);
    });
  }

  async findSessionForUser(sessionId: string, actor: AuthenticatedUser) {
    const session = await this.prisma.attendanceSession.findUnique({
      where: { id: sessionId },
      include: {
        bacenta: { include: { governor: { include: { area: true, service: true } } } },
        records: { include: { person: true } },
      },
    });
    if (!session) throw new NotFoundException(`Attendance session ${sessionId} does not exist.`);

    assertInScope(actor.scope, { bacentaId: session.bacentaId, governorId: session.bacenta.governorId, areaId: session.bacenta.governor.areaId });

    const actorIds = [...new Set([session.submittedById, session.reviewedById, session.cancelledById].filter((id): id is string => Boolean(id)))];
    const isSuperAdmin = actor.roleName === 'SUPER_ADMIN' && actor.scope.type === 'ALL';
    const users = isSuperAdmin && actorIds.length
      ? await this.prisma.user.findMany({
          where: { id: { in: actorIds } },
          select: { id: true, email: true, phone: true },
        })
      : [];
    return {
      ...session,
      submittedBy: users.find((user) => user.id === session.submittedById) ?? null,
      reviewedBy: users.find((user) => user.id === session.reviewedById) ?? null,
      cancelledBy: users.find((user) => user.id === session.cancelledById) ?? null,
    };
  }

  async listSessionsForUser(
    actor: AuthenticatedUser,
    filters: { status?: string; areaId?: string; governorId?: string; bacentaId?: string; dateFrom?: string; dateTo?: string } = {},
  ) {
    const conditions: any[] = [attendanceSessionWhereForScope(actor.scope)];
    if (filters.status) conditions.push({ status: filters.status });
    if (filters.bacentaId) conditions.push({ bacentaId: filters.bacentaId });
    if (filters.governorId) conditions.push({ bacenta: { governorId: filters.governorId } });
    if (filters.areaId) conditions.push({ bacenta: { governor: { areaId: filters.areaId } } });
    if (filters.dateFrom || filters.dateTo) {
      const dateCond: any = {};
      if (filters.dateFrom) dateCond.gte = new Date(filters.dateFrom);
      if (filters.dateTo) dateCond.lte = new Date(filters.dateTo);
      conditions.push({ sundayDate: dateCond });
    }

    const sessions = await this.prisma.attendanceSession.findMany({
      where: { AND: conditions },
      include: { bacenta: { include: { governor: { include: { area: true } } } }, records: { select: { present: true } } },
      orderBy: { sundayDate: 'desc' },
    });

    return sessions.map((s: { records: { present: boolean }[] } & Record<string, unknown>) => {
      const { records, ...rest } = s;
      return {
        ...rest,
        presentCount: records.filter((r) => r.present).length,
        absentCount: records.filter((r) => !r.present).length,
        totalMarked: records.length,
      };
    });
  }

  async findAdminDirectory(
    actor: AuthenticatedUser,
    query: AdminAttendanceDirectoryQueryDto,
  ): Promise<PaginatedResult<AdminDirectoryRow>> {
    this.assertSuperAdmin(actor);
    const where = this.adminDirectoryWhere(query);
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const orderBy = query.sort === 'OLDEST' ? 'asc' : 'desc';
    const [total, sessions] = await Promise.all([
      this.prisma.attendanceSession.count({ where }),
      this.prisma.attendanceSession.findMany({
        where,
        include: ADMIN_DIRECTORY_INCLUDE,
        orderBy: [{ sundayDate: orderBy }, { id: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    const actorIds = [...new Set(sessions.flatMap((session) => [session.submittedById, session.reviewedById, session.cancelledById]).filter((id): id is string => Boolean(id)))];
    const actors = actorIds.length
      ? await this.prisma.user.findMany({
          where: { id: { in: actorIds } },
          select: { id: true, email: true, phone: true },
        })
      : [];
    const items = sessions.map((session) => {
      const { records, ...rest } = session;
      return {
        ...rest,
        presentCount: records.filter((record) => record.present).length,
        absentCount: records.filter((record) => !record.present).length,
        totalMarked: records.length,
        submittedBy: actors.find((user) => user.id === session.submittedById) ?? null,
        reviewedBy: actors.find((user) => user.id === session.reviewedById) ?? null,
        cancelledBy: actors.find((user) => user.id === session.cancelledById) ?? null,
      };
    });
    return { items, total, page, pageSize, totalPages: Math.ceil(total / pageSize) };
  }

  async adminDirectorySummary(actor: AuthenticatedUser, query: AdminAttendanceDirectoryQueryDto) {
    this.assertSuperAdmin(actor);
    const where = this.adminDirectoryWhere(query);
    const [sessionsByStatus, recordsByStatus] = await Promise.all([
      this.prisma.attendanceSession.groupBy({
        by: ['status'],
        where,
        _count: { _all: true },
      }),
      this.prisma.attendanceRecord.groupBy({
        by: ['present'],
        where: { session: { is: where } },
        _count: { _all: true },
      }),
    ]);

    const statusCounts = Object.fromEntries(
      sessionsByStatus.map((row) => [row.status, row._count._all]),
    ) as Record<string, number>;
    const presentCount = recordsByStatus.find((row) => row.present)?._count._all ?? 0;
    const absentCount = recordsByStatus.find((row) => !row.present)?._count._all ?? 0;
    const totalMarked = presentCount + absentCount;
    return {
      totalSessions: sessionsByStatus.reduce((count, row) => count + row._count._all, 0),
      openSessions: statusCounts.OPEN ?? 0,
      awaitingReview: statusCounts.SUBMITTED ?? 0,
      reviewedSessions: statusCounts.REVIEWED ?? 0,
      cancelledSessions: statusCounts.CANCELLED ?? 0,
      presentCount,
      absentCount,
      totalMarked,
      attendanceRate: totalMarked ? Math.round((presentCount / totalMarked) * 1000) / 10 : 0,
    };
  }

  async recordAttendance(sessionId: string, dto: RecordAttendanceDto, actor: AuthenticatedUser) {
    return this.prisma.$transaction(async (tx: any) => {
      const session = await this.findLockedSessionForUser(tx, sessionId, actor);
      if (session.status !== 'OPEN') {
        throw new ConflictException(`Attendance session is ${session.status} and can no longer be edited.`);
      }

      const personIds = dto.marks.map((m) => m.personId);
      const people = await tx.person.findMany({ where: { id: { in: personIds } } });
      const invalid = people.filter((p: { bacentaId: string }) => p.bacentaId !== session.bacentaId);
      if (invalid.length > 0 || people.length !== personIds.length) {
        throw new BadRequestException("One or more people do not belong to this attendance session's Bacenta.");
      }

      const results = [];
      for (const mark of dto.marks) {
        results.push(await tx.attendanceRecord.upsert({
          where: { sessionId_personId: { sessionId, personId: mark.personId } },
          create: { sessionId, personId: mark.personId, bacentaId: session.bacentaId, present: mark.present },
          update: { present: mark.present },
        }));
      }

      return results;
    });
  }

  async submitSession(sessionId: string, actor: AuthenticatedUser) {
    return this.prisma.$transaction(async (tx: any) => {
      const session = await this.findLockedSessionForUser(tx, sessionId, actor);
      if (session.status !== 'OPEN') {
        throw new ConflictException(`Attendance session is already ${session.status}; it cannot be submitted again.`);
      }

      const roster = await tx.person.findMany({
        where: { bacentaId: session.bacentaId },
        select: { id: true },
      });
      const records = await tx.attendanceRecord.findMany({
        where: { sessionId },
        select: { personId: true },
      });
      const markedPersonIds = new Set(records.map((record: { personId: string }) => record.personId));
      const unmarkedCount = roster.reduce(
        (count: number, person: { id: string }) => count + Number(!markedPersonIds.has(person.id)),
        0,
      );
      if (roster.length === 0 || unmarkedCount > 0) {
        throw new BadRequestException(
          roster.length === 0
            ? 'Attendance cannot be submitted because this Bacenta has no eligible members.'
            : `Attendance is incomplete: ${unmarkedCount} of ${roster.length} eligible members are unmarked.`,
        );
      }

      const updated = await tx.attendanceSession.update({
        where: { id: sessionId },
        data: { status: 'SUBMITTED', submittedById: actor.userId, submittedAt: new Date() },
      });

      await tx.auditLog.create({
        data: { userId: actor.userId, action: 'ATTENDANCE_SUBMITTED', entityType: 'AttendanceSession', entityId: sessionId, metadata: { bacentaId: session.bacentaId, sundayDate: session.sundayDate } },
      });

      return updated;
    });
  }

  async reviewSession(sessionId: string, dto: ReviewSessionDto, actor: AuthenticatedUser) {
    if (dto.decision === 'RETURN' && !dto.reviewNotes?.trim()) {
      throw new BadRequestException('reviewNotes is required when returning a submission.');
    }

    return this.prisma.$transaction(async (tx: any) => {
      const session = await this.findLockedSessionForUser(tx, sessionId, actor);
      if (session.status !== 'SUBMITTED') {
        throw new ConflictException(`Attendance session is ${session.status}; only a SUBMITTED session can be reviewed.`);
      }

      const updated = await tx.attendanceSession.update({
        where: { id: sessionId },
        data: {
          status: dto.decision === 'APPROVE' ? 'REVIEWED' : 'OPEN',
          reviewedById: actor.userId,
          reviewedAt: new Date(),
          reviewNotes: dto.reviewNotes ?? null,
        },
      });

      await tx.auditLog.create({
        data: { userId: actor.userId, action: dto.decision === 'APPROVE' ? 'ATTENDANCE_APPROVED' : 'ATTENDANCE_RETURNED', entityType: 'AttendanceSession', entityId: sessionId, metadata: { reviewNotes: dto.reviewNotes ?? null } },
      });

      return updated;
    });
  }
}
