import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateServiceDto } from './dto/create-service.dto';
import { UpdateServiceDto } from './dto/update-service.dto';
import { AuthenticatedUser } from '../../common/types/authenticated-user.type';

@Injectable()
export class ChurchServicesService {
  constructor(private readonly prisma: PrismaService) {}

  async create(dto: CreateServiceDto, actorId: string) {
    const name = dto.name.trim();
    if (!name) throw new BadRequestException('Service name cannot be empty.');
    const existing = await this.prisma.service.findUnique({ where: { name } });
    if (existing) throw new ConflictException(`A Service named "${dto.name}" already exists.`);

    return this.prisma.$transaction(async (tx) => {
      const service = await tx.service.create({ data: { name } });
      await tx.auditLog.create({
        data: { userId: actorId, action: 'SERVICE_CREATED', entityType: 'Service', entityId: service.id, metadata: { name: service.name } },
      });
      return service;
    });
  }

  async findAll() {
    return this.prisma.service.findMany({ where: { isActive: true }, orderBy: { name: 'asc' } });
  }

  async findAdminDirectory(actor: AuthenticatedUser) {
    if (actor.roleName !== 'SUPER_ADMIN' || actor.scope.type !== 'ALL') {
      throw new ForbiddenException('Only Super Admins can access the Services administration directory.');
    }
    return this.prisma.service.findMany({
      include: {
        governors: {
          include: {
            area: true,
            bacentas: {
              include: { _count: { select: { people: true, attendanceSessions: true } } },
            },
          },
        },
      },
      orderBy: { name: 'asc' },
    });
  }

  async update(id: string, dto: UpdateServiceDto, actorId: string) {
    const name = dto.name?.trim();
    if (!name) throw new BadRequestException('A Service name is required.');
    const existing = await this.prisma.service.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException(`Service ${id} does not exist.`);
    const duplicate = await this.prisma.service.findUnique({ where: { name } });
    if (duplicate && duplicate.id !== id) throw new ConflictException(`A Service named "${name}" already exists.`);
    if (existing.name === name) return existing;

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.service.update({ where: { id }, data: { name } });
      await tx.auditLog.create({
        data: {
          userId: actorId,
          action: 'SERVICE_UPDATED',
          entityType: 'Service',
          entityId: id,
          metadata: { previousName: existing.name, name },
        },
      });
      return updated;
    });
  }

  async deactivate(id: string, actorId: string) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM services WHERE id = ${id} FOR UPDATE`;
      const service = await tx.service.findUnique({
        where: { id },
        include: { governors: { where: { isActive: true }, select: { id: true } } },
      });
      if (!service) throw new NotFoundException(`Service ${id} does not exist.`);
      if (!service.isActive) return service;
      if (service.governors.length) {
        throw new ConflictException('This Service cannot be deactivated while it has active Governors.');
      }

      const updated = await tx.service.update({ where: { id }, data: { isActive: false } });
      await tx.auditLog.create({
        data: { userId: actorId, action: 'SERVICE_DEACTIVATED', entityType: 'Service', entityId: id, metadata: { name: service.name } },
      });
      return updated;
    });
  }
}
