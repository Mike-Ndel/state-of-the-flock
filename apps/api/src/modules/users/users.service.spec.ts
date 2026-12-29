// Mock bcrypt before any imports — the bridge VM runs Linux but
// node_modules/bcrypt has Windows-compiled native bindings.
// None of these tests exercise password hashing, so the mock is safe.
jest.mock('bcrypt', () => ({
  hash: jest.fn().mockResolvedValue('$2b$10$mockedhash'),
  compare: jest.fn().mockResolvedValue(false),
}));

import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { UsersService } from './users.service';
import { AuthenticatedUser } from '../../common/types/authenticated-user.type';

/* ------------------------------------------------------------------ */
/*  Test fixtures                                                      */
/* ------------------------------------------------------------------ */

const superAdmin: AuthenticatedUser = {
  userId: 'admin-1',
  roleId: 'r-admin',
  roleName: 'SUPER_ADMIN',
  permissions: ['user:view:all', 'user:create', 'user:deactivate'],
  scope: { type: 'ALL' },
};

const governor: AuthenticatedUser = {
  userId: 'gov-1',
  roleId: 'r-governor',
  roleName: 'GOVERNOR',
  permissions: ['attendance:record', 'attendance:submit'],
  scope: { type: 'GOVERNOR', governorId: 'gov-A' },
};

const overseer: AuthenticatedUser = {
  userId: 'overseer-1',
  roleId: 'r-overseer',
  roleName: 'OVERSEER',
  permissions: ['area:view:own'],
  scope: { type: 'AREA', areaId: 'area-1' },
};

const leader: AuthenticatedUser = {
  userId: 'leader-1',
  roleId: 'r-leader',
  roleName: 'LEADER',
  permissions: ['attendance:record'],
  scope: { type: 'BACENTA', bacentaId: 'bac-1' },
};

function makeSafeUser(overrides: Record<string, unknown> = {}) {
  return {
    id: 'user-1',
    email: 'test@flc.org',
    phone: '+237600000000',
    isActive: true,
    mustChangePassword: false,
    createdAt: new Date('2025-01-01'),
    createdById: 'admin-1',
    role: { id: 'r-governor', name: 'GOVERNOR' },
    governor: { id: 'gov-A', displayName: 'Ps Samuel', areaId: 'area-1' },
    area: null,
    bacenta: null,
    ...overrides,
  };
}

function makeFakePrisma(userList: unknown[] = [makeSafeUser()]) {
  return {
    user: {
      findMany: jest.fn().mockResolvedValue(userList),
      findUnique: jest.fn().mockImplementation(({ where }: { where: { id?: string } }) => {
        const found = userList.find((u: any) => u.id === where.id);
        return Promise.resolve(found ?? null);
      }),
    },
  };
}

/* ------------------------------------------------------------------ */
/*  listUsers                                                          */
/* ------------------------------------------------------------------ */

describe('UsersService.listUsers', () => {
  it('SUPER_ADMIN can list all users', async () => {
    const fakePrisma: any = makeFakePrisma();
    const service = new UsersService(fakePrisma);
    const result = await service.listUsers(superAdmin, {});
    expect(fakePrisma.user.findMany).toHaveBeenCalledTimes(1);
    expect(result).toHaveLength(1);
  });

  it('rejects GOVERNOR — non-SUPER_ADMIN cannot list users', async () => {
    const fakePrisma: any = makeFakePrisma();
    const service = new UsersService(fakePrisma);
    await expect(service.listUsers(governor, {})).rejects.toThrow(ForbiddenException);
    expect(fakePrisma.user.findMany).not.toHaveBeenCalled();
  });

  it('rejects OVERSEER — non-SUPER_ADMIN cannot list users', async () => {
    const fakePrisma: any = makeFakePrisma();
    const service = new UsersService(fakePrisma);
    await expect(service.listUsers(overseer, {})).rejects.toThrow(ForbiddenException);
  });

  it('rejects LEADER — non-SUPER_ADMIN cannot list users', async () => {
    const fakePrisma: any = makeFakePrisma();
    const service = new UsersService(fakePrisma);
    await expect(service.listUsers(leader, {})).rejects.toThrow(ForbiddenException);
  });

  it('passes roleName filter to Prisma where clause', async () => {
    const fakePrisma: any = makeFakePrisma();
    const service = new UsersService(fakePrisma);
    await service.listUsers(superAdmin, { roleName: 'GOVERNOR' });
    const callArgs = fakePrisma.user.findMany.mock.calls[0][0];
    expect(callArgs.where.role).toEqual({ name: 'GOVERNOR' });
  });

  it('passes isActive=true filter correctly', async () => {
    const fakePrisma: any = makeFakePrisma();
    const service = new UsersService(fakePrisma);
    await service.listUsers(superAdmin, { isActive: 'true' });
    const callArgs = fakePrisma.user.findMany.mock.calls[0][0];
    expect(callArgs.where.isActive).toBe(true);
  });

  it('passes isActive=false filter correctly', async () => {
    const fakePrisma: any = makeFakePrisma();
    const service = new UsersService(fakePrisma);
    await service.listUsers(superAdmin, { isActive: 'false' });
    const callArgs = fakePrisma.user.findMany.mock.calls[0][0];
    expect(callArgs.where.isActive).toBe(false);
  });

  it('passes search filter as OR clause across email, phone, and entity names', async () => {
    const fakePrisma: any = makeFakePrisma();
    const service = new UsersService(fakePrisma);
    await service.listUsers(superAdmin, { search: 'Samuel' });
    const callArgs = fakePrisma.user.findMany.mock.calls[0][0];
    expect(callArgs.where.OR).toBeDefined();
    expect(callArgs.where.OR).toHaveLength(5);
    expect(callArgs.where.OR).toContainEqual({ email: { contains: 'Samuel', mode: 'insensitive' } });
    expect(callArgs.where.OR).toContainEqual({ governor: { displayName: { contains: 'Samuel', mode: 'insensitive' } } });
  });

  it('does not add search filter when search is whitespace-only', async () => {
    const fakePrisma: any = makeFakePrisma();
    const service = new UsersService(fakePrisma);
    await service.listUsers(superAdmin, { search: '   ' });
    const callArgs = fakePrisma.user.findMany.mock.calls[0][0];
    expect(callArgs.where.OR).toBeUndefined();
  });

  it('combines multiple filters (roleName + isActive + search)', async () => {
    const fakePrisma: any = makeFakePrisma();
    const service = new UsersService(fakePrisma);
    await service.listUsers(superAdmin, { roleName: 'LEADER', isActive: 'true', search: 'test' });
    const callArgs = fakePrisma.user.findMany.mock.calls[0][0];
    expect(callArgs.where.role).toEqual({ name: 'LEADER' });
    expect(callArgs.where.isActive).toBe(true);
    expect(callArgs.where.OR).toBeDefined();
  });

  it('never includes passwordHash in the select clause', async () => {
    const fakePrisma: any = makeFakePrisma();
    const service = new UsersService(fakePrisma);
    await service.listUsers(superAdmin, {});
    const callArgs = fakePrisma.user.findMany.mock.calls[0][0];
    expect(callArgs.select.passwordHash).toBeUndefined();
  });

  it('caps results at 200 rows', async () => {
    const fakePrisma: any = makeFakePrisma();
    const service = new UsersService(fakePrisma);
    await service.listUsers(superAdmin, {});
    const callArgs = fakePrisma.user.findMany.mock.calls[0][0];
    expect(callArgs.take).toBe(200);
  });

  it('orders results by createdAt descending', async () => {
    const fakePrisma: any = makeFakePrisma();
    const service = new UsersService(fakePrisma);
    await service.listUsers(superAdmin, {});
    const callArgs = fakePrisma.user.findMany.mock.calls[0][0];
    expect(callArgs.orderBy).toEqual({ createdAt: 'desc' });
  });
});

describe('UsersService.listLeadershipDirectory', () => {
  const leadershipUser = makeSafeUser({
    role: { id: 'r-leader', name: 'LEADER' },
    area: null,
    governor: null,
    bacenta: {
      id: 'bac-1', name: 'Hope Bacenta', governorId: 'gov-1',
      governor: {
        id: 'gov-1', displayName: 'Governor One',
        area: { id: 'area-1', name: 'North Area' },
        service: { id: 'service-1', name: 'Sunday Service' },
      },
    },
  });

  it('filters by role, status and organizational assignment and returns paginated safe records', async () => {
    const fakePrisma: any = {
      user: {
        count: jest.fn().mockResolvedValue(31),
        findMany: jest.fn().mockResolvedValue([leadershipUser]),
      },
    };
    const result = await new UsersService(fakePrisma).listLeadershipDirectory(superAdmin, {
      roleName: 'LEADER',
      isActive: false,
      areaId: 'area-1',
      serviceId: 'service-1',
      bacentaId: 'bac-1',
      sort: 'OLDEST',
      page: 2,
      pageSize: 10,
    });

    expect(result).toEqual({ items: [leadershipUser], total: 31, page: 2, pageSize: 10, totalPages: 4 });
    const args = fakePrisma.user.findMany.mock.calls[0][0];
    expect(args.where.AND).toEqual(expect.arrayContaining([
      { role: { name: { in: ['OVERSEER', 'GOVERNOR', 'LEADER'] } } },
      { role: { name: 'LEADER' } },
      { isActive: false },
      { OR: [{ areaId: 'area-1' }, { governor: { is: { areaId: 'area-1' } } }, { bacenta: { is: { governor: { is: { areaId: 'area-1' } } } } }] },
    ]));
    expect(args.skip).toBe(10);
    expect(args.take).toBe(10);
    expect(args.orderBy[0]).toEqual({ createdAt: 'asc' });
    expect(args.select.passwordHash).toBeUndefined();
  });

  it('searches contacts and the actual related organization names', async () => {
    const fakePrisma: any = {
      user: { count: jest.fn().mockResolvedValue(0), findMany: jest.fn().mockResolvedValue([]) },
    };
    await new UsersService(fakePrisma).listLeadershipDirectory(superAdmin, { search: 'North' });
    const searchConditions = fakePrisma.user.count.mock.calls[0][0].where.AND[1].OR;
    expect(searchConditions).toContainEqual({ email: { contains: 'North', mode: 'insensitive' } });
    expect(searchConditions).toContainEqual({ area: { is: { name: { contains: 'North', mode: 'insensitive' } } } });
    expect(searchConditions).toContainEqual({ bacenta: { is: { name: { contains: 'North', mode: 'insensitive' } } } });
  });

  it.each([governor, overseer, leader])('rejects non-Super Admin access', async (actor) => {
    const fakePrisma: any = { user: { count: jest.fn(), findMany: jest.fn() } };
    await expect(new UsersService(fakePrisma).listLeadershipDirectory(actor, {})).rejects.toThrow(ForbiddenException);
    expect(fakePrisma.user.findMany).not.toHaveBeenCalled();
  });
});

/* ------------------------------------------------------------------ */
/*  getUserById                                                        */
/* ------------------------------------------------------------------ */

describe('UsersService.getUserById', () => {
  it('SUPER_ADMIN can retrieve a user by ID', async () => {
    const fakePrisma: any = makeFakePrisma();
    const service = new UsersService(fakePrisma);
    const result = await service.getUserById(superAdmin, 'user-1');
    expect(result).toBeDefined();
    expect(result.id).toBe('user-1');
  });

  it('rejects GOVERNOR — non-SUPER_ADMIN cannot view user details', async () => {
    const fakePrisma: any = makeFakePrisma();
    const service = new UsersService(fakePrisma);
    await expect(service.getUserById(governor, 'user-1')).rejects.toThrow(ForbiddenException);
    expect(fakePrisma.user.findUnique).not.toHaveBeenCalled();
  });

  it('rejects OVERSEER — non-SUPER_ADMIN cannot view user details', async () => {
    const fakePrisma: any = makeFakePrisma();
    const service = new UsersService(fakePrisma);
    await expect(service.getUserById(overseer, 'user-1')).rejects.toThrow(ForbiddenException);
  });

  it('rejects LEADER — non-SUPER_ADMIN cannot view user details', async () => {
    const fakePrisma: any = makeFakePrisma();
    const service = new UsersService(fakePrisma);
    await expect(service.getUserById(leader, 'user-1')).rejects.toThrow(ForbiddenException);
  });

  it('throws NotFoundException for a non-existent user ID', async () => {
    const fakePrisma: any = makeFakePrisma();
    const service = new UsersService(fakePrisma);
    await expect(service.getUserById(superAdmin, 'nonexistent-id')).rejects.toThrow(NotFoundException);
  });

  it('never returns passwordHash in the response', async () => {
    const fakePrisma: any = makeFakePrisma();
    const service = new UsersService(fakePrisma);
    const result = await service.getUserById(superAdmin, 'user-1');
    expect((result as any).passwordHash).toBeUndefined();
  });

  it('uses safe select clause that excludes secrets', async () => {
    const fakePrisma: any = makeFakePrisma();
    const service = new UsersService(fakePrisma);
    await service.getUserById(superAdmin, 'user-1');
    const callArgs = fakePrisma.user.findUnique.mock.calls[0][0];
    expect(callArgs.select).toBeDefined();
    expect(callArgs.select.passwordHash).toBeUndefined();
    expect(callArgs.select.id).toBe(true);
    expect(callArgs.select.email).toBe(true);
    expect(callArgs.select.role).toBeDefined();
  });

  it('returns related governor/area/bacenta details when present', async () => {
    const userWithGovernor = makeSafeUser({
      governor: { id: 'gov-A', displayName: 'Ps Samuel', areaId: 'area-1' },
    });
    const fakePrisma: any = makeFakePrisma([userWithGovernor]);
    const service = new UsersService(fakePrisma);
    const result = await service.getUserById(superAdmin, 'user-1');
    expect(result.governor).toEqual({ id: 'gov-A', displayName: 'Ps Samuel', areaId: 'area-1' });
  });
});

describe('UsersService.updateUser', () => {
  function updatePrisma(current: any = { id: 'user-1', email: 'old@example.test', phone: '+237600000000' }, fail?: unknown) {
    const auditLog = { create: jest.fn().mockResolvedValue({}) };
    const user = {
      findUnique: jest.fn().mockResolvedValue(current),
      update: jest.fn().mockImplementation(async ({ data }: any) => {
        if (fail) throw fail;
        return { ...makeSafeUser(), ...current, ...data };
      }),
    };
    const tx = { user, auditLog };
    return {
      user,
      auditLog,
      $transaction: jest.fn(async (callback: any) => callback(tx)),
    };
  }

  it('updates contact details, preserves account role and scope, and records changed field names', async () => {
    const prisma: any = updatePrisma();
    const result = await new UsersService(prisma).updateUser(superAdmin, 'user-1', { email: 'new@example.test' });

    expect(prisma.user.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'user-1' },
      data: { email: 'new@example.test', phone: '+237600000000' },
      select: expect.objectContaining({ role: expect.anything(), governor: expect.anything() }),
    }));
    expect(result?.role.name).toBe('GOVERNOR');
    expect(prisma.auditLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      action: 'USER_UPDATED', entityType: 'User', entityId: 'user-1', metadata: { changedFields: ['email'] },
    }) });
  });

  it('rejects invalid contact data and removal of the last account contact', async () => {
    const prisma: any = updatePrisma();
    const service = new UsersService(prisma);
    await expect(service.updateUser(superAdmin, 'user-1', {})).rejects.toThrow(BadRequestException);
    await expect(service.updateUser(superAdmin, 'user-1', { email: null, phone: '   ' })).rejects.toThrow(BadRequestException);
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('maps unique constraint races to a duplicate-account conflict', async () => {
    const duplicate = new Prisma.PrismaClientKnownRequestError('unique constraint', { code: 'P2002', clientVersion: 'test' });
    const prisma: any = updatePrisma(undefined, duplicate);
    await expect(new UsersService(prisma).updateUser(superAdmin, 'user-1', { email: 'taken@example.test' })).rejects.toThrow(ConflictException);
  });

  it('rejects non-Super Admin or non-global scope before reading the target account', async () => {
    const prisma: any = updatePrisma();
    await expect(new UsersService(prisma).updateUser(governor, 'user-1', { email: 'new@example.test' })).rejects.toThrow(ForbiddenException);
    await expect(new UsersService(prisma).updateUser({ ...superAdmin, scope: { type: 'AREA', areaId: 'area-1' } as any }, 'user-1', { email: 'new@example.test' })).rejects.toThrow(ForbiddenException);
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
  });
});
