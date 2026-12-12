import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PaginatedResult } from '../../common/types/paginated-result.type';
import { PrismaService } from '../prisma/prisma.service';
import { CreatePersonDto } from './dto/create-person.dto';
import { UpdatePersonDto } from './dto/update-person.dto';
import { AdminPeopleDirectoryQueryDto, FirstTimerSummaryQueryDto } from './dto/admin-people-directory-query.dto';
import { AuthenticatedUser } from '../../common/types/authenticated-user.type';
import { personWhereForScope, assertInScope } from '../../common/scope/scope.util';

const STF_CODE_PATTERN = /^STF-(\d{5})$/;
const ADMIN_DIRECTORY_INCLUDE = {
  bacenta: {
    include: {
      governor: {
        include: { area: true, service: true },
      },
    },
  },
  attendance: {
    orderBy: { recordedAt: 'desc' },
    take: 1,
    include: { session: { select: { sundayDate: true } } },
  },
  followUps: {
    orderBy: { createdAt: 'desc' },
    take: 1,
    select: { id: true, type: true, status: true, dueDate: true, completedAt: true, createdAt: true },
  },
} satisfies Prisma.PersonInclude;

type AdminDirectoryPerson = Prisma.PersonGetPayload<{ include: typeof ADMIN_DIRECTORY_INCLUDE }>;

function csvCell(value: string | null): string {
  const safeValue = value ?? '';
  const formulaSafe = /^[=+\-@\t\r]/.test(safeValue) ? `'${safeValue}` : safeValue;
  return `"${formulaSafe.replace(/"/g, '""')}"`;
}

function csvPerson(person: AdminDirectoryPerson): (string | null)[] {
  const attendance = person.attendance[0];
  const followUp = person.followUps[0];
  return [
    person.stfCode,
    person.fullName,
    person.phone,
    person.bacenta.governor.area.name,
    person.bacenta.name,
    person.bacenta.governor.service.name,
    person.bacenta.governor.displayName,
    person.isFirstTimer ? 'Yes' : 'No',
    attendance ? `${attendance.present ? 'Present' : 'Absent'} (${attendance.session.sundayDate.toISOString().slice(0, 10)})` : 'Not recorded',
    followUp?.status ?? 'None',
    'Not classified',
  ];
}

@Injectable()
export class PeopleService {
  constructor(private readonly prisma: PrismaService) {}

  private assertSuperAdmin(actor: AuthenticatedUser): void {
    if (actor.roleName !== 'SUPER_ADMIN' || actor.scope.type !== 'ALL') {
      throw new ForbiddenException('Only Super Admins can access the people administration directory.');
    }
  }

  private directoryWhere(query: AdminPeopleDirectoryQueryDto): Prisma.PersonWhereInput {
    const conditions: Prisma.PersonWhereInput[] = [];
    if (query.search?.trim()) {
      const search = query.search.trim();
      conditions.push({
        OR: [
          { fullName: { contains: search, mode: 'insensitive' } },
          { stfCode: { contains: search, mode: 'insensitive' } },
          { phone: { contains: search } },
        ],
      });
    }
    if (query.isFirstTimer !== undefined) conditions.push({ isFirstTimer: query.isFirstTimer });
    if (query.areaId) conditions.push({ bacenta: { governor: { areaId: query.areaId } } });
    if (query.governorId) conditions.push({ bacenta: { governorId: query.governorId } });
    if (query.bacentaId) conditions.push({ bacentaId: query.bacentaId });

    const createdAt = this.dateRange(query.dateFrom, query.dateTo);
    if (createdAt) conditions.push({ createdAt });

    return conditions.length ? { AND: conditions } : {};
  }

  private dateRange(dateFrom?: string, dateTo?: string): Prisma.DateTimeFilter | undefined {
    if (!dateFrom && !dateTo) return undefined;
    if (!dateFrom || !dateTo) {
      throw new BadRequestException('Both dateFrom and dateTo are required when filtering by registration date.');
    }
    const gte = new Date(dateFrom);
    const lte = new Date(dateTo);
    lte.setUTCHours(23, 59, 59, 999);
    if (Number.isNaN(gte.getTime()) || Number.isNaN(lte.getTime()) || gte > lte) {
      throw new BadRequestException('The registration date range is invalid.');
    }
    return { gte, lte };
  }

  private directoryOrderBy(sort?: AdminPeopleDirectoryQueryDto['sort']): Prisma.PersonOrderByWithRelationInput {
    switch (sort) {
      case 'OLDEST': return { createdAt: 'asc' };
      case 'NAME_ASC': return { fullName: 'asc' };
      case 'NAME_DESC': return { fullName: 'desc' };
      case 'NEWEST':
      default: return { createdAt: 'desc' };
    }
  }

  async findAdminDirectory(
    actor: AuthenticatedUser,
    query: AdminPeopleDirectoryQueryDto,
  ): Promise<PaginatedResult<AdminDirectoryPerson>> {
    this.assertSuperAdmin(actor);
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const where = this.directoryWhere(query);
    const [total, items] = await Promise.all([
      this.prisma.person.count({ where }),
      this.prisma.person.findMany({
        where,
        include: ADMIN_DIRECTORY_INCLUDE,
        orderBy: [this.directoryOrderBy(query.sort), { id: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return { items, total, page, pageSize, totalPages: Math.ceil(total / pageSize) };
  }

  async firstTimerSummary(actor: AuthenticatedUser, query: FirstTimerSummaryQueryDto) {
    this.assertSuperAdmin(actor);
    const createdAt = this.dateRange(query.dateFrom, query.dateTo);
    if (!createdAt) throw new BadRequestException('A registration date range is required.');

    const regionConditions: Prisma.PersonWhereInput[] = [{ isFirstTimer: true }];
    if (query.areaId) regionConditions.push({ bacenta: { governor: { areaId: query.areaId } } });
    if (query.governorId) regionConditions.push({ bacenta: { governorId: query.governorId } });
    if (query.bacentaId) regionConditions.push({ bacentaId: query.bacentaId });
    const regionWhere: Prisma.PersonWhereInput = { AND: regionConditions };
    const followUpPersonWhere: Prisma.FollowUpWhereInput = { person: { is: regionWhere } };
    const [total, registeredInRange, outstanding, completed] = await Promise.all([
      this.prisma.person.count({ where: regionWhere }),
      this.prisma.person.count({ where: { AND: [regionWhere, { createdAt }] } }),
      this.prisma.followUp.findMany({
        where: { AND: [followUpPersonWhere, { status: { in: ['OPEN', 'OVERDUE'] } }] },
        select: { personId: true },
        distinct: ['personId'],
      }),
      this.prisma.followUp.findMany({
        where: { AND: [followUpPersonWhere, { status: 'DONE' }] },
        select: { personId: true },
        distinct: ['personId'],
      }),
    ]);

    return {
      total,
      registeredInRange,
      withOutstandingFollowUps: outstanding.length,
      withCompletedFollowUps: completed.length,
    };
  }

  async exportAdminDirectory(actor: AuthenticatedUser, query: AdminPeopleDirectoryQueryDto): Promise<string> {
    this.assertSuperAdmin(actor);
    const where = this.directoryWhere(query);
    const columns = [
      'STF Code', 'Full Name', 'Phone', 'Area', 'Bacenta', 'Service', 'Governor',
      'First Timer', 'Latest Attendance', 'Latest Follow-up', 'Classification',
    ];
    const lines = [columns.map(csvCell).join(',')];
    const batchSize = 500;
    let skip = 0;

    while (true) {
      const people = await this.prisma.person.findMany({
        where,
        include: ADMIN_DIRECTORY_INCLUDE,
        orderBy: [this.directoryOrderBy(query.sort), { id: 'asc' }],
        skip,
        take: batchSize,
      });
      if (!people.length) break;

      for (const person of people) {
        lines.push(csvPerson(person).map(csvCell).join(','));
      }
      if (people.length < batchSize) break;
      skip += batchSize;
    }

    return `${lines.join('\r\n')}\r\n`;
  }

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
      include: { governor: { include: { area: true, service: true } } },
    });
    if (!bacenta) throw new NotFoundException(`Bacenta ${dto.bacentaId} does not exist.`);
    if (!bacenta.isActive || !bacenta.governor.isActive || !bacenta.governor.area.isActive || !bacenta.governor.service.isActive) {
      throw new ConflictException('A person must be assigned to an active Bacenta, Governor, Area and Service.');
    }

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
      include: { bacenta: { include: { governor: { include: { area: true, service: true } } } } },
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
        if (!targetBacenta.isActive || !targetBacenta.governor.isActive || !targetBacenta.governor.area.isActive || !targetBacenta.governor.service.isActive) {
          throw new ConflictException('A person must be assigned to an active Bacenta, Governor, Area and Service.');
        }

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
