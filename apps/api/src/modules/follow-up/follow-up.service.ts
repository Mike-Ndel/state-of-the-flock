import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateFollowUpDto } from './dto/create-follow-up.dto';
import { UpdateFollowUpDto } from './dto/update-follow-up.dto';
import { CompleteFollowUpDto } from './dto/complete-follow-up.dto';
import { AuthenticatedUser } from '../../common/types/authenticated-user.type';
import { assertInScope, followUpWhereForScope } from '../../common/scope/scope.util';

const FOLLOW_UP_PERMISSION = 'followup:manage:own_unit';
const ASSIGNEE_SELECT = { id: true, email: true, phone: true, role: { select: { name: true } } } as const;

@Injectable()
export class FollowUpService {
  constructor(private readonly prisma: PrismaService) {}

  private personScope(person: any) {
    return {
      bacentaId: person.bacentaId,
      governorId: person.bacenta.governorId,
      areaId: person.bacenta.governor.areaId,
    };
  }

  private userCanHandlePerson(user: any, person: any) {
    const hasPermission = user.isActive && user.role.permissions.some(
      (rolePermission: any) => rolePermission.permission.key === FOLLOW_UP_PERMISSION,
    );
    if (!hasPermission) return false;

    switch (user.role.name) {
      case 'SUPER_ADMIN': return true;
      case 'OVERSEER': return user.areaId === person.bacenta.governor.areaId;
      case 'GOVERNOR': return user.governorId === person.bacenta.governorId;
      case 'LEADER': return user.bacentaId === person.bacentaId;
      default: return false;
    }
  }

  private async eligibleAssignee(tx: any, assigneeId: string, person: any) {
    const user = await tx.user.findUnique({
      where: { id: assigneeId },
      include: { role: { include: { permissions: { include: { permission: true } } } } },
    });
    if (!user) throw new NotFoundException('Assigned user does not exist.');
    if (!this.userCanHandlePerson(user, person)) {
      throw new BadRequestException('Assigned user must be active and authorized for this person’s organizational unit.');
    }
    return user;
  }

  private async lockFollowUp(tx: any, id: string) {
    // personId is immutable through this API. Lock the person first, matching
    // PeopleService.update(), so authorization observes the persisted assignment.
    const reference = await tx.followUp.findUnique({ where: { id }, select: { personId: true } });
    if (!reference) throw new NotFoundException(`Follow-up ${id} does not exist.`);
    await tx.$queryRaw`SELECT "id" FROM "people" WHERE "id" = ${reference.personId} FOR UPDATE`;
    await tx.$queryRaw`SELECT "id" FROM "follow_ups" WHERE "id" = ${id} FOR UPDATE`;
    const followUp = await tx.followUp.findUnique({
      where: { id },
      include: { person: { include: { bacenta: { include: { governor: true } } } } },
    });
    if (!followUp) throw new NotFoundException(`Follow-up ${id} does not exist.`);
    return followUp;
  }

  async listAssignees(personId: string, actor: AuthenticatedUser) {
    const person = await this.prisma.person.findUnique({
      where: { id: personId },
      include: { bacenta: { include: { governor: true } } },
    });
    if (!person) throw new NotFoundException(`Person ${personId} does not exist.`);
    assertInScope(actor.scope, this.personScope(person));

    const candidates = await this.prisma.user.findMany({
      where: { isActive: true },
      include: { role: { include: { permissions: { include: { permission: true } } } } },
      orderBy: [{ email: 'asc' }, { phone: 'asc' }],
    });
    return candidates
      .filter((user: any) => this.userCanHandlePerson(user, person))
      .map((user: any) => ({ id: user.id, email: user.email, phone: user.phone, role: user.role.name }));
  }

  async create(dto: CreateFollowUpDto, actor: AuthenticatedUser) {
    return this.prisma.$transaction(async (tx: any) => {
      await tx.$queryRaw`SELECT "id" FROM "people" WHERE "id" = ${dto.personId} FOR UPDATE`;
      const person = await tx.person.findUnique({
        where: { id: dto.personId },
        include: { bacenta: { include: { governor: true } } },
      });
      if (!person) throw new NotFoundException(`Person ${dto.personId} does not exist.`);
      assertInScope(actor.scope, this.personScope(person));

      const assignedToId = dto.assignedToId ?? actor.userId;
      await this.eligibleAssignee(tx, assignedToId, person);
      const followUp = await tx.followUp.create({
        data: {
          personId: dto.personId,
          type: dto.type,
          note: dto.note?.trim() || null,
          dueDate: dto.dueDate ? new Date(dto.dueDate) : undefined,
          createdById: actor.userId,
          assignedToId,
        },
        include: { assignedTo: { select: ASSIGNEE_SELECT } },
      });

      await tx.auditLog.create({
        data: {
          userId: actor.userId,
          action: 'FOLLOW_UP_CREATED',
          entityType: 'FollowUp',
          entityId: followUp.id,
          metadata: { personId: dto.personId, type: dto.type, assignedToId, dueDate: dto.dueDate ?? null },
        },
      });
      return followUp;
    });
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
      include: {
        person: { include: { bacenta: { include: { governor: true } } } },
        assignedTo: { select: ASSIGNEE_SELECT },
      },
      orderBy: [{ status: 'asc' }, { dueDate: 'asc' }],
    });
  }

  async update(id: string, dto: UpdateFollowUpDto, actor: AuthenticatedUser) {
    return this.prisma.$transaction(async (tx: any) => {
      const current = await this.lockFollowUp(tx, id);
      assertInScope(actor.scope, this.personScope(current.person));
      if (current.status === 'DONE') throw new ConflictException('Completed follow-ups cannot be edited.');

      const data: Record<string, unknown> = {};
      if (dto.type !== undefined) data.type = dto.type;
      if (dto.note !== undefined) data.note = dto.note?.trim() || null;
      if (dto.assignedToId !== undefined) {
        if (dto.assignedToId === null) data.assignedToId = null;
        else {
          await this.eligibleAssignee(tx, dto.assignedToId, current.person);
          data.assignedToId = dto.assignedToId;
        }
      }
      if (dto.dueDate !== undefined) {
        const dueDate = dto.dueDate ? new Date(dto.dueDate) : null;
        data.dueDate = dueDate;
        data.status = dueDate && dueDate.getTime() < Date.now() ? 'OVERDUE' : 'OPEN';
      }

      const changedFields = Object.keys(data).filter((field) => {
        const oldValue = (current as any)[field];
        const newValue = data[field];
        if (oldValue instanceof Date && newValue instanceof Date) return oldValue.getTime() !== newValue.getTime();
        return oldValue !== newValue;
      });
      if (changedFields.length === 0) return current;

      const updated = await tx.followUp.update({
        where: { id },
        data,
        include: { assignedTo: { select: ASSIGNEE_SELECT } },
      });
      await tx.auditLog.create({
        data: {
          userId: actor.userId,
          action: 'FOLLOW_UP_UPDATED',
          entityType: 'FollowUp',
          entityId: id,
          metadata: {
            changedFields,
            ...(changedFields.includes('assignedToId') ? { previousAssignedToId: current.assignedToId, assignedToId: data.assignedToId ?? null } : {}),
          },
        },
      });
      return updated;
    });
  }

  async complete(id: string, dto: CompleteFollowUpDto, actor: AuthenticatedUser) {
    return this.prisma.$transaction(async (tx: any) => {
      const followUp = await this.lockFollowUp(tx, id);
      assertInScope(actor.scope, this.personScope(followUp.person));
      if (followUp.status === 'DONE') throw new ConflictException('This follow-up is already completed.');

      const completionNote = dto.completionNote ?? dto.note;
      const updated = await tx.followUp.update({
        where: { id },
        data: {
          status: 'DONE',
          completedAt: new Date(),
          completionNote: completionNote?.trim() || null,
        },
        include: { assignedTo: { select: ASSIGNEE_SELECT } },
      });
      await tx.auditLog.create({
        data: {
          userId: actor.userId,
          action: 'FOLLOW_UP_COMPLETED',
          entityType: 'FollowUp',
          entityId: id,
          metadata: { completionNoteProvided: Boolean(completionNote?.trim()) },
        },
      });
      return updated;
    });
  }
}
