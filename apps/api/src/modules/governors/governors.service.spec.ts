import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { AuthenticatedUser } from '../../common/types/authenticated-user.type';
import { GovernorsService } from './governors.service';

const admin: AuthenticatedUser = {
  userId: 'admin-1', roleId: 'admin-role', roleName: 'SUPER_ADMIN',
  permissions: ['governor:create', 'governor:manage', 'governor:view:all'], scope: { type: 'ALL' },
};

function makePrisma() {
  const tx: any = {
    governor: {
      findUnique: jest.fn(),
      update: jest.fn(async ({ data }: any) => ({ id: 'gov-1', ...data })),
    },
    area: { findUnique: jest.fn() },
    service: { findUnique: jest.fn() },
    orgEvent: { create: jest.fn().mockResolvedValue({ id: 'event-1' }) },
    auditLog: { create: jest.fn().mockResolvedValue({}) },
    $queryRaw: jest.fn().mockResolvedValue([]),
  };
  const prisma: any = {
    ...tx,
    governor: {
      ...tx.governor,
      create: jest.fn(async ({ data }: any) => ({ id: 'gov-new', ...data })),
      findMany: jest.fn().mockResolvedValue([]),
      findUnique: tx.governor.findUnique,
    },
    area: tx.area,
    service: tx.service,
    auditLog: tx.auditLog,
    $transaction: jest.fn(async (callback: any) => callback(tx)),
  };
  return { prisma, tx };
}

describe('GovernorsService lifecycle', () => {
  it('trims and creates a Governor with an audit entry', async () => {
    const { prisma } = makePrisma();
    prisma.area.findUnique.mockResolvedValue({ id: 'area-1', isActive: true });
    prisma.service.findUnique.mockResolvedValue({ id: 'service-1', isActive: true });
    const result = await new GovernorsService(prisma).create({ displayName: '  Governor One ', areaId: 'area-1', serviceId: 'service-1' }, admin.userId);
    expect(prisma.governor.create).toHaveBeenCalledWith({ data: { displayName: 'Governor One', areaId: 'area-1', serviceId: 'service-1' } });
    expect(prisma.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ action: 'GOVERNOR_CREATED' }) }));
    expect(result.displayName).toBe('Governor One');
  });

  it('rejects blank names and inactive create assignments', async () => {
    const { prisma } = makePrisma();
    const service = new GovernorsService(prisma);
    await expect(service.create({ displayName: '  ', areaId: 'area-1', serviceId: 'service-1' }, admin.userId)).rejects.toThrow(BadRequestException);
    prisma.area.findUnique.mockResolvedValue({ id: 'area-1', isActive: false });
    await expect(service.create({ displayName: 'Governor', areaId: 'area-1', serviceId: 'service-1' }, admin.userId)).rejects.toThrow(ConflictException);
    expect(prisma.governor.create).not.toHaveBeenCalled();
  });

  it('renames and reassigns a Governor while recording organization and audit history', async () => {
    const { prisma, tx } = makePrisma();
    tx.governor.findUnique.mockResolvedValue({
      id: 'gov-1', displayName: 'Old name', areaId: 'area-old', serviceId: 'service-old', isActive: true,
      area: { id: 'area-old', name: 'Old Area' }, service: { id: 'service-old', name: 'Old Service' },
    });
    tx.area.findUnique.mockResolvedValue({ id: 'area-new', name: 'New Area', isActive: true });
    tx.service.findUnique.mockResolvedValue({ id: 'service-new', name: 'New Service', isActive: true });

    await new GovernorsService(prisma).update('gov-1', { displayName: ' New name ', areaId: 'area-new', serviceId: 'service-new' }, admin.userId);

    expect(tx.governor.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'gov-1' }, data: { displayName: 'New name', areaId: 'area-new', serviceId: 'service-new' },
    }));
    expect(tx.orgEvent.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ eventType: 'GOVERNOR_CHANGE' }) }));
    expect(tx.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ action: 'GOVERNOR_UPDATED' }) }));
  });

  it('rejects missing and inactive reassignment targets without updating', async () => {
    const { prisma, tx } = makePrisma();
    const service = new GovernorsService(prisma);
    tx.governor.findUnique.mockResolvedValue({
      id: 'gov-1', displayName: 'Governor', areaId: 'area-old', serviceId: 'service-old',
      area: { id: 'area-old', name: 'Old Area' }, service: { id: 'service-old', name: 'Old Service' },
    });
    tx.area.findUnique.mockResolvedValue({ id: 'area-new', name: 'New Area', isActive: false });
    await expect(service.update('gov-1', { areaId: 'area-new' }, admin.userId)).rejects.toThrow('active Area');
    tx.area.findUnique.mockResolvedValue(null);
    await expect(service.update('gov-1', { areaId: 'missing' }, admin.userId)).rejects.toThrow(NotFoundException);
    expect(tx.governor.update).not.toHaveBeenCalled();
  });

  it('blocks deactivation while active Bacentas or Governor accounts remain', async () => {
    const { prisma, tx } = makePrisma();
    tx.governor.findUnique.mockResolvedValue({
      id: 'gov-1', displayName: 'Governor', isActive: true, bacentas: [{ id: 'bac-1' }], users: [{ id: 'user-1' }],
    });
    await expect(new GovernorsService(prisma).deactivate('gov-1', admin.userId)).rejects.toThrow('1 active Bacenta and 1 active Governor account');
    expect(tx.governor.update).not.toHaveBeenCalled();
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  it('deactivates only the Governor when active dependencies are absent and retains inactive links', async () => {
    const { prisma, tx } = makePrisma();
    tx.governor.findUnique.mockResolvedValue({ id: 'gov-1', displayName: 'Governor', isActive: true, bacentas: [], users: [] });
    await new GovernorsService(prisma).deactivate('gov-1', admin.userId);
    expect(tx.governor.update).toHaveBeenCalledWith({ where: { id: 'gov-1' }, data: { isActive: false } });
    expect(tx.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ action: 'GOVERNOR_DEACTIVATED' }) }));
  });

  it('keeps Governor listing scoped to the authenticated Governor', async () => {
    const { prisma } = makePrisma();
    const user = { ...admin, roleName: 'GOVERNOR', scope: { type: 'GOVERNOR', governorId: 'gov-1' } } as AuthenticatedUser;
    await new GovernorsService(prisma).findAllForUser(user);
    expect(prisma.governor.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'gov-1' } }));
  });
});
