import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreatePersonDto } from './dto/create-person.dto';
import { AuthenticatedUser } from '../../common/types/authenticated-user.type';
import { personWhereForScope, assertInScope } from '../../common/scope/scope.util';

const STF_CODE_PATTERN = /^STF-(\d{5})$/;

@Injectable()
export class PeopleService {
  constructor(private readonly prisma: PrismaService) {}

  private async generateNextStfCode(): Promise<string> {
    const latest = await this.prisma.person.findFirst({
      orderBy: { stfCode: 'desc' },
      where: { stfCode: { startsWith: 'STF-' } },
    });

    let nextNumber = 1;
    if (latest) {
      const match = latest.stfCode.match(STF_CODE_PATTERN);
      if (match) nextNumber = parseInt(match[1], 10) + 1;
    }

    return `STF-${String(nextNumber).padStart(5, '0')}`;
  }

  async create(dto: CreatePersonDto, actorId: string, actor: AuthenticatedUser) {
    const bacenta = await this.prisma.bacenta.findUnique({
      where: { id: dto.bacentaId },
      include: { governor: true },
    });
    if (!bacenta) throw new NotFoundException(`Bacenta ${dto.bacentaId} does not exist.`);

    assertInScope(actor.scope, { bacentaId: bacenta.id, governorId: bacenta.governorId, areaId: bacenta.governor.areaId });

    const stfCode = dto.stfCode ?? (await this.generateNextStfCode());

    const person = await this.prisma.person.create({
      data: {
        fullName: dto.fullName,
        phone: dto.phone,
        isFirstTimer: dto.isFirstTimer ?? false,
        bacentaId: dto.bacentaId,
        stfCode,
      },
    });

    await this.prisma.auditLog.create({
      data: { userId: actorId, action: 'PERSON_CREATED', entityType: 'Person', entityId: person.id, metadata: { fullName: person.fullName, bacentaId: dto.bacentaId, stfCode } },
    });

    return person;
  }

  /**
   * Built as an AND array, deliberately, rather than spreading keys into
   * one object — personWhereForScope() can return a top-level `bacentaId`
   * for LEADER scope, and a naive `{...scopeWhere, bacentaId}` would let
   * a client-supplied bacentaId silently OVERWRITE (not narrow within)
   * that scope restriction. An AND array always narrows, never replaces.
   */
  async findAllForUser(user: AuthenticatedUser, search?: string, bacentaId?: string, isFirstTimer?: boolean) {
    const conditions: any[] = [personWhereForScope(user.scope)];
    if (search) conditions.push({ fullName: { contains: search, mode: 'insensitive' } });
    if (bacentaId) conditions.push({ bacentaId });
    if (isFirstTimer !== undefined) conditions.push({ isFirstTimer });

    return this.prisma.person.findMany({
      where: { AND: conditions },
      include: { bacenta: { include: { governor: true } } },
      orderBy: { fullName: 'asc' },
    });
  }

  async findOneForUser(id: string, user: AuthenticatedUser) {
    const person = await this.prisma.person.findUnique({
      where: { id },
      include: { bacenta: { include: { governor: true } } },
    });
    if (!person) throw new NotFoundException(`Person ${id} does not exist.`);

    assertInScope(user.scope, { bacentaId: person.bacentaId, governorId: person.bacenta.governorId, areaId: person.bacenta.governor.areaId });

    return person;
  }
}
