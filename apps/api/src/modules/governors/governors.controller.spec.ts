import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { GovernorsController } from './governors.controller';

describe('GovernorsController management authorization', () => {
  const guard = new PermissionsGuard(new Reflector());
  const contextFor = (handler: Function, permissions: string[]) => ({
    getHandler: () => handler,
    getClass: () => GovernorsController,
    switchToHttp: () => ({ getRequest: () => ({ user: { userId: 'actor-1', permissions } }) }),
  }) as any;

  it.each([
    GovernorsController.prototype.update,
    GovernorsController.prototype.deactivate,
  ])('requires Governor management permission on %s', (handler) => {
    expect(() => guard.canActivate(contextFor(handler, ['governor:view:all']))).toThrow(ForbiddenException);
    expect(guard.canActivate(contextFor(handler, ['governor:manage']))).toBe(true);
  });

  it('keeps Governor creation on the existing governor:create permission', () => {
    expect(() => guard.canActivate(contextFor(GovernorsController.prototype.create, ['governor:manage']))).toThrow(ForbiddenException);
    expect(guard.canActivate(contextFor(GovernorsController.prototype.create, ['governor:create']))).toBe(true);
  });

  it('still allows scoped read permission on GET routes', () => {
    expect(guard.canActivate(contextFor(GovernorsController.prototype.findAll, ['governor:view:own']))).toBe(true);
    expect(guard.canActivate(contextFor(GovernorsController.prototype.findOne, ['governor:view:own']))).toBe(true);
  });
});
