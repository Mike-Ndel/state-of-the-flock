import { ConflictException, ForbiddenException } from '@nestjs/common';
import { AreasService } from './areas.service';
import { AuthenticatedUser } from '../../common/types/authenticated-user.type';

const admin: AuthenticatedUser = {
  userId: 'admin-1',
  roleId: 'admin-role',
  roleName: 'SUPER_ADMIN',
  permissions: ['area:create', 'area:manage', 'area:view:all'],
  scope: { type: 'ALL' },
};

function makePrisma() {
  const tx: any = {
    area: {
      create: jest.fn(async ({ data }: any) => ({ id: 'area-new', ...data, isActive: true })),
      update: jest.fn(async ({ data }: any) => ({ id: 'area-1', ...data, isActive: false })),
      findUnique: jest.fn(),
    },
    auditLog: { create: jest.fn().mockResolvedValue({}) },
    $queryRaw: jest.fn().mockResolvedValue([]),
  };
  const prisma: any = {
    ...tx,
    area: { ...tx.area, findUnique: jest.fn().mockResolvedValue(null), findMany: jest.fn().mockResolvedValue([]) },
    $transaction: jest.fn(async (callback: any) => callback(tx)),
  };
  return { prisma, tx };
}

describe('AreasService', () => {
  it('creates an Area and its audit event in one transaction', async () => {
    const { prisma, tx } = makePrisma();
    const result = await new AreasService(prisma).create({ name: '  North  ' }, admin.userId);

    expect(tx.area.create).toHaveBeenCalledWith({ data: { name: 'North', createdBy: admin.userId } });
    expect(tx.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'AREA_CREATED', entityId: 'area-new' }),
    }));
    expect(result.name).toBe('North');
  });

  it('renames an Area and records the old and new names', async () => {
    const { prisma, tx } = makePrisma();
    prisma.area.findUnique.mockResolvedValueOnce({ id: 'area-1', name: 'Old name', isActive: true }).mockResolvedValueOnce(null);

    await new AreasService(prisma).update('area-1', { name: 'New name' }, admin.userId);

    expect(tx.area.update).toHaveBeenCalledWith({ where: { id: 'area-1' }, data: { name: 'New name' } });
    expect(tx.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'AREA_UPDATED', metadata: { previousName: 'Old name', name: 'New name' } }),
    }));
  });

  it('prevents deactivation while active Governors or Overseer accounts depend on the Area', async () => {
    const { prisma, tx } = makePrisma();
    tx.area.findUnique.mockResolvedValueOnce({
      id: 'area-1',
      name: 'North',
      isActive: true,
      governors: [{ id: 'governor-1' }],
      users: [],
    });

    await expect(new AreasService(prisma).deactivate('area-1', admin.userId)).rejects.toThrow(ConflictException);
    expect(tx.area.update).not.toHaveBeenCalled();
  });

  it('soft-deactivates an unused Area and audits the operation', async () => {
    const { prisma, tx } = makePrisma();
    tx.area.findUnique.mockResolvedValueOnce({
      id: 'area-1',
      name: 'North',
      isActive: true,
      governors: [],
      users: [],
    });

    const result = await new AreasService(prisma).deactivate('area-1', admin.userId);
    expect(result.isActive).toBe(false);
    expect(tx.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'AREA_DEACTIVATED', entityId: 'area-1' }),
    }));
  });

  it('restricts the admin directory to Super Admins', async () => {
    const { prisma } = makePrisma();
    const governor = { ...admin, roleName: 'GOVERNOR', scope: { type: 'GOVERNOR', governorId: 'gov-1' } } as AuthenticatedUser;
    await expect(new AreasService(prisma).findAdminDirectory(governor)).rejects.toThrow(ForbiddenException);
    expect(prisma.area.findMany).not.toHaveBeenCalled();
  });
});
