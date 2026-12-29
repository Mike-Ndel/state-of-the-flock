import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { ChurchServicesService } from './church-services.service';
import { AuthenticatedUser } from '../../common/types/authenticated-user.type';

const admin: AuthenticatedUser = {
  userId: 'admin-1',
  roleId: 'admin-role',
  roleName: 'SUPER_ADMIN',
  permissions: ['service:manage'],
  scope: { type: 'ALL' },
};

function makePrisma() {
  const tx: any = {
    service: {
      create: jest.fn(async ({ data }: any) => ({ id: 'service-new', ...data, isActive: true })),
      update: jest.fn(async ({ data }: any) => ({ id: 'service-1', ...data, isActive: false })),
      findUnique: jest.fn(),
    },
    auditLog: { create: jest.fn().mockResolvedValue({}) },
    $queryRaw: jest.fn().mockResolvedValue([]),
  };
  const prisma: any = {
    ...tx,
    service: {
      ...tx.service,
      findUnique: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
    },
    $transaction: jest.fn(async (callback: any) => callback(tx)),
  };
  return { prisma, tx };
}

describe('ChurchServicesService', () => {
  it('creates a Service with an audit event in one transaction', async () => {
    const { prisma, tx } = makePrisma();
    const result = await new ChurchServicesService(prisma).create({ name: ' Sunday ' }, admin.userId);

    expect(tx.service.create).toHaveBeenCalledWith({ data: { name: 'Sunday' } });
    expect(tx.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'SERVICE_CREATED', entityId: 'service-new' }),
    }));
    expect(result.name).toBe('Sunday');
  });

  it('rejects blank and duplicate Service names with a clear error', async () => {
    const { prisma } = makePrisma();
    const service = new ChurchServicesService(prisma);
    await expect(service.create({ name: '   ' }, admin.userId)).rejects.toThrow(BadRequestException);
    prisma.service.findUnique.mockResolvedValueOnce({ id: 'service-1', name: 'Sunday' });
    await expect(service.create({ name: ' Sunday ' }, admin.userId)).rejects.toThrow('A Service named "Sunday" already exists.');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('renames a Service and records the old and new names', async () => {
    const { prisma, tx } = makePrisma();
    prisma.service.findUnique.mockResolvedValueOnce({ id: 'service-1', name: 'Old service', isActive: true }).mockResolvedValueOnce(null);

    await new ChurchServicesService(prisma).update('service-1', { name: 'New service' }, admin.userId);

    expect(tx.service.update).toHaveBeenCalledWith({ where: { id: 'service-1' }, data: { name: 'New service' } });
    expect(tx.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'SERVICE_UPDATED', metadata: { previousName: 'Old service', name: 'New service' } }),
    }));
  });

  it('rejects missing Services and duplicate rename targets without changing records', async () => {
    const { prisma, tx } = makePrisma();
    const service = new ChurchServicesService(prisma);
    prisma.service.findUnique.mockResolvedValueOnce(null);
    await expect(service.update('missing', { name: 'New' }, admin.userId)).rejects.toThrow(NotFoundException);
    prisma.service.findUnique.mockResolvedValueOnce({ id: 'service-1', name: 'Sunday', isActive: true })
      .mockResolvedValueOnce({ id: 'service-2', name: 'Evening' });
    await expect(service.update('service-1', { name: 'Evening' }, admin.userId)).rejects.toThrow(ConflictException);
    expect(tx.service.update).not.toHaveBeenCalled();
  });

  it('prevents deactivation while an active Governor depends on the Service', async () => {
    const { prisma, tx } = makePrisma();
    tx.service.findUnique.mockResolvedValueOnce({
      id: 'service-1',
      name: 'Sunday',
      isActive: true,
      governors: [{ id: 'governor-1' }],
    });
    await expect(new ChurchServicesService(prisma).deactivate('service-1', admin.userId)).rejects.toThrow(ConflictException);
    expect(tx.service.update).not.toHaveBeenCalled();
  });

  it('soft-deactivates an unused Service and audits the operation', async () => {
    const { prisma, tx } = makePrisma();
    tx.service.findUnique.mockResolvedValueOnce({ id: 'service-1', name: 'Sunday', isActive: true, governors: [] });
    const result = await new ChurchServicesService(prisma).deactivate('service-1', admin.userId);

    expect(result.isActive).toBe(false);
    expect(tx.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'SERVICE_DEACTIVATED', entityId: 'service-1' }),
    }));
  });

  it('keeps inactive Governor history while deactivating the Service', async () => {
    const { prisma, tx } = makePrisma();
    tx.service.findUnique.mockResolvedValueOnce({
      id: 'service-1', name: 'Sunday', isActive: true, governors: [],
    });
    await new ChurchServicesService(prisma).deactivate('service-1', admin.userId);
    expect(tx.service.update).toHaveBeenCalledWith({ where: { id: 'service-1' }, data: { isActive: false } });
    expect(tx.service.findUnique).toHaveBeenCalledWith(expect.objectContaining({
      include: { governors: { where: { isActive: true }, select: { id: true } } },
    }));
  });

  it('preserves active-only visibility on the existing authenticated services list', async () => {
    const { prisma } = makePrisma();
    const service = new ChurchServicesService(prisma);
    await service.findAll();
    expect(prisma.service.findMany).toHaveBeenCalledWith({ where: { isActive: true }, orderBy: { name: 'asc' } });
  });

  it('restricts the administration directory to Super Admins', async () => {
    const { prisma } = makePrisma();
    const leader = { ...admin, roleName: 'LEADER', scope: { type: 'BACENTA', bacentaId: 'bac-1' } } as AuthenticatedUser;
    await expect(new ChurchServicesService(prisma).findAdminDirectory(leader)).rejects.toThrow(ForbiddenException);
    expect(prisma.service.findMany).not.toHaveBeenCalled();
  });
});
