import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateBacentaDto } from './dto/create-bacenta.dto';
import { AuthenticatedUser } from '../../common/types/authenticated-user.type';
import { bacentaWhereForScope, assertInScope } from '../../common/scope/scope.util';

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
    const governor = await this.prisma.governor.findUnique({ where: { id: dto.governorId } });
    if (!governor) throw new NotFoundException(`Governor ${dto.governorId} does not exist.`);

    const bacenta = await this.prisma.bacenta.create({ data: { name: dto.name, governorId: dto.governorId } });

    await this.prisma.auditLog.create({
      data: { userId: actorId, action: 'BACENTA_CREATED', entityType: 'Bacenta', entityId: bacenta.id, metadata: { name: bacenta.name, governorId: dto.governorId } },
    });

    return bacenta;
  }

  async findAllForUser(user: AuthenticatedUser) {
    const where = bacentaWhereForScope(user.scope);
    return this.prisma.bacenta.findMany({ where, include: { governor: true }, orderBy: { name: 'asc' } });
  }

  async findOneForUser(id: string, user: AuthenticatedUser) {
    const bacenta = await this.prisma.bacenta.findUnique({
      where: { id },
      include: { governor: { include: { area: true } }, people: true },
    });
    if (!bacenta) throw new NotFoundException(`Bacenta ${id} does not exist.`);

    assertInScope(user.scope, { bacentaId: bacenta.id, governorId: bacenta.governorId, areaId: bacenta.governor.areaId });

    return bacenta;
  }
}
