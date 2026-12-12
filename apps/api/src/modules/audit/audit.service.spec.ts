import { ForbiddenException } from '@nestjs/common';
import { AuditService } from './audit.service';
import { AuthenticatedUser } from '../../common/types/authenticated-user.type';

function makeFakePrisma() {
  return {
    auditLog: { findMany: jest.fn().mockResolvedValue([]), count: jest.fn().mockResolvedValue(0) },
    governor: { findMany: jest.fn().mockResolvedValue([{ id: 'governor-own' }]) },
    bacenta: { findMany: jest.fn().mockResolvedValue([{ id: 'bacenta-own' }]) },
    person: { findMany: jest.fn().mockResolvedValue([{ id: 'person-own' }]) },
    attendanceSession: { findMany: jest.fn().mockResolvedValue([{ id: 'session-own' }]) },
    followUp: { findMany: jest.fn().mockResolvedValue([{ id: 'follow-up-own' }]) },
    user: { findMany: jest.fn().mockResolvedValue([{ id: 'user-own' }]) },
  };
}

const superAdmin: AuthenticatedUser = {
  userId: 'admin-1',
  roleId: 'r-admin',
  roleName: 'SUPER_ADMIN',
  permissions: ['audit:view:all'],
  scope: { type: 'ALL' },
};
const overseer: AuthenticatedUser = {
  userId: 'overseer-1',
  roleId: 'r-overseer',
  roleName: 'OVERSEER',
  permissions: ['audit:view:own_area'],
  scope: { type: 'AREA', areaId: 'area-1' },
};
const governor: AuthenticatedUser = {
  userId: 'gov-1',
  roleId: 'r-governor',
  roleName: 'GOVERNOR',
  permissions: [],
  scope: { type: 'GOVERNOR', governorId: 'gov-A' },
};
const leader: AuthenticatedUser = {
  userId: 'leader-1',
  roleId: 'r-leader',
  roleName: 'LEADER',
  permissions: [],
  scope: { type: 'BACENTA', bacentaId: 'bacenta-A' },
};

describe('AuditService', () => {
  it('allows SUPER_ADMIN to list global audit logs', async () => {
    const fakePrisma: any = makeFakePrisma();
    const service = new AuditService(fakePrisma);
    await expect(service.listForUser(superAdmin)).resolves.toEqual({
      items: [],
      total: 0,
      page: 1,
      pageSize: 100,
      totalPages: 0,
    });
    expect(fakePrisma.auditLog.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: {} }));
    expect(fakePrisma.governor.findMany).not.toHaveBeenCalled();
  });

  it('restricts OVERSEER queries to the actor Area and related entities server-side', async () => {
    const fakePrisma: any = makeFakePrisma();
    const service = new AuditService(fakePrisma);
    await service.listForUser(overseer, {
      action: 'PERSON_UPDATED',
      entityType: 'Person',
      userId: 'user-from-another-area',
    });

    const query = fakePrisma.auditLog.findMany.mock.calls[0][0];
    const areaClause = query.where.AND.find((condition: any) => Array.isArray(condition.OR));
    expect(query.where.AND).toContainEqual({ action: 'PERSON_UPDATED' });
    expect(query.where.AND).toContainEqual({ entityType: 'Person' });
    expect(query.where.AND).toContainEqual({ userId: 'user-from-another-area' });
    expect(areaClause.OR).toEqual(expect.arrayContaining([
      { entityType: 'Area', entityId: 'area-1' },
      { entityType: 'Governor', entityId: { in: ['governor-own'] } },
      { entityType: 'Bacenta', entityId: { in: ['bacenta-own'] } },
      { entityType: 'Person', entityId: { in: ['person-own'] } },
      { entityType: 'AttendanceSession', entityId: { in: ['session-own'] } },
      { entityType: 'FollowUp', entityId: { in: ['follow-up-own'] } },
      { entityType: 'User', entityId: { in: ['user-own'] } },
      { userId: { in: ['user-own'] } },
    ]));
    expect(areaClause.OR).not.toContainEqual({ entityId: 'another-area-entity' });
    expect(fakePrisma.governor.findMany).toHaveBeenCalledWith({
      where: { areaId: 'area-1' },
      select: { id: true },
    });
  });

  it('scopes audit filter options to the Overseer Area', async () => {
    const fakePrisma: any = makeFakePrisma();
    const service = new AuditService(fakePrisma);
    await service.listFilterOptions(overseer);

    const [actionsQuery, entitiesQuery] = fakePrisma.auditLog.findMany.mock.calls;
    expect(actionsQuery[0].where.OR).toContainEqual({ entityType: 'Area', entityId: 'area-1' });
    expect(entitiesQuery[0].where).toEqual(actionsQuery[0].where);
  });

  it.each([governor, leader])('rejects unauthorized %s audit access before querying', async (actor) => {
    const fakePrisma: any = makeFakePrisma();
    const service = new AuditService(fakePrisma);
    await expect(service.listForUser(actor)).rejects.toThrow(ForbiddenException);
    expect(fakePrisma.auditLog.findMany).not.toHaveBeenCalled();
    expect(fakePrisma.governor.findMany).not.toHaveBeenCalled();
  });

  it('rejects a scoped user missing the own-Area permission', async () => {
    const fakePrisma: any = makeFakePrisma();
    const service = new AuditService(fakePrisma);
    await expect(service.listForUser({ ...overseer, permissions: [] })).rejects.toThrow(ForbiddenException);
    expect(fakePrisma.auditLog.findMany).not.toHaveBeenCalled();
  });

  it('builds AND-combined Super Admin filters', async () => {
    const fakePrisma: any = makeFakePrisma();
    const service = new AuditService(fakePrisma);
    await service.listForUser(superAdmin, { action: 'USER_CREATED', entityType: 'User' });
    const callArgs = fakePrisma.auditLog.findMany.mock.calls[0][0];
    expect(callArgs.where.AND).toContainEqual({ action: 'USER_CREATED' });
    expect(callArgs.where.AND).toContainEqual({ entityType: 'User' });
  });

  it('caps the take parameter at 500 even if a larger value is requested', async () => {
    const fakePrisma: any = makeFakePrisma();
    const service = new AuditService(fakePrisma);
    await service.listForUser(superAdmin, {}, 10000, 1, 10000);
    const callArgs = fakePrisma.auditLog.findMany.mock.calls[0][0];
    expect(callArgs.take).toBe(500);
  });

  it('queries with no filter (empty object where) when no criteria are given', async () => {
    const fakePrisma: any = makeFakePrisma();
    const service = new AuditService(fakePrisma);
    await service.listForUser(superAdmin, {});
    const callArgs = fakePrisma.auditLog.findMany.mock.calls[0][0];
    expect(callArgs.where).toEqual({});
  });

  it('returns a bounded activity projection without audit metadata', async () => {
    const fakePrisma: any = makeFakePrisma();
    const service = new AuditService(fakePrisma);

    await service.listRecentDashboardActivity(superAdmin, 50);

    const callArgs = fakePrisma.auditLog.findMany.mock.calls[0][0];
    expect(callArgs.where.action.in).toContain('PERSON_CREATED');
    expect(callArgs.take).toBe(20);
    expect(callArgs.select).not.toHaveProperty('metadata');
    expect(callArgs.select.user.select).toEqual({ email: true, phone: true });
  });

  it('rejects scoped users from the unscoped dashboard activity feed', async () => {
    const fakePrisma: any = makeFakePrisma();
    const service = new AuditService(fakePrisma);

    await expect(service.listRecentDashboardActivity(overseer)).rejects.toThrow(ForbiddenException);
    expect(fakePrisma.auditLog.findMany).not.toHaveBeenCalled();
  });
});
