import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { BacentasController } from './bacentas.controller';

describe('BacentasController management authorization', () => {
  const guard = new PermissionsGuard(new Reflector());
  const contextFor = (handler: Function, permissions: string[]) => ({
    getHandler: () => handler,
    getClass: () => BacentasController,
    switchToHttp: () => ({ getRequest: () => ({ user: { userId: 'actor-1', permissions } }) }),
  }) as any;

  it('requires bacenta:create for creation', () => {
    expect(() => guard.canActivate(contextFor(BacentasController.prototype.create, ['bacenta:manage']))).toThrow(ForbiddenException);
    expect(guard.canActivate(contextFor(BacentasController.prototype.create, ['bacenta:create']))).toBe(true);
  });

  it.each([
    BacentasController.prototype.adminDirectory,
    BacentasController.prototype.closurePreview,
    BacentasController.prototype.update,
    BacentasController.prototype.deactivate,
  ])('requires bacenta:manage for administrative route %s', (handler) => {
    expect(() => guard.canActivate(contextFor(handler, ['bacenta:view:own']))).toThrow(ForbiddenException);
    expect(guard.canActivate(contextFor(handler, ['bacenta:manage']))).toBe(true);
  });
});
