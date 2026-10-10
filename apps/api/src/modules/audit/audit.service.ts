import { ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuthenticatedUser } from '../../common/types/authenticated-user.type';

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * SUPER_ADMIN only for now. AuditLog rows only store userId/action/
   * entityType/entityId/metadata — there is no stored areaId/governorId/
   * bacentaId on the log row itself, and no reliable join exists back to
   * "what Area was this action scoped to at the time" for every action
   * type. Restricted to SUPER_ADMIN until a real scoping strategy for
   * audit entries is designed — a genuine, flagged limitation.
   */
  async listForUser(
    actor: AuthenticatedUser,
    filters: { action?: string; entityType?: string; userId?: string; dateFrom?: string; dateTo?: string } = {},
    take = 100,
  ) {
    if (actor.scope.type !== 'ALL') {
      throw new ForbiddenException('Audit log access is currently restricted to Super Admin.');
    }

    const conditions: any[] = [];
    if (filters.action) conditions.push({ action: filters.action });
    if (filters.entityType) conditions.push({ entityType: filters.entityType });
    if (filters.userId) conditions.push({ userId: filters.userId });
    if (filters.dateFrom || filters.dateTo) {
      const dateCond: any = {};
      if (filters.dateFrom) dateCond.gte = new Date(filters.dateFrom);
      if (filters.dateTo) dateCond.lte = new Date(filters.dateTo);
      conditions.push({ createdAt: dateCond });
    }

    return this.prisma.auditLog.findMany({
      where: conditions.length > 0 ? { AND: conditions } : {},
      include: { user: { select: { id: true, email: true, phone: true } } },
      orderBy: { createdAt: 'desc' },
      take: Math.min(take, 500),
    });
  }

  async listFilterOptions(actor: AuthenticatedUser) {
    if (actor.scope.type !== 'ALL') {
      throw new ForbiddenException('Audit log access is currently restricted to Super Admin.');
    }
    const [actions, entityTypes] = await Promise.all([
      this.prisma.auditLog.findMany({ distinct: ['action'], select: { action: true } }),
      this.prisma.auditLog.findMany({ distinct: ['entityType'], select: { entityType: true } }),
    ]);
    return {
      actions: actions.map((a: { action: string }) => a.action),
      entityTypes: entityTypes.map((e: { entityType: string }) => e.entityType),
    };
  }
}
