import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { AuthenticatedUser } from '../../common/types/authenticated-user.type';
import { AuditController } from './audit.controller';

function contextFor(user: AuthenticatedUser, handler: Function) {
  return {
    getHandler: () => handler,
    getClass: () => AuditController,
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as any;
}

describe('AuditController permissions', () => {
  const guard = new PermissionsGuard(new Reflector());
  const actors: Array<[string, AuthenticatedUser, boolean]> = [
    ['SUPER_ADMIN', {
      userId: 'admin',
      roleId: 'admin-role',
      roleName: 'SUPER_ADMIN',
      permissions: ['audit:view:all'],
      scope: { type: 'ALL' },
    }, true],
    ['OVERSEER', {
      userId: 'overseer',
      roleId: 'overseer-role',
      roleName: 'OVERSEER',
      permissions: ['audit:view:own_area'],
      scope: { type: 'AREA', areaId: 'area-1' },
    }, true],
    ['GOVERNOR', {
      userId: 'governor',
      roleId: 'governor-role',
      roleName: 'GOVERNOR',
      permissions: [],
      scope: { type: 'GOVERNOR', governorId: 'governor-1' },
    }, false],
    ['LEADER', {
      userId: 'leader',
      roleId: 'leader-role',
      roleName: 'LEADER',
      permissions: [],
      scope: { type: 'BACENTA', bacentaId: 'bacenta-1' },
    }, false],
  ];

  it.each(actors)('enforces the audit permission for %s', (_role, user, allowed) => {
    const context = contextFor(user, AuditController.prototype.list);
    if (allowed) {
      expect(guard.canActivate(context)).toBe(true);
    } else {
      expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
    }
  });
});
