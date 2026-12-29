import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AreasController } from './areas.controller';
import { PermissionsGuard } from '../../common/guards/permissions.guard';

describe('AreasController deletion authorization', () => {
  const contextFor = (permissions: string[]) => ({
    getHandler: () => AreasController.prototype.delete,
    getClass: () => AreasController,
    switchToHttp: () => ({ getRequest: () => ({ user: { userId: 'actor', permissions } }) }),
  }) as any;

  it('requires area:manage before calling the deletion route', () => {
    const guard = new PermissionsGuard(new Reflector());
    expect(() => guard.canActivate(contextFor(['area:view:all']))).toThrow(ForbiddenException);
  });

  it('allows a caller with area:manage and delegates to the service', async () => {
    const guard = new PermissionsGuard(new Reflector());
    expect(guard.canActivate(contextFor(['area:manage']))).toBe(true);

    const service = { delete: jest.fn().mockResolvedValue({ id: 'area-1' }) } as any;
    const controller = new AreasController(service);
    await expect(controller.delete('area-1', { userId: 'admin-1' } as any)).resolves.toEqual({ id: 'area-1' });
    expect(service.delete).toHaveBeenCalledWith('area-1', 'admin-1');
  });
});
