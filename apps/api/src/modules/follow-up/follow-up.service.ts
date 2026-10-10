import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateFollowUpDto } from './dto/create-follow-up.dto';
import { CompleteFollowUpDto } from './dto/complete-follow-up.dto';
import { AuthenticatedUser } from '../../common/types/authenticated-user.type';
import { assertInScope, followUpWhereForScope } from '../../common/scope/scope.util';

@Injectable()
export class FollowUpService {
  constructor(private readonly prisma: PrismaService) {}

  async create(dto: CreateFollowUpDto, actor: AuthenticatedUser) {
    const person = await this.prisma.person.findUnique({
      where: { id: dto.personId },
      include: { bacenta: { include: { governor: true } } },
    });
    if (!person) throw new NotFoundException(`Person ${dto.personId} does not exist.`);

    assertInScope(actor.scope, { bacentaId: person.bacentaId, governorId: person.bacenta.governorId, areaId: person.bacenta.governor.areaId });

    const followUp = await this.prisma.followUp.create({
      data: { personId: dto.personId, type: dto.type, note: dto.note, dueDate: dto.dueDate ? new Date(dto.dueDate) : undefined, createdById: actor.userId },
    });

    await this.prisma.auditLog.create({
      data: { userId: actor.userId, action: 'FOLLOW_UP_CREATED', entityType: 'FollowUp', entityId: followUp.id, metadata: { personId: dto.personId, type: dto.type, dueDate: dto.dueDate } },
    });

    return followUp;
  }

  async findAllForUser(
    actor: AuthenticatedUser,
    filters: { status?: string; personId?: string; dueBefore?: string; dueAfter?: string; areaId?: string; governorId?: string; bacentaId?: string } = {},
  ) {
    const scopeWhere = followUpWhereForScope(actor.scope);

    await this.prisma.followUp.updateMany({
      where: { AND: [scopeWhere, { status: 'OPEN', dueDate: { lt: new Date() } }] },
      data: { status: 'OVERDUE' },
    });

    const conditions: any[] = [scopeWhere];
    if (filters.status) conditions.push({ status: filters.status });
    if (filters.personId) conditions.push({ personId: filters.personId });
    if (filters.bacentaId) conditions.push({ person: { bacentaId: filters.bacentaId } });
    if (filters.governorId) conditions.push({ person: { bacenta: { governorId: filters.governorId } } });
    if (filters.areaId) conditions.push({ person: { bacenta: { governor: { areaId: filters.areaId } } } });
    if (filters.dueBefore || filters.dueAfter) {
      const dueCond: any = {};
      if (filters.dueBefore) dueCond.lte = new Date(filters.dueBefore);
      if (filters.dueAfter) dueCond.gte = new Date(filters.dueAfter);
      conditions.push({ dueDate: dueCond });
    }

    return this.prisma.followUp.findMany({
      where: { AND: conditions },
      include: { person: { include: { bacenta: { include: { governor: true } } } } },
      orderBy: [{ status: 'asc' }, { dueDate: 'asc' }],
    });
  }

  async complete(id: string, dto: CompleteFollowUpDto, actor: AuthenticatedUser) {
    const followUp = await this.prisma.followUp.findUnique({
      where: { id },
      include: { person: { include: { bacenta: { include: { governor: true } } } } },
    });
    if (!followUp) throw new NotFoundException(`Follow-up ${id} does not exist.`);

    assertInScope(actor.scope, { bacentaId: followUp.person.bacentaId, governorId: followUp.person.bacenta.governorId, areaId: followUp.person.bacenta.governor.areaId });

    const updated = await this.prisma.followUp.update({
      where: { id },
      data: { status: 'DONE', completedAt: new Date(), note: dto.note ?? followUp.note },
    });

    await this.prisma.auditLog.create({
      data: { userId: actor.userId, action: 'FOLLOW_UP_COMPLETED', entityType: 'FollowUp', entityId: id, metadata: {} },
    });

    return updated;
  }
}
