import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateGovernorDto } from './dto/create-governor.dto';
import { UpdateGovernorDto } from './dto/update-governor.dto';
import { AuthenticatedUser } from '../../common/types/authenticated-user.type';
import { governorWhereForScope, assertInScope } from '../../common/scope/scope.util';

@Injectable()
export class GovernorsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(dto: CreateGovernorDto, actorId: string) {
    const displayName = dto.displayName.trim();
    if (!displayName) throw new BadRequestException('Governor name cannot be empty.');
    const area = await this.prisma.area.findUnique({ where: { id: dto.areaId } });
    if (!area) throw new NotFoundException(`Area ${dto.areaId} does not exist.`);
    if (!area.isActive) throw new ConflictException('A Governor must be assigned to an active Area.');

    const service = await this.prisma.service.findUnique({ where: { id: dto.serviceId } });
    if (!service) throw new NotFoundException(`Service ${dto.serviceId} does not exist.`);
    if (!service.isActive) throw new ConflictException('A Governor must be assigned to an active Service.');

    const governor = await this.prisma.governor.create({
      data: { displayName, areaId: dto.areaId, serviceId: dto.serviceId },
    });

    await this.prisma.auditLog.create({
      data: {
        userId: actorId,
        action: 'GOVERNOR_CREATED',
        entityType: 'Governor',
        entityId: governor.id,
        metadata: { displayName: governor.displayName, areaId: dto.areaId, serviceId: dto.serviceId },
      },
    });

    return governor;
  }

  async findAllForUser(user: AuthenticatedUser) {
    const where = governorWhereForScope(user.scope);
    return this.prisma.governor.findMany({
      where,
      include: {
        area: true,
        service: true,
        _count: { select: { bacentas: { where: { isActive: true } }, users: { where: { isActive: true } } } },
      },
      orderBy: { displayName: 'asc' },
    });
  }

  async findOneForUser(id: string, user: AuthenticatedUser) {
    const governor = await this.prisma.governor.findUnique({
      where: { id },
      include: { area: true, service: true, bacentas: true },
    });
    if (!governor) throw new NotFoundException(`Governor ${id} does not exist.`);

    assertInScope(user.scope, { governorId: governor.id, areaId: governor.areaId });

    return governor;
  }

  async update(id: string, dto: UpdateGovernorDto, actorId: string) {
    const displayName = dto.displayName?.trim();
    if (dto.displayName !== undefined && !displayName) {
      throw new BadRequestException('Governor name cannot be empty.');
    }
    if (displayName === undefined && dto.areaId === undefined && dto.serviceId === undefined) {
      throw new BadRequestException('Provide a Governor name, Area, or Service to update.');
    }

    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM governors WHERE id = ${id} FOR UPDATE`;
      const current = await tx.governor.findUnique({ where: { id }, include: { area: true, service: true } });
      if (!current) throw new NotFoundException(`Governor ${id} does not exist.`);

      const areaId = dto.areaId ?? current.areaId;
      const serviceId = dto.serviceId ?? current.serviceId;
      let targetAreaName = current.area.name;
      let targetServiceName = current.service.name;
      if (areaId !== current.areaId) {
        await tx.$queryRaw`SELECT id FROM areas WHERE id = ${areaId} FOR SHARE`;
        const targetArea = await tx.area.findUnique({ where: { id: areaId } });
        if (!targetArea) throw new NotFoundException(`Area ${areaId} does not exist.`);
        if (!targetArea.isActive) throw new ConflictException('A Governor must be assigned to an active Area.');
        targetAreaName = targetArea.name;
      }
      if (serviceId !== current.serviceId) {
        await tx.$queryRaw`SELECT id FROM services WHERE id = ${serviceId} FOR SHARE`;
        const targetService = await tx.service.findUnique({ where: { id: serviceId } });
        if (!targetService) throw new NotFoundException(`Service ${serviceId} does not exist.`);
        if (!targetService.isActive) throw new ConflictException('A Governor must be assigned to an active Service.');
        targetServiceName = targetService.name;
      }

      const nameChanged = displayName !== undefined && displayName !== current.displayName;
      const areaChanged = areaId !== current.areaId;
      const serviceChanged = serviceId !== current.serviceId;
      if (!nameChanged && !areaChanged && !serviceChanged) return current;

      const updated = await tx.governor.update({
        where: { id },
        data: {
          ...(nameChanged ? { displayName } : {}),
          ...(areaChanged ? { areaId } : {}),
          ...(serviceChanged ? { serviceId } : {}),
        },
        include: { area: true, service: true },
      });
      if (areaChanged || serviceChanged) {
        await tx.orgEvent.create({
          data: {
            eventType: 'GOVERNOR_CHANGE',
            governorId: id,
            description: `Governor "${current.displayName}" reassigned from ${current.area.name} / ${current.service.name} to ${targetAreaName} / ${targetServiceName}.`,
            occurredOn: new Date(),
            sourceNote: 'Governor reassignment by Super Admin; actor recorded in audit log.',
          },
        });
      }
      await tx.auditLog.create({
        data: {
          userId: actorId,
          action: 'GOVERNOR_UPDATED',
          entityType: 'Governor',
          entityId: id,
          metadata: {
            ...(nameChanged ? { previousDisplayName: current.displayName, displayName } : {}),
            ...(areaChanged ? { previousAreaId: current.areaId, areaId } : {}),
            ...(serviceChanged ? { previousServiceId: current.serviceId, serviceId } : {}),
          },
        },
      });
      return updated;
    });
  }

  async deactivate(id: string, actorId: string) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM governors WHERE id = ${id} FOR UPDATE`;
      const governor = await tx.governor.findUnique({
        where: { id },
        include: {
          bacentas: { where: { isActive: true }, select: { id: true } },
          users: { where: { isActive: true }, select: { id: true } },
        },
      });
      if (!governor) throw new NotFoundException(`Governor ${id} does not exist.`);
      if (!governor.isActive) return governor;
      if (governor.bacentas.length || governor.users.length) {
        const blockers = [
          ...(governor.bacentas.length ? [`${governor.bacentas.length} active Bacenta${governor.bacentas.length === 1 ? '' : 's'}`] : []),
          ...(governor.users.length ? [`${governor.users.length} active Governor account${governor.users.length === 1 ? '' : 's'}`] : []),
        ].join(' and ');
        throw new ConflictException(
          `Governor "${governor.displayName}" cannot be deactivated while ${blockers} remain. Reassign or close Bacentas and deactivate or reassign Governor accounts first; inactive links and historical records will be preserved.`,
        );
      }

      const updated = await tx.governor.update({ where: { id }, data: { isActive: false } });
      await tx.auditLog.create({
        data: { userId: actorId, action: 'GOVERNOR_DEACTIVATED', entityType: 'Governor', entityId: id, metadata: { displayName: governor.displayName } },
      });
      return updated;
    });
  }
}
