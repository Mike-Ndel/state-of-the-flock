import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { PaginatedResult } from '../../common/types/paginated-result.type';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { ListUsersQueryDto } from './dto/list-users-query.dto';
import { AdminLeadershipDirectoryQueryDto } from './dto/admin-leadership-directory-query.dto';
import { AuthenticatedUser, OrgScope } from '../../common/types/authenticated-user.type';

function generateTemporaryPassword(): string {
  return crypto.randomBytes(9).toString('base64url');
}

/**
 * Safe select clause for user responses. NEVER returns passwordHash,
 * session tokens, or other secrets — this is the single place that
 * controls what leaves the API boundary for user records.
 */
const SAFE_USER_SELECT = {
  id: true,
  email: true,
  phone: true,
  isActive: true,
  mustChangePassword: true,
  createdAt: true,
  createdById: true,
  role: { select: { id: true, name: true } },
  governor: { select: { id: true, displayName: true, areaId: true } },
  area: { select: { id: true, name: true } },
  bacenta: { select: { id: true, name: true, governorId: true } },
} as const;

const LEADERSHIP_USER_SELECT = {
  id: true,
  email: true,
  phone: true,
  isActive: true,
  mustChangePassword: true,
  createdAt: true,
  createdById: true,
  role: { select: { id: true, name: true } },
  area: { select: { id: true, name: true } },
  governor: {
    select: {
      id: true,
      displayName: true,
      areaId: true,
      area: { select: { id: true, name: true } },
      service: { select: { id: true, name: true } },
    },
  },
  bacenta: {
    select: {
      id: true,
      name: true,
      governorId: true,
      governor: {
        select: {
          id: true,
          displayName: true,
          area: { select: { id: true, name: true } },
          service: { select: { id: true, name: true } },
        },
      },
    },
  },
} satisfies Prisma.UserSelect;

type LeadershipUser = Prisma.UserGetPayload<{ select: typeof LEADERSHIP_USER_SELECT }>;

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Lists user accounts visible to the acting user's organizational scope.
   *
   * SUPER_ADMIN (scope ALL) sees every account.
   * Non-SUPER_ADMIN roles: currently forbidden. If future milestones
   * open this to lower roles, it MUST filter through scopeWhereClause().
   */
  async listUsers(actor: AuthenticatedUser, query: ListUsersQueryDto) {
    if (actor.scope.type !== 'ALL') {
      throw new ForbiddenException('Only Super Admins can list user accounts.');
    }

    const where: Record<string, unknown> = {};

    // Role filter
    if (query.roleName) {
      where.role = { name: query.roleName };
    }

    // Active-status filter
    if (query.isActive !== undefined) {
      where.isActive = query.isActive === 'true';
    }

    // Free-text search: match against email, phone, or related entity names
    if (query.search) {
      const searchTerm = query.search.trim();
      if (searchTerm) {
        where.OR = [
          { email: { contains: searchTerm, mode: 'insensitive' } },
          { phone: { contains: searchTerm } },
          { governor: { displayName: { contains: searchTerm, mode: 'insensitive' } } },
          { area: { name: { contains: searchTerm, mode: 'insensitive' } } },
          { bacenta: { name: { contains: searchTerm, mode: 'insensitive' } } },
        ];
      }
    }

    return this.prisma.user.findMany({
      where,
      select: SAFE_USER_SELECT,
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  async listLeadershipDirectory(
    actor: AuthenticatedUser,
    query: AdminLeadershipDirectoryQueryDto,
  ): Promise<PaginatedResult<LeadershipUser>> {
    if (actor.roleName !== 'SUPER_ADMIN' || actor.scope.type !== 'ALL') {
      throw new ForbiddenException('Only Super Admins can access the leadership directory.');
    }

    const conditions: Prisma.UserWhereInput[] = [
      { role: { name: { in: ['OVERSEER', 'GOVERNOR', 'LEADER'] } } },
    ];
    if (query.roleName) conditions.push({ role: { name: query.roleName } });
    if (query.isActive !== undefined) conditions.push({ isActive: query.isActive });
    if (query.search?.trim()) {
      const search = query.search.trim();
      conditions.push({
        OR: [
          { email: { contains: search, mode: 'insensitive' } },
          { phone: { contains: search } },
          { governor: { is: { displayName: { contains: search, mode: 'insensitive' } } } },
          { area: { is: { name: { contains: search, mode: 'insensitive' } } } },
          { bacenta: { is: { name: { contains: search, mode: 'insensitive' } } } },
        ],
      });
    }
    if (query.areaId) {
      conditions.push({
        OR: [
          { areaId: query.areaId },
          { governor: { is: { areaId: query.areaId } } },
          { bacenta: { is: { governor: { is: { areaId: query.areaId } } } } },
        ],
      });
    }
    if (query.serviceId) {
      conditions.push({
        OR: [
          { governor: { is: { serviceId: query.serviceId } } },
          { bacenta: { is: { governor: { is: { serviceId: query.serviceId } } } } },
        ],
      });
    }
    if (query.bacentaId) {
      conditions.push({
        OR: [
          { bacentaId: query.bacentaId },
          { governor: { is: { bacentas: { some: { id: query.bacentaId } } } } },
          { area: { is: { governors: { some: { bacentas: { some: { id: query.bacentaId } } } } } } },
        ],
      });
    }

    const where: Prisma.UserWhereInput = { AND: conditions };
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const orderBy: Prisma.UserOrderByWithRelationInput = query.sort === 'OLDEST'
      ? { createdAt: 'asc' }
      : { createdAt: 'desc' };
    const [total, items] = await Promise.all([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({
        where,
        select: LEADERSHIP_USER_SELECT,
        orderBy: [orderBy, { id: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return { items, total, page, pageSize, totalPages: Math.ceil(total / pageSize) };
  }

  /**
   * Retrieves a single user account by ID.
   *
   * Enforces organizational scope: a non-SUPER_ADMIN user cannot
   * retrieve accounts outside their own scope boundary, which prevents
   * information disclosure via ID guessing/enumeration.
   */
  async getUserById(actor: AuthenticatedUser, userId: string) {
    if (actor.scope.type !== 'ALL') {
      throw new ForbiddenException('Only Super Admins can view user account details.');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: SAFE_USER_SELECT,
    });

    if (!user) {
      throw new NotFoundException('User not found.');
    }

    return user;
  }

  /** Update contact details only; account role and organization links remain unchanged. */
  async updateUser(actor: AuthenticatedUser, userId: string, dto: UpdateUserDto) {
    if (actor.roleName !== 'SUPER_ADMIN' || actor.scope.type !== 'ALL') {
      throw new ForbiddenException('Only Super Admins can edit user accounts.');
    }
    if (dto.email === undefined && dto.phone === undefined) {
      throw new BadRequestException('Provide an email or phone number to update.');
    }

    const current = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, phone: true },
    });
    if (!current) throw new NotFoundException('User not found.');

    const email = dto.email === undefined ? current.email : (dto.email?.trim() || null);
    const phone = dto.phone === undefined ? current.phone : (dto.phone?.trim() || null);
    if (!email && !phone) throw new BadRequestException('A user must have an email or a phone number.');

    const changedFields = [
      ...(email !== current.email ? ['email'] : []),
      ...(phone !== current.phone ? ['phone'] : []),
    ];
    if (changedFields.length === 0) {
      return this.prisma.user.findUnique({ where: { id: userId }, select: SAFE_USER_SELECT });
    }

    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      let updated: Prisma.UserGetPayload<{ select: typeof SAFE_USER_SELECT }>;
      try {
        updated = await tx.user.update({
          where: { id: userId },
          data: { email, phone },
          select: SAFE_USER_SELECT,
        });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          throw new ConflictException('A user with this email or phone number already exists.');
        }
        throw error;
      }
      await tx.auditLog.create({
        data: {
          userId: actor.userId,
          action: 'USER_UPDATED',
          entityType: 'User',
          entityId: userId,
          metadata: { changedFields },
        },
      });
      return updated;
    });
  }

  /**
   * Provisions a new user account. This is the ONLY way an account is
   * created in the system — there is no public registration endpoint
   * anywhere in the API. Callers reach this method exclusively through
   * a route guarded by @RequirePermissions('user:create'), which only
   * SUPER_ADMIN holds per the seeded role/permission matrix.
   */
  async createUser(dto: CreateUserDto, createdById: string) {
    if (!dto.email && !dto.phone) {
      throw new BadRequestException('A user must have an email or a phone number.');
    }

    const role = await this.prisma.role.findUnique({ where: { name: dto.roleName } });
    if (!role) throw new BadRequestException(`Unknown role: ${dto.roleName}`);

    this.assertScopeMatchesRole(dto);

    if (dto.email) {
      const existing = await this.prisma.user.findUnique({ where: { email: dto.email } });
      if (existing) throw new ConflictException('A user with this email already exists.');
    }
    if (dto.phone) {
      const existing = await this.prisma.user.findUnique({ where: { phone: dto.phone } });
      if (existing) throw new ConflictException('A user with this phone number already exists.');
    }

    if (dto.governorId) await this.assertExists('governor', dto.governorId);
    if (dto.areaId) await this.assertExists('area', dto.areaId);
    if (dto.bacentaId) await this.assertExists('bacenta', dto.bacentaId);

    const temporaryPassword = generateTemporaryPassword();
    const passwordHash = await bcrypt.hash(temporaryPassword, 12);

    const user = await this.prisma.user.create({
      data: {
        email: dto.email,
        phone: dto.phone,
        passwordHash,
        roleId: role.id,
        governorId: dto.governorId,
        areaId: dto.areaId,
        bacentaId: dto.bacentaId,
        mustChangePassword: true,
        createdById,
      },
      include: { role: true },
    });

    await this.prisma.auditLog.create({
      data: {
        userId: createdById,
        action: 'USER_CREATED',
        entityType: 'User',
        entityId: user.id,
        metadata: { roleName: dto.roleName, email: dto.email, phone: dto.phone },
      },
    });

    return {
      user: { id: user.id, email: user.email, phone: user.phone, role: user.role.name },
      temporaryPassword,
    };
  }

  async deactivate(userId: string, deactivatedById: string) {
    const user = await this.prisma.user.update({ where: { id: userId }, data: { isActive: false } });
    await this.prisma.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
    await this.prisma.auditLog.create({
      data: { userId: deactivatedById, action: 'USER_DEACTIVATED', entityType: 'User', entityId: user.id, metadata: {} },
    });
    return { success: true };
  }

  private assertScopeMatchesRole(dto: CreateUserDto) {
    const scopesProvided = [dto.governorId, dto.areaId, dto.bacentaId].filter(Boolean).length;

    switch (dto.roleName) {
      case 'SUPER_ADMIN':
        if (scopesProvided > 0) throw new BadRequestException('SUPER_ADMIN accounts must not have an org scope.');
        break;
      case 'OVERSEER':
        if (!dto.areaId || scopesProvided !== 1) throw new BadRequestException('OVERSEER accounts require exactly one areaId and no other scope.');
        break;
      case 'GOVERNOR':
        if (!dto.governorId || scopesProvided !== 1) throw new BadRequestException('GOVERNOR accounts require exactly one governorId and no other scope.');
        break;
      case 'LEADER':
        if (!dto.bacentaId || scopesProvided !== 1) throw new BadRequestException('LEADER accounts require exactly one bacentaId and no other scope.');
        break;
    }
  }

  private async assertExists(model: 'governor' | 'area' | 'bacenta', id: string) {
    if (model === 'area') {
      const area = await this.prisma.area.findUnique({ where: { id } });
      if (!area) throw new NotFoundException(`area ${id} does not exist.`);
      if (!area.isActive) throw new ConflictException('Cannot assign a user to an inactive area.');
      return;
    }

    if (model === 'governor') {
      const governor = await this.prisma.governor.findUnique({
        where: { id },
        include: { area: true, service: true },
      });
      if (!governor) throw new NotFoundException(`governor ${id} does not exist.`);
      if (!governor.isActive || !governor.area.isActive || !governor.service.isActive) {
        throw new ConflictException('Cannot assign a user to an inactive governor, Area or Service.');
      }
      return;
    }

    const bacenta = await this.prisma.bacenta.findUnique({
      where: { id },
      include: { governor: { include: { area: true, service: true } } },
    });
    if (!bacenta) throw new NotFoundException(`bacenta ${id} does not exist.`);
    if (!bacenta.isActive || !bacenta.governor.isActive || !bacenta.governor.area.isActive || !bacenta.governor.service.isActive) {
      throw new ConflictException('Cannot assign a user to an inactive Bacenta, Governor, Area or Service.');
    }
  }
}
