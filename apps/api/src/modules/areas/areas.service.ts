import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateAreaDto } from './dto/create-area.dto';
import { UpdateAreaDto } from './dto/update-area.dto';
import { AuthenticatedUser } from '../../common/types/authenticated-user.type';
import { areaWhereForScope } from '../../common/scope/scope.util';

@Injectable()
export class AreasService {
  constructor(private readonly prisma: PrismaService) {}

  async create(dto: CreateAreaDto, actorId: string) {
    const name = dto.name.trim();
    if (!name) throw new BadRequestException('Area name cannot be empty.');
    const existing = await this.prisma.area.findUnique({ where: { name } });
    if (existing) throw new ConflictException(`An Area named "${dto.name}" already exists.`);

    return this.prisma.$transaction(async (tx) => {
      const area = await tx.area.create({ data: { name, createdBy: actorId } });
      await tx.auditLog.create({
        data: { userId: actorId, action: 'AREA_CREATED', entityType: 'Area', entityId: area.id, metadata: { name: area.name } },
      });
      return area;
    });
  }

  async findAllForUser(user: AuthenticatedUser) {
    const where = areaWhereForScope(user.scope);
    return this.prisma.area.findMany({ where, orderBy: { name: 'asc' } });
  }

  async findAdminDirectory(actor: AuthenticatedUser) {
    if (actor.roleName !== 'SUPER_ADMIN' || actor.scope.type !== 'ALL') {
      throw new ForbiddenException('Only Super Admins can access the Areas administration directory.');
    }
    return this.prisma.area.findMany({
      include: {
        _count: { select: { governors: true, users: true } },
        governors: {
          include: {
            bacentas: {
              include: { _count: { select: { people: true, attendanceSessions: true } } },
            },
          },
        },
        users: {
          where: { isActive: true, role: { name: 'OVERSEER' } },
          select: { id: true, email: true, phone: true },
        },
      },
      orderBy: { name: 'asc' },
    });
  }

  async update(id: string, dto: UpdateAreaDto, actorId: string) {
    const name = dto.name?.trim();
    if (!name) throw new BadRequestException('An Area name is required.');
    const existing = await this.prisma.area.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException(`Area ${id} does not exist.`);
    const duplicate = await this.prisma.area.findUnique({ where: { name } });
    if (duplicate && duplicate.id !== id) throw new ConflictException(`An Area named "${name}" already exists.`);
    if (existing.name === name) return existing;

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.area.update({ where: { id }, data: { name } });
      await tx.auditLog.create({
        data: {
          userId: actorId,
          action: 'AREA_UPDATED',
          entityType: 'Area',
          entityId: id,
          metadata: { previousName: existing.name, name },
        },
      });
      return updated;
    });
  }

  async deactivate(id: string, actorId: string) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM areas WHERE id = ${id} FOR UPDATE`;
      const area = await tx.area.findUnique({
        where: { id },
        include: {
          governors: { where: { isActive: true }, select: { id: true } },
          users: { where: { isActive: true }, select: { id: true } },
        },
      });
      if (!area) throw new NotFoundException(`Area ${id} does not exist.`);
      if (!area.isActive) return area;
      if (area.governors.length || area.users.length) {
        throw new ConflictException('This Area cannot be deactivated while it has active Governors or Overseer accounts.');
      }

      const updated = await tx.area.update({ where: { id }, data: { isActive: false } });
      await tx.auditLog.create({
        data: { userId: actorId, action: 'AREA_DEACTIVATED', entityType: 'Area', entityId: id, metadata: { name: area.name } },
      });
      return updated;
    });
  }

  async delete(id: string, actorId: string) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM areas WHERE id = ${id} FOR UPDATE`;
        const area = await tx.area.findUnique({
          where: { id },
          select: {
            id: true,
            name: true,
            _count: { select: { governors: true, users: true } },
          },
        });
        if (!area) throw new NotFoundException(`Area ${id} does not exist.`);

        const governorCount = area._count.governors;
        const scopedUserCount = area._count.users;
        if (governorCount || scopedUserCount) {
          const dependencies = [
            ...(governorCount ? [`${governorCount} Governor${governorCount === 1 ? '' : 's'} (including inactive)`] : []),
            ...(scopedUserCount ? [`${scopedUserCount} scoped account${scopedUserCount === 1 ? '' : 's'}`] : []),
          ].join(' and ');
          throw new ConflictException(
            `Area "${area.name}" cannot be deleted because it is linked to ${dependencies}. Those links may retain Bacentas, members, attendance, follow-ups, and organizational history. Deactivate the Area instead; no records were deleted.`,
          );
        }

        const deleted = await tx.area.delete({ where: { id } });
        await tx.auditLog.create({
          data: { userId: actorId, action: 'AREA_DELETED', entityType: 'Area', entityId: id, metadata: { name: area.name } },
        });
        return deleted;
      });
    } catch (error) {
      const code = typeof error === 'object' && error !== null && 'code' in error
        ? (error as { code?: unknown }).code
        : undefined;
      if (code === 'P2003' || code === '23503') {
        throw new ConflictException('This Area acquired dependent records and cannot be deleted. No related records were deleted; deactivate the Area instead.');
      }
      throw error;
    }
  }
}
