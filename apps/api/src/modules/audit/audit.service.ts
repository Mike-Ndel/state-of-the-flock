import { ForbiddenException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuthenticatedUser } from '../../common/types/authenticated-user.type';

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async listForUser(
    actor: AuthenticatedUser,
    filters: { action?: string; entityType?: string; userId?: string; dateFrom?: string; dateTo?: string } = {},
    take = 100,
    page = 1,
    pageSize = 100,
  ) {
    this.assertAuditPermission(actor);

    const conditions: Prisma.AuditLogWhereInput[] = [];
    if (filters.action) conditions.push({ action: filters.action });
    if (filters.entityType) conditions.push({ entityType: filters.entityType });
    if (filters.userId) conditions.push({ userId: filters.userId });
    if (filters.dateFrom || filters.dateTo) {
      const dateCond: Prisma.DateTimeFilter = {};
      if (filters.dateFrom) dateCond.gte = new Date(filters.dateFrom);
      if (filters.dateTo) dateCond.lte = new Date(filters.dateTo);
      conditions.push({ createdAt: dateCond });
    }

    const scope = await this.areaScopeWhere(actor);
    if (scope) conditions.push(scope);

    const normalizedPage = Number.isInteger(page) && page > 0 ? page : 1;
    const normalizedPageSize = Number.isInteger(pageSize) ? Math.min(Math.max(pageSize, 1), 500) : 100;
    const where = conditions.length > 0 ? { AND: conditions } : {};
    const [items, total] = await Promise.all([
      this.prisma.auditLog.findMany({
      where: conditions.length > 0 ? { AND: conditions } : {},
      include: { user: { select: { id: true, email: true, phone: true } } },
      orderBy: { createdAt: 'desc' },
      skip: (normalizedPage - 1) * normalizedPageSize,
      take: normalizedPageSize,
      }),
      this.prisma.auditLog.count({ where }),
    ]);
    return {
      items,
      total,
      page: normalizedPage,
      pageSize: normalizedPageSize,
      totalPages: Math.ceil(total / normalizedPageSize),
    };
  }

  async listRecentDashboardActivity(actor: AuthenticatedUser, take = 8) {
    if (actor.roleName !== 'SUPER_ADMIN' || actor.scope.type !== 'ALL' || !actor.permissions.includes('audit:view:all')) {
      throw new ForbiddenException('Audit log access is currently restricted to Super Admin.');
    }

    const actions = [
      'PERSON_CREATED', 'PERSON_UPDATED',
      'ATTENDANCE_SUBMITTED', 'ATTENDANCE_APPROVED', 'ATTENDANCE_RETURNED', 'ATTENDANCE_CANCELLED',
      'FOLLOW_UP_CREATED', 'FOLLOW_UP_UPDATED', 'FOLLOW_UP_COMPLETED',
      'USER_CREATED', 'USER_UPDATED', 'USER_DEACTIVATED',
      'AREA_CREATED', 'SERVICE_CREATED', 'GOVERNOR_CREATED', 'BACENTA_CREATED',
      'MIGRATION_DRY_RUN_STARTED', 'MIGRATION_ITEM_RESOLVED',
      'MIGRATION_IMPORT_COMPLETED', 'MIGRATION_IMPORT_PARTIAL', 'MIGRATION_IMPORT_FAILED',
    ];

    // Do not select metadata: audit metadata can contain operational values
    // that do not belong in a dashboard activity feed.
    return this.prisma.auditLog.findMany({
      where: { action: { in: actions } },
      select: {
        action: true,
        entityType: true,
        entityId: true,
        createdAt: true,
        user: { select: { email: true, phone: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: Math.min(Math.max(take, 1), 20),
    });
  }

  async listFilterOptions(actor: AuthenticatedUser) {
    this.assertAuditPermission(actor);
    const scope = await this.areaScopeWhere(actor);
    const where: Prisma.AuditLogWhereInput = scope ?? {};
    const [actions, entityTypes] = await Promise.all([
      this.prisma.auditLog.findMany({ where, distinct: ['action'], select: { action: true } }),
      this.prisma.auditLog.findMany({ where, distinct: ['entityType'], select: { entityType: true } }),
    ]);
    return {
      actions: actions.map((a: { action: string }) => a.action),
      entityTypes: entityTypes.map((e: { entityType: string }) => e.entityType),
    };
  }

  private assertAuditPermission(actor: AuthenticatedUser): void {
    const permitted = (actor.roleName === 'SUPER_ADMIN' &&
      actor.scope.type === 'ALL' &&
      actor.permissions.includes('audit:view:all'))
      || (actor.roleName === 'OVERSEER' &&
        actor.scope.type === 'AREA' &&
        actor.permissions.includes('audit:view:own_area'));
    if (!permitted) throw new ForbiddenException('Audit log access is not available for this account.');
  }

  private async areaScopeWhere(actor: AuthenticatedUser): Promise<Prisma.AuditLogWhereInput | undefined> {
    if (actor.roleName === 'SUPER_ADMIN' && actor.scope.type === 'ALL') return undefined;
    if (actor.roleName !== 'OVERSEER' || actor.scope.type !== 'AREA') {
      throw new ForbiddenException('Audit log access is not available for this account.');
    }

    const areaId = actor.scope.areaId;
    const governorRows = await this.prisma.governor.findMany({ where: { areaId }, select: { id: true } });
    const governorIds = governorRows.map((row) => row.id);
    const bacentaRows = await this.prisma.bacenta.findMany({
      where: { governorId: { in: governorIds } },
      select: { id: true },
    });
    const bacentaIds = bacentaRows.map((row) => row.id);

    const [userRows, people, sessions] = await Promise.all([
      this.prisma.user.findMany({
        where: {
          OR: [
            { areaId },
            { governorId: { in: governorIds } },
            { bacentaId: { in: bacentaIds } },
          ],
        },
        select: { id: true },
      }),
      this.prisma.person.findMany({ where: { bacentaId: { in: bacentaIds } }, select: { id: true } }),
      this.prisma.attendanceSession.findMany({ where: { bacentaId: { in: bacentaIds } }, select: { id: true } }),
    ]);
    const personIds = people.map((row) => row.id);
    const followUps = await this.prisma.followUp.findMany({
      where: { personId: { in: personIds } },
      select: { id: true },
    });

    const areaEvents: Prisma.AuditLogWhereInput[] = [
      { entityType: 'Area', entityId: areaId },
      { userId: { in: userRows.map((row) => row.id) } },
    ];
    const scopedEntityIds: Array<[string, string[]]> = [
      ['Governor', governorIds],
      ['Bacenta', bacentaIds],
      ['Person', personIds],
      ['AttendanceSession', sessions.map((row) => row.id)],
      ['FollowUp', followUps.map((row) => row.id)],
      ['User', userRows.map((row) => row.id)],
    ];
    for (const [entityType, entityIds] of scopedEntityIds) {
      if (entityIds.length > 0) areaEvents.push({ entityType, entityId: { in: entityIds } });
    }

    return { OR: areaEvents };
  }
}
