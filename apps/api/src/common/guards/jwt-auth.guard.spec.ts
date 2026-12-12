import { ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthenticatedUser } from '../types/authenticated-user.type';
import { JwtAuthGuard } from './jwt-auth.guard';
import { AuthController } from '../../modules/auth/auth.controller';

const roleUsers: AuthenticatedUser[] = [
  { userId: 'admin', roleId: 'admin-role', roleName: 'SUPER_ADMIN', permissions: [], scope: { type: 'ALL' } },
  { userId: 'overseer', roleId: 'overseer-role', roleName: 'OVERSEER', permissions: [], scope: { type: 'AREA', areaId: 'area-1' } },
  { userId: 'governor', roleId: 'governor-role', roleName: 'GOVERNOR', permissions: [], scope: { type: 'GOVERNOR', governorId: 'governor-1' } },
  { userId: 'leader', roleId: 'leader-role', roleName: 'LEADER', permissions: [], scope: { type: 'BACENTA', bacentaId: 'bacenta-1' } },
];

function contextFor(handler: Function): ExecutionContext {
  return {
    getHandler: () => handler,
    getClass: () => AuthController,
  } as unknown as ExecutionContext;
}

describe('JwtAuthGuard forced password change', () => {
  const guard = new JwtAuthGuard(new Reflector());
  const protectedHandler = () => undefined;

  it.each(roleUsers)('blocks ordinary protected routes for a forced-change %s', (user) => {
    expect(() => guard.handleRequest(null, { ...user, mustChangePassword: true }, null, contextFor(protectedHandler)))
      .toThrow(ForbiddenException);
  });

  it.each(roleUsers)('preserves ordinary access for a normal %s', (user) => {
    expect(guard.handleRequest(null, { ...user, mustChangePassword: false }, null, contextFor(protectedHandler)))
      .toMatchObject({ userId: user.userId, mustChangePassword: false });
  });

  it.each(['changePassword', 'me'] as const)('allows the authentication %s operation', (method) => {
    const handler = AuthController.prototype[method];
    expect(guard.handleRequest(null, { ...roleUsers[0], mustChangePassword: true }, null, contextFor(handler)))
      .toMatchObject({ userId: roleUsers[0].userId, mustChangePassword: true });
  });

  it('rejects a request without an authenticated user', () => {
    expect(() => guard.handleRequest(null, undefined, null, contextFor(protectedHandler))).toThrow(UnauthorizedException);
  });
});
