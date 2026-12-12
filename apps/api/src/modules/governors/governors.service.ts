import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateGovernorDto } from './dto/create-governor.dto';
import { AuthenticatedUser } from '../../common/types/authenticated-user.type';
import { governorWhereForScope, assertInScope } from '../../common/scope/scope.util';

@Injectable()
export class GovernorsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(dto: CreateGovernorDto, actorId: string) {
    const area = await this.prisma.area.findUnique({ where: { id: dto.areaId } });
    if (!area) throw new NotFoundException(`Area ${dto.areaId} does not exist.`);
    if (!area.isActive) throw new ConflictException('A Governor must be assigned to an active Area.');

    const service = await this.prisma.service.findUnique({ where: { id: dto.serviceId } });
    if (!service) throw new NotFoundException(`Service ${dto.serviceId} does not exist.`);
    if (!service.isActive) throw new ConflictException('A Governor must be assigned to an active Service.');

    const governor = await this.prisma.governor.create({
      data: { displayName: dto.displayName, areaId: dto.areaId, serviceId: dto.serviceId },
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
    return this.prisma.governor.findMany({ where, include: { area: true, service: true }, orderBy: { displayName: 'asc' } });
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
}
