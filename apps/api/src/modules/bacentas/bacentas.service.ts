import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateBacentaDto } from './dto/create-bacenta.dto';
import { UpdateBacentaDto } from './dto/update-bacenta.dto';
import { DeactivateBacentaDto } from './dto/deactivate-bacenta.dto';
import { AuthenticatedUser } from '../../common/types/authenticated-user.type';
import { bacentaWhereForScope, assertInScope } from '../../common/scope/scope.util';
import { cancelLockedOpenAttendanceSession, normalizedCancellationReason } from '../attendance/attendance-session-cancellation';

@Injectable()
export class BacentasService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Super-Admin-only. Deliberately performs NO uniqueness check on `name`.
   * Per the approved Phase 0 reconciliation: "Damas" under Noella and
   * "Damas" under Ps Samuel are two legitimate, distinct Bacentas that
   * happen to share a display name. Uniqueness lives entirely on `id` +
   * `governorId`, never on `name`.
   */
  async create(dto: CreateBacentaDto, actorId: string) {
    const name = dto.name.trim();
    if (!name) throw new BadRequestException('Bacenta name cannot be empty.');
    const governor = await this.prisma.governor.findUnique({
      where: { id: dto.governorId },
      include: { area: true, service: true },
    });
    if (!governor) throw new NotFoundException(`Governor ${dto.governorId} does not exist.`);
    if (!governor.isActive || !governor.area.isActive || !governor.service.isActive) {
      throw new ConflictException('A Bacenta must be assigned to an active Governor, Area and Service.');
    }

    return this.prisma.$transaction(async (tx) => {
      const bacenta = await tx.bacenta.create({ data: { name, governorId: dto.governorId } });
      await tx.auditLog.create({
        data: { userId: actorId, action: 'BACENTA_CREATED', entityType: 'Bacenta', entityId: bacenta.id, metadata: { name: bacenta.name, governorId: dto.governorId } },
      });
      return bacenta;
    });
  }

  async findAllForUser(user: AuthenticatedUser) {
    const where = bacentaWhereForScope(user.scope);
    return this.prisma.bacenta.findMany({
      where,
      include: { governor: { include: { area: true, service: true } } },
      orderBy: { name: 'asc' },
    });
  }

  async findAdminDirectory(actor: AuthenticatedUser) {
    if (actor.roleName !== 'SUPER_ADMIN' || actor.scope.type !== 'ALL') {
      throw new ForbiddenException('Only Super Admins can access the Bacentas administration directory.');
    }
    return this.prisma.bacenta.findMany({
      include: {
        governor: { include: { area: true, service: true } },
        _count: { select: { people: true, attendanceSessions: true } },
        users: { where: { isActive: true }, select: { id: true } },
        attendanceSessions: {
          orderBy: { sundayDate: 'desc' },
          take: 1,
          select: { id: true, sundayDate: true, status: true },
        },
      },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
  }

  async findOneForUser(id: string, user: AuthenticatedUser) {
    const bacenta = await this.prisma.bacenta.findUnique({
      where: { id },
      include: {
        governor: { include: { area: true, service: true } },
        people: { orderBy: { fullName: 'asc' } },
        attendanceSessions: {
          orderBy: { sundayDate: 'desc' },
          take: 10,
          include: { _count: { select: { records: true } } },
        },
        orgEventLinks: { include: { orgEvent: true }, orderBy: { orgEvent: { createdAt: 'desc' } } },
      },
    });
    if (!bacenta) throw new NotFoundException(`Bacenta ${id} does not exist.`);

    assertInScope(user.scope, { bacentaId: bacenta.id, governorId: bacenta.governorId, areaId: bacenta.governor.areaId });

    return bacenta;
  }

  async update(id: string, dto: UpdateBacentaDto, actorId: string) {
    const name = dto.name?.trim();
    if (dto.name !== undefined && !name) throw new BadRequestException('Bacenta name cannot be empty.');
    if (name === undefined && dto.governorId === undefined) {
      throw new BadRequestException('Provide a Bacenta name or Governor assignment to update.');
    }
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM bacentas WHERE id = ${id} FOR UPDATE`;
      const current = await tx.bacenta.findUnique({
        where: { id },
        include: { governor: { include: { area: true, service: true } } },
      });
      if (!current) throw new NotFoundException(`Bacenta ${id} does not exist.`);
      if (current.name !== dto.expectedName || current.governorId !== dto.expectedGovernorId) {
        throw new ConflictException('This Bacenta changed since it was loaded. Refresh the directory and review its current assignment before saving.');
      }

      let targetGovernor = current.governor;
      if (dto.governorId && dto.governorId !== current.governorId) {
        await tx.$queryRaw`SELECT id FROM governors WHERE id = ${dto.governorId} FOR SHARE`;
        const found = await tx.governor.findUnique({
          where: { id: dto.governorId },
          include: { area: true, service: true },
        });
        if (!found) throw new NotFoundException(`Governor ${dto.governorId} does not exist.`);
        if (!found.isActive || !found.area.isActive || !found.service.isActive) {
          throw new ConflictException('A Bacenta must be assigned to an active Governor, Area and Service.');
        }
        targetGovernor = found;
      }

      const nameChanged = name !== undefined && name !== current.name;
      const governorChanged = targetGovernor.id !== current.governorId;
      if (!nameChanged && !governorChanged) return current;

      const updated = await tx.bacenta.update({
        where: { id },
        data: {
          ...(nameChanged ? { name } : {}),
          ...(governorChanged ? { governorId: targetGovernor.id } : {}),
        },
      });

      const historyEvents = [];
      if (nameChanged) {
        historyEvents.push(await tx.orgEvent.create({
          data: {
            eventType: 'RENAME',
            governorId: targetGovernor.id,
            description: `Bacenta renamed from "${current.name}" to "${name}".`,
            occurredOn: new Date(),
            sourceNote: 'Updated by Super Admin; actor recorded in audit log.',
          },
        }));
      }
      if (governorChanged) {
        historyEvents.push(await tx.orgEvent.create({
          data: {
            eventType: 'GOVERNOR_CHANGE',
            governorId: targetGovernor.id,
            description: `Bacenta "${nameChanged ? name : current.name}" reassigned from Governor "${current.governor.displayName}" to "${targetGovernor.displayName}".`,
            occurredOn: new Date(),
            sourceNote: 'Updated by Super Admin; actor recorded in audit log.',
          },
        }));
      }
      for (const event of historyEvents) {
        await tx.bacentaOrgEvent.create({
          data: { bacentaId: id, orgEventId: event.id, role: 'AFFECTED' },
        });
      }

      await tx.auditLog.create({
        data: {
          userId: actorId,
          action: 'BACENTA_UPDATED',
          entityType: 'Bacenta',
          entityId: id,
          metadata: {
            ...(nameChanged ? { previousName: current.name, name } : {}),
            ...(governorChanged ? { previousGovernorId: current.governorId, governorId: targetGovernor.id } : {}),
          },
        },
      });
      return updated;
    });
  }

  async closurePreview(id: string) {
    const bacenta = await this.prisma.bacenta.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        isActive: true,
        attendanceSessions: {
          where: { status: 'OPEN' },
          orderBy: [{ sundayDate: 'asc' }, { id: 'asc' }],
          select: { id: true, sundayDate: true, _count: { select: { records: true } } },
        },
      },
    });
    if (!bacenta) throw new NotFoundException(`Bacenta ${id} does not exist.`);
    return bacenta;
  }

  async deactivate(id: string, actorId: string, dto: DeactivateBacentaDto = {}) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM bacentas WHERE id = ${id} FOR UPDATE`;
      const bacenta = await tx.bacenta.findUnique({
        where: { id },
        include: {
          governor: true,
          people: { select: { id: true } },
          users: { where: { isActive: true }, select: { id: true } },
        },
      });
      if (!bacenta) throw new NotFoundException(`Bacenta ${id} does not exist.`);
      const lockedOpenSessions = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM attendance_sessions
        WHERE "bacentaId" = ${id} AND status = 'OPEN'::"SessionStatus"
        ORDER BY "sundayDate", id
        FOR UPDATE
      `;
      const openSessions = lockedOpenSessions.length
        ? await tx.attendanceSession.findMany({
            where: { bacentaId: id, status: 'OPEN' },
            orderBy: [{ sundayDate: 'asc' }, { id: 'asc' }],
          })
        : [];
      const currentIds = openSessions.map((session: any) => session.id);
      const expectedIds = [...(dto.expectedOpenSessionIds ?? [])].sort();
      const sortedCurrentIds = [...currentIds].sort();
      if (expectedIds.length !== sortedCurrentIds.length || expectedIds.some((sessionId, index) => sessionId !== sortedCurrentIds[index])) {
        throw new ConflictException('Open attendance sessions changed after the closure preview. Refresh and review the sessions again.');
      }

      if (bacenta.isActive && (bacenta.people.length || bacenta.users.length)) {
        throw new ConflictException('Reassign the Bacenta members and deactivate its active Leader accounts before closing it.');
      }

      let cancellationReason: string | undefined;
      if (openSessions.length) {
        if (dto.confirmOpenSessionCancellation !== true) {
          throw new BadRequestException('Explicitly confirm cancellation of the listed open attendance sessions before closing this Bacenta.');
        }
        cancellationReason = normalizedCancellationReason(dto.cancellationReason);
        const cancelledAt = new Date();
        for (const session of openSessions) {
          await cancelLockedOpenAttendanceSession(tx, session, actorId, cancellationReason, cancelledAt);
        }
      }

      // This also supports safe remediation of open sessions left behind by an
      // older deployment after the Bacenta had already been deactivated.
      if (!bacenta.isActive) return bacenta;

      const updated = await tx.bacenta.update({ where: { id }, data: { isActive: false } });
      const event = await tx.orgEvent.create({
        data: {
          eventType: 'CLOSED',
          governorId: bacenta.governorId,
          description: `Bacenta "${bacenta.name}" was closed.`,
          occurredOn: new Date(),
          sourceNote: 'Closed by Super Admin; actor recorded in audit log.',
        },
      });
      await tx.bacentaOrgEvent.create({
        data: { bacentaId: id, orgEventId: event.id, role: 'AFFECTED' },
      });
      await tx.auditLog.create({
        data: {
          userId: actorId,
          action: 'BACENTA_DEACTIVATED',
          entityType: 'Bacenta',
          entityId: id,
          metadata: { name: bacenta.name, cancelledSessionIds: currentIds, cancellationReason: cancellationReason ?? null },
        },
      });
      return updated;
    });
  }
}
