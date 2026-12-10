import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { OpenSessionDto } from './dto/open-session.dto';
import { RecordAttendanceDto } from './dto/record-attendance.dto';
import { ReviewSessionDto } from './dto/review-session.dto';
import { AuthenticatedUser } from '../../common/types/authenticated-user.type';
import { assertInScope, attendanceSessionWhereForScope } from '../../common/scope/scope.util';

@Injectable()
export class AttendanceService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Serialize writes and state transitions for one session. PostgreSQL keeps
   * this row lock until the surrounding transaction commits or rolls back.
   */
  private async findLockedSessionForUser(tx: any, sessionId: string, actor: AuthenticatedUser) {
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
    const bacenta = await this.prisma.bacenta.findUnique({ where: { id: dto.bacentaId }, include: { governor: true } });
    if (!bacenta) throw new NotFoundException(`Bacenta ${dto.bacentaId} does not exist.`);

    assertInScope(actor.scope, { bacentaId: bacenta.id, governorId: bacenta.governorId, areaId: bacenta.governor.areaId });

    const sundayDate = new Date(dto.sundayDate);

    const existing = await this.prisma.attendanceSession.findUnique({
      where: { bacentaId_sundayDate: { bacentaId: dto.bacentaId, sundayDate } },
    });
    if (existing) return existing;

    return this.prisma.attendanceSession.create({ data: { bacentaId: dto.bacentaId, sundayDate, status: 'OPEN' } });
  }

  async findSessionForUser(sessionId: string, actor: AuthenticatedUser) {
    const session = await this.prisma.attendanceSession.findUnique({
      where: { id: sessionId },
      include: { bacenta: { include: { governor: true } }, records: { include: { person: true } } },
    });
    if (!session) throw new NotFoundException(`Attendance session ${sessionId} does not exist.`);

    assertInScope(actor.scope, { bacentaId: session.bacentaId, governorId: session.bacenta.governorId, areaId: session.bacenta.governor.areaId });

    return session;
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
