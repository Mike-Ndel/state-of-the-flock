import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PermissionsGuard } from './permissions.guard';
import { PERMISSIONS_KEY } from '../decorators/permissions.decorator';
import { ANY_PERMISSIONS_KEY } from '../decorators/require-any-permission.decorator';
import { AuthenticatedUser } from '../types/authenticated-user.type';

function makeContext(
  user: AuthenticatedUser | undefined,
  requiredPermissions: string[] | undefined,
  requiredAnyPermissions?: string[] | undefined,
) {
  const reflector = new Reflector();
  jest.spyOn(reflector, 'getAllAndOverride').mockImplementation((key: any) => {
    if (key === PERMISSIONS_KEY) return requiredPermissions;
    if (key === ANY_PERMISSIONS_KEY) return requiredAnyPermissions;
    return undefined;
  });

  const context: any = {
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  };

  return { context, reflector };
}

const governorUser: AuthenticatedUser = {
  userId: 'u1',
  roleId: 'r-governor',
  roleName: 'GOVERNOR',
  permissions: ['attendance:record', 'attendance:submit'],
  scope: { type: 'GOVERNOR', governorId: 'gov-1' },
};

const superAdminUser: AuthenticatedUser = {
  userId: 'u2',
  roleId: 'r-admin',
  roleName: 'SUPER_ADMIN',
  permissions: ['user:create', 'user:deactivate', 'area:view:all'],
  scope: { type: 'ALL' },
};

describe('PermissionsGuard', () => {
  it('allows a route with no declared permission requirement', () => {
    const { context, reflector } = makeContext(governorUser, undefined);
    const guard = new PermissionsGuard(reflector);
    expect(guard.canActivate(context)).toBe(true);
  });

  it('rejects an unauthenticated request when permissions are required', () => {
    const { context, reflector } = makeContext(undefined, ['user:create']);
    const guard = new PermissionsGuard(reflector);
    expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
  });

  it('rejects a GOVERNOR calling a SUPER_ADMIN-only route (user:create)', () => {
    const { context, reflector } = makeContext(governorUser, ['user:create']);
    const guard = new PermissionsGuard(reflector);
    expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
  });

  it('allows a SUPER_ADMIN calling user:create', () => {
    const { context, reflector } = makeContext(superAdminUser, ['user:create']);
    const guard = new PermissionsGuard(reflector);
    expect(guard.canActivate(context)).toBe(true);
  });

  it('allows a GOVERNOR calling attendance:submit (their own permission)', () => {
    const { context, reflector } = makeContext(governorUser, ['attendance:submit']);
    const guard = new PermissionsGuard(reflector);
    expect(guard.canActivate(context)).toBe(true);
  });

  it('rejects when only SOME of multiple AND-required permissions are held', () => {
    const { context, reflector } = makeContext(governorUser, ['attendance:submit', 'user:create']);
    const guard = new PermissionsGuard(reflector);
    expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
  });

  describe('RequireAnyPermission (OR semantics)', () => {
    const overseerUser: AuthenticatedUser = {
      userId: 'u3',
      roleId: 'r-overseer',
      roleName: 'OVERSEER',
      permissions: ['area:view:own'],
      scope: { type: 'AREA', areaId: 'area-1' },
    };

    it('allows a SUPER_ADMIN holding area:view:all when route accepts EITHER tier', () => {
      const { context, reflector } = makeContext(superAdminUser, undefined, ['area:view:all', 'area:view:own']);
      const guard = new PermissionsGuard(reflector);
      expect(guard.canActivate(context)).toBe(true);
    });

    it('allows an OVERSEER holding only area:view:own when route accepts EITHER tier', () => {
      const { context, reflector } = makeContext(overseerUser, undefined, ['area:view:all', 'area:view:own']);
      const guard = new PermissionsGuard(reflector);
      expect(guard.canActivate(context)).toBe(true);
    });

    it('rejects a GOVERNOR holding neither tier permission', () => {
      const { context, reflector } = makeContext(governorUser, undefined, ['area:view:all', 'area:view:own']);
      const guard = new PermissionsGuard(reflector);
      expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
    });
  });
});
