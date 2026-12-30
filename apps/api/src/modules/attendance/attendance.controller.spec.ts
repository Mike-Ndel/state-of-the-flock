import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { AttendanceController } from './attendance.controller';

describe('AttendanceController cancellation authorization', () => {
  const guard = new PermissionsGuard(new Reflector());
  const contextFor = (handler: Function, permissions: string[]) => ({
    getHandler: () => handler,
    getClass: () => AttendanceController,
    switchToHttp: () => ({ getRequest: () => ({ user: { userId: 'actor-1', permissions } }) }),
  }) as any;

  it('requires attendance:cancel for the cancellation route', () => {
    expect(() => guard.canActivate(contextFor(AttendanceController.prototype.cancel, ['attendance:review'])))
      .toThrow(ForbiddenException);
    expect(guard.canActivate(contextFor(AttendanceController.prototype.cancel, ['attendance:cancel']))).toBe(true);
  });
});
