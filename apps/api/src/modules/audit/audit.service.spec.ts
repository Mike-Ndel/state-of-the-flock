import { ForbiddenException } from '@nestjs/common';
import { AuditService } from './audit.service';
import { AuthenticatedUser } from '../../common/types/authenticated-user.type';

function makeFakePrisma() {
  return { auditLog: { findMany: jest.fn().mockResolvedValue([]) } };
}

const superAdmin: AuthenticatedUser = { userId: 'admin-1', roleId: 'r-admin', roleName: 'SUPER_ADMIN', permissions: ['audit:view:all'], scope: { type: 'ALL' } };
const overseer: AuthenticatedUser = { userId: 'overseer-1', roleId: 'r-overseer', roleName: 'OVERSEER', permissions: ['audit:view:own_area'], scope: { type: 'AREA', areaId: 'area-1' } };
const governor: AuthenticatedUser = { userId: 'gov-1', roleId: 'r-governor', roleName: 'GOVERNOR', permissions: [], scope: { type: 'GOVERNOR', governorId: 'gov-A' } };

describe('AuditService', () => {
  it('allows SUPER_ADMIN to list audit logs', async () => {
    const fakePrisma: any = makeFakePrisma();
    const service = new AuditService(fakePrisma);
    await expect(service.listForUser(superAdmin)).resolves.toEqual([]);
  });

  it('rejects an OVERSEER — audit log scoping by Area is not implemented, and this is enforced rather than silently returning wrong data', async () => {
    const fakePrisma: any = makeFakePrisma();
    const service = new AuditService(fakePrisma);
    await expect(service.listForUser(overseer)).rejects.toThrow(ForbiddenException);
    expect(fakePrisma.auditLog.findMany).not.toHaveBeenCalled();
  });

  it('rejects a GOVERNOR outright', async () => {
    const fakePrisma: any = makeFakePrisma();
    const service = new AuditService(fakePrisma);
    await expect(service.listForUser(governor)).rejects.toThrow(ForbiddenException);
  });

  it('builds real AND-combined filters from provided criteria', async () => {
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
    await service.listForUser(superAdmin, {}, 10000);
    const callArgs = fakePrisma.auditLog.findMany.mock.calls[0][0];
    expect(callArgs.take).toBe(500);
  });

  it('queries with no filter (empty object where) when no criteria are given, not an empty AND array', async () => {
    const fakePrisma: any = makeFakePrisma();
    const service = new AuditService(fakePrisma);
    await service.listForUser(superAdmin, {});
    const callArgs = fakePrisma.auditLog.findMany.mock.calls[0][0];
    expect(callArgs.where).toEqual({});
  });
});
