import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthenticatedUser } from '../../common/types/authenticated-user.type';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { ChurchServicesController } from './church-services.controller';

function makeContext(handler: Function, user: AuthenticatedUser) {
  return {
    getHandler: () => handler,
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

    expect(guard.canActivate(makeContext(ChurchServicesController.prototype.findAll, user))).toBe(true);
  });

  it('rejects an authenticated user without a supported service-read permission', () => {
    const user: AuthenticatedUser = {
      userId: 'synthetic-user',
      roleId: 'synthetic-role',
      roleName: 'LEADER',
      permissions: [],
      scope: { type: 'BACENTA', bacentaId: 'bacenta-1' },
    };

    expect(() => guard.canActivate(makeContext(ChurchServicesController.prototype.findAll, user))).toThrow(ForbiddenException);
  });

  it.each([
    ChurchServicesController.prototype.create,
    ChurchServicesController.prototype.adminDirectory,
    ChurchServicesController.prototype.update,
    ChurchServicesController.prototype.deactivate,
  ])('requires service:manage for Service administration route %s', (handler) => {
    const user: AuthenticatedUser = {
      userId: 'synthetic-user', roleId: 'synthetic-role', roleName: 'GOVERNOR',
      permissions: ['governor:view:own'], scope: { type: 'GOVERNOR', governorId: 'governor-1' },
    };
    expect(() => guard.canActivate(makeContext(handler, user))).toThrow(ForbiddenException);
  });
});
