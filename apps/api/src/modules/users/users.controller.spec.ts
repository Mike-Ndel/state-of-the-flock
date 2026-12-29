// Mock bcrypt before any imports — the bridge VM runs Linux but
// node_modules/bcrypt has Windows-compiled native bindings.
// The controller doesn't use bcrypt, but it transitively imports
// users.service.ts which does.
jest.mock('bcrypt', () => ({
  hash: jest.fn().mockResolvedValue('$2b$10$mockedhash'),
  compare: jest.fn().mockResolvedValue(false),
}));

import { Reflector } from '@nestjs/core';
import { UsersController } from './users.controller';
import { PERMISSIONS_KEY } from '../../common/decorators/permissions.decorator';
import { AuthenticatedUser } from '../../common/types/authenticated-user.type';

// ── Helpers ──────────────────────────────────────────────────

const superAdmin: AuthenticatedUser = {
  userId: 'admin-1',
  roleId: 'r-admin',
  roleName: 'SUPER_ADMIN',
  permissions: ['user:view:all', 'user:create', 'user:deactivate'],
  scope: { type: 'ALL' },
};

function makeFakeService() {
  return {
    listUsers: jest.fn().mockResolvedValue([]),
    getUserById: jest.fn().mockResolvedValue({ id: 'user-1' }),
    createUser: jest.fn(),
    updateUser: jest.fn(),
    deactivate: jest.fn(),
  };
}

// ── Delegation tests ─────────────────────────────────────────

describe('UsersController', () => {
  describe('list()', () => {
    it('delegates query DTO and authenticated actor to usersService.listUsers', async () => {
      const fakeService: any = makeFakeService();
      const controller = new UsersController(fakeService);
      const query = { roleName: 'GOVERNOR', isActive: 'true' };

      await controller.list(query as any, superAdmin);

      expect(fakeService.listUsers).toHaveBeenCalledTimes(1);
      expect(fakeService.listUsers).toHaveBeenCalledWith(superAdmin, query);
    });

    it('returns whatever the service returns (no transformation)', async () => {
      const expected = [{ id: 'u1' }, { id: 'u2' }];
      const fakeService: any = makeFakeService();
      fakeService.listUsers.mockResolvedValue(expected);
      const controller = new UsersController(fakeService);

      const result = await controller.list({} as any, superAdmin);
      expect(result).toBe(expected);
    });
  });

  describe('getById()', () => {
    it('delegates the ID and authenticated actor to usersService.getUserById', async () => {
      const fakeService: any = makeFakeService();
      const controller = new UsersController(fakeService);

      await controller.getById('user-42', superAdmin);

      expect(fakeService.getUserById).toHaveBeenCalledTimes(1);
      expect(fakeService.getUserById).toHaveBeenCalledWith(superAdmin, 'user-42');
    });

    it('returns whatever the service returns (no transformation)', async () => {
      const expected = { id: 'user-42', email: 'test@flc.org' };
      const fakeService: any = makeFakeService();
      fakeService.getUserById.mockResolvedValue(expected);
      const controller = new UsersController(fakeService);

      const result = await controller.getById('user-42', superAdmin);
      expect(result).toBe(expected);
    });
  });

  describe('update()', () => {
    it('delegates the account ID, contact DTO, and actor to usersService.updateUser', async () => {
      const fakeService: any = makeFakeService();
      const controller = new UsersController(fakeService);
      const dto = { email: 'new@example.test' };
      await controller.update('user-42', dto as any, superAdmin);
      expect(fakeService.updateUser).toHaveBeenCalledWith(superAdmin, 'user-42', dto);
    });
  });

  // ── Permission metadata tests ──────────────────────────────

  describe('permission metadata', () => {
    const reflector = new Reflector();

    it('GET /users (list) requires user:view:all', () => {
      const permissions = reflector.get<string[]>(
        PERMISSIONS_KEY,
        UsersController.prototype.list,
      );
      expect(permissions).toEqual(['user:view:all']);
    });

    it('GET /users/:id (getById) requires user:view:all', () => {
      const permissions = reflector.get<string[]>(
        PERMISSIONS_KEY,
        UsersController.prototype.getById,
      );
      expect(permissions).toEqual(['user:view:all']);
    });

    it('POST /users (create) requires user:create — not user:view:all', () => {
      const permissions = reflector.get<string[]>(
        PERMISSIONS_KEY,
        UsersController.prototype.create,
      );
      expect(permissions).toEqual(['user:create']);
      expect(permissions).not.toContain('user:view:all');
    });

    it('POST /users/:id/deactivate (deactivate) requires user:deactivate', () => {
      const permissions = reflector.get<string[]>(
        PERMISSIONS_KEY,
        UsersController.prototype.deactivate,
      );
      expect(permissions).toEqual(['user:deactivate']);
    });

    it('PATCH /users/:id (update) requires the existing Super Admin account-management permission', () => {
      expect(reflector.get<string[]>(PERMISSIONS_KEY, UsersController.prototype.update)).toEqual(['user:create']);
    });
  });
});
