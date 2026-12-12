import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthenticatedUser } from '../../common/types/authenticated-user.type';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { ChurchServicesController } from './church-services.controller';

const serviceListHandler = ChurchServicesController.prototype.findAll;

function makeContext(user: AuthenticatedUser) {
  return {
    getHandler: () => serviceListHandler,
    getClass: () => ChurchServicesController,
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as any;
}

describe('GET /services authorization', () => {
  const guard = new PermissionsGuard(new Reflector());

  it.each([
    ['SUPER_ADMIN', ['service:manage'], { type: 'ALL' }],
    ['OVERSEER', ['governor:view:own'], { type: 'AREA', areaId: 'area-1' }],
    ['GOVERNOR', ['attendance:record'], { type: 'GOVERNOR', governorId: 'governor-1' }],
    ['LEADER', ['attendance:record'], { type: 'BACENTA', bacentaId: 'bacenta-1' }],
  ] as const)('allows the supported %s service-selection workflow', (roleName, permissions, scope) => {
    const user: AuthenticatedUser = {
      userId: 'synthetic-user',
      roleId: 'synthetic-role',
      roleName,
      permissions: [...permissions],
      scope,
    };

    expect(guard.canActivate(makeContext(user))).toBe(true);
  });

  it('rejects an authenticated user without a supported service-read permission', () => {
    const user: AuthenticatedUser = {
      userId: 'synthetic-user',
      roleId: 'synthetic-role',
      roleName: 'LEADER',
      permissions: [],
      scope: { type: 'BACENTA', bacentaId: 'bacenta-1' },
    };

    expect(() => guard.canActivate(makeContext(user))).toThrow(ForbiddenException);
  });
});
