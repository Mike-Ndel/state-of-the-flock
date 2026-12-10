import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreatePersonDto } from './dto/create-person.dto';
import { UpdatePersonDto } from './dto/update-person.dto';
import { AuthenticatedUser } from '../../common/types/authenticated-user.type';
import { personWhereForScope, assertInScope } from '../../common/scope/scope.util';

const STF_CODE_PATTERN = /^STF-(\d{5})$/;

@Injectable()
export class PeopleService {
  constructor(private readonly prisma: PrismaService) {}

  private async generateNextStfCode(tx: any): Promise<string> {
    const latest = await tx.person.findFirst({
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

    const maxAttempts = dto.stfCode ? 1 : 5;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        return await this.prisma.$transaction(async (tx: any) => {
          const stfCode = dto.stfCode ?? await this.generateNextStfCode(tx);
          const person = await tx.person.create({
            data: {
              fullName: dto.fullName,
              phone: dto.phone,
              isFirstTimer: dto.isFirstTimer ?? false,
              bacentaId: dto.bacentaId,
              stfCode,
            },
          });

          await tx.auditLog.create({
            data: { userId: actorId, action: 'PERSON_CREATED', entityType: 'Person', entityId: person.id, metadata: { fullName: person.fullName, bacentaId: dto.bacentaId, stfCode } },
          });
          return person;
        });
      } catch (error: any) {
        const target = error?.meta?.target;
        const stfCodeConflict = error?.code === 'P2002'
          && (Array.isArray(target) ? target.includes('stfCode') : String(target ?? '').includes('stfCode'));
        if (!stfCodeConflict) throw error;
        if (dto.stfCode) {
          throw new ConflictException('The STF code is already in use. Reload and try again.');
        }
        if (attempt === maxAttempts - 1) throw new ConflictException('Could not allocate an STF code. Please retry the registration.');
      }
    }
    throw new ConflictException('Could not allocate an STF code. Please retry the registration.');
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

  async update(id: string, dto: UpdatePersonDto, actor: AuthenticatedUser) {
    if (!Object.prototype.hasOwnProperty.call(dto.expected, 'phone')) {
      throw new BadRequestException('The expected person state must include phone, using null when no phone is recorded.');
    }

    return this.prisma.$transaction(async (tx: any) => {
      // Person reassignment and follow-up authorization both lock Person first.
      await tx.$queryRaw`SELECT "id" FROM "people" WHERE "id" = ${id} FOR UPDATE`;
      const current = await tx.person.findUnique({
        where: { id },
        include: { bacenta: { include: { governor: { include: { area: true, service: true } } } } },
      });
      if (!current) throw new NotFoundException(`Person ${id} does not exist.`);

      assertInScope(actor.scope, {
        bacentaId: current.bacentaId,
        governorId: current.bacenta.governorId,
        areaId: current.bacenta.governor.areaId,
      });

      const data: Record<string, unknown> = {};
      if (dto.fullName !== undefined) {
        const fullName = dto.fullName.trim();
        if (!fullName) throw new BadRequestException('Full name cannot be empty.');
        data.fullName = fullName;
      }
      if (dto.phone !== undefined) data.phone = dto.phone?.trim() || null;
      if (dto.isFirstTimer !== undefined) data.isFirstTimer = dto.isFirstTimer;

      if (dto.bacentaId !== undefined) {
        const targetBacenta = await tx.bacenta.findUnique({
          where: { id: dto.bacentaId },
          include: { governor: { include: { area: true, service: true } } },
        });
        if (!targetBacenta) throw new NotFoundException(`Bacenta ${dto.bacentaId} does not exist.`);

        assertInScope(actor.scope, {
          bacentaId: targetBacenta.id,
          governorId: targetBacenta.governorId,
          areaId: targetBacenta.governor.areaId,
        });
        data.bacentaId = targetBacenta.id;
      }

      const changedFields = Object.keys(data).filter((field) => data[field] !== current[field]);
      if (changedFields.length === 0) return current;

      // Compare all editable fields in the same atomic UPDATE. Concurrent
      // stale forms cannot overwrite a newer edit; Prisma returns count 0.
      const updated = await tx.person.updateMany({
        where: {
          id,
          fullName: dto.expected.fullName,
          phone: dto.expected.phone,
          isFirstTimer: dto.expected.isFirstTimer,
          bacentaId: dto.expected.bacentaId,
        },
        data,
      });
      if (updated.count !== 1) {
        throw new ConflictException('This person was changed by another user. Reload the record before saving again.');
      }

      await tx.auditLog.create({
        data: {
          userId: actor.userId,
          action: 'PERSON_UPDATED',
          entityType: 'Person',
          entityId: id,
          metadata: {
            changedFields,
            ...(changedFields.includes('bacentaId')
              ? { previousBacentaId: current.bacentaId, bacentaId: data.bacentaId }
              : {}),
          },
        },
      });

      return tx.person.findUnique({
        where: { id },
        include: { bacenta: { include: { governor: true } } },
      });
    });
  }
}
