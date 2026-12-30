import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { BacentasService } from './bacentas.service';
import { AuthenticatedUser } from '../../common/types/authenticated-user.type';

function makeFakePrisma(overrides: any = {}) {
  const prisma: any = {
    governor: {
      findUnique: jest.fn().mockResolvedValue({
        id: 'gov-noella',
        areaId: 'area-2',
        isActive: true,
        area: { isActive: true },
        service: { isActive: true },
      }),
    },
    bacenta: {
      create: jest.fn(async ({ data }: any) => ({ id: `bac-${data.name}-${data.governorId}`, ...data })),
      findUnique: jest.fn(),
      findMany: jest.fn().mockResolvedValue([]),
      update: jest.fn(async ({ data }: any) => ({ id: 'bac-A', ...data })),
    },
    attendanceSession: { findMany: jest.fn().mockResolvedValue([]), updateMany: jest.fn().mockResolvedValue({ count: 1 }), findUniqueOrThrow: jest.fn(async ({ where }: any) => ({ id: where.id, status: 'CANCELLED' })) },
    attendanceRecord: { updateMany: jest.fn() },
    orgEvent: { create: jest.fn(async ({ data }: any) => ({ id: `event-${data.eventType}`, ...data })) },
    bacentaOrgEvent: { create: jest.fn().mockResolvedValue({}) },
    auditLog: { create: jest.fn().mockResolvedValue({}) },
    $queryRaw: jest.fn().mockResolvedValue([]),
  };
  Object.assign(prisma, overrides);
  prisma.$transaction = jest.fn(async (callback: any) => callback(prisma));
  return prisma;
}

describe('BacentasService', () => {
  it('creates two Bacentas named "Damas" under two different Governors without any conflict — the core church rule', async () => {
    const fakePrisma: any = makeFakePrisma();
    fakePrisma.governor.findUnique.mockResolvedValueOnce({
      id: 'gov-noella',
      areaId: 'area-2',
      isActive: true,
      area: { isActive: true },
      service: { isActive: true },
    });
    const service = new BacentasService(fakePrisma);

    const damasNoella = await service.create({ name: 'Damas', governorId: 'gov-noella' }, 'actor-1');

    fakePrisma.governor.findUnique.mockResolvedValueOnce({
      id: 'gov-samuel',
      areaId: 'area-2',
      isActive: true,
      area: { isActive: true },
      service: { isActive: true },
    });
    const damasSamuel = await service.create({ name: 'Damas', governorId: 'gov-samuel' }, 'actor-1');

    expect(damasNoella.name).toBe('Damas');
    expect(damasSamuel.name).toBe('Damas');
    expect(damasNoella.governorId).toBe('gov-noella');
    expect(damasSamuel.governorId).toBe('gov-samuel');
    expect(fakePrisma.bacenta.create).toHaveBeenCalledTimes(2);
  });

  it('rejects Bacenta creation under a non-existent Governor', async () => {
    const fakePrisma: any = makeFakePrisma();
    fakePrisma.governor.findUnique.mockResolvedValueOnce(null);
    const service = new BacentasService(fakePrisma);

    await expect(service.create({ name: 'Damas', governorId: 'does-not-exist' }, 'actor-1')).rejects.toThrow(NotFoundException);
  });

  it('rejects Bacenta creation under an inactive Governor', async () => {
    const fakePrisma: any = makeFakePrisma();
    fakePrisma.governor.findUnique.mockResolvedValueOnce({
      id: 'gov-inactive',
      isActive: false,
      area: { isActive: true },
      service: { isActive: true },
    });
    await expect(new BacentasService(fakePrisma).create(
      { name: 'Damas', governorId: 'gov-inactive' },
      'actor-1',
    )).rejects.toThrow(ConflictException);
  });

  it('records Bacenta rename and Governor reassignment without moving members', async () => {
    const fakePrisma: any = makeFakePrisma();
    fakePrisma.bacenta.findUnique.mockResolvedValueOnce({
      id: 'bac-A',
      name: 'Old name',
      governorId: 'gov-old',
      isActive: true,
      governor: { id: 'gov-old', displayName: 'Old Governor' },
    });
    fakePrisma.governor.findUnique.mockResolvedValueOnce({
      id: 'gov-new',
      displayName: 'New Governor',
      isActive: true,
      area: { isActive: true },
      service: { isActive: true },
    });

    await new BacentasService(fakePrisma).update('bac-A', {
      name: 'New name',
      governorId: 'gov-new',
      expectedName: 'Old name',
      expectedGovernorId: 'gov-old',
    }, 'actor-1');

    expect(fakePrisma.bacenta.update).toHaveBeenCalledWith({
      where: { id: 'bac-A' },
      data: { name: 'New name', governorId: 'gov-new' },
    });
    expect(fakePrisma.orgEvent.create).toHaveBeenCalledTimes(2);
    expect(fakePrisma.bacentaOrgEvent.create).toHaveBeenCalledTimes(2);
    expect(fakePrisma.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'BACENTA_UPDATED', entityId: 'bac-A' }),
    }));
    expect(fakePrisma.bacenta.create).not.toHaveBeenCalled();
    expect(fakePrisma.attendanceSession.updateMany).not.toHaveBeenCalled();
    expect(fakePrisma.attendanceRecord.updateMany).not.toHaveBeenCalled();
    expect(fakePrisma.person?.updateMany).toBeUndefined();
  });

  it('rejects stale reassignment snapshots before changing the Bacenta', async () => {
    const fakePrisma: any = makeFakePrisma();
    fakePrisma.bacenta.findUnique.mockResolvedValueOnce({
      id: 'bac-A', name: 'Current name', governorId: 'gov-current', isActive: true,
      governor: { id: 'gov-current', displayName: 'Current Governor' },
    });
    await expect(new BacentasService(fakePrisma).update('bac-A', {
      governorId: 'gov-new', expectedName: 'Stale name', expectedGovernorId: 'gov-old',
    }, 'actor-1')).rejects.toThrow('changed since it was loaded');
    expect(fakePrisma.bacenta.update).not.toHaveBeenCalled();
    expect(fakePrisma.orgEvent.create).not.toHaveBeenCalled();
  });

  it('prevents Bacenta closure while members remain assigned', async () => {
    const fakePrisma: any = makeFakePrisma();
    fakePrisma.bacenta.findUnique.mockResolvedValueOnce({
      id: 'bac-A',
      name: 'Bacenta A',
      governorId: 'gov-A',
      isActive: true,
      governor: {},
      people: [{ id: 'person-1' }],
      users: [],
    });
    await expect(new BacentasService(fakePrisma).deactivate('bac-A', 'actor-1'))
      .rejects.toThrow(ConflictException);
    expect(fakePrisma.bacenta.update).not.toHaveBeenCalled();
  });

  it('previews every open attendance session with its saved mark count', async () => {
    const fakePrisma: any = makeFakePrisma();
    const sessions = [{ id: 'session-1', sundayDate: new Date('2026-12-27'), _count: { records: 3 } }];
    fakePrisma.bacenta.findUnique.mockResolvedValueOnce({ id: 'bac-A', name: 'Bacenta A', isActive: false, attendanceSessions: sessions });

    await expect(new BacentasService(fakePrisma).closurePreview('bac-A')).resolves.toEqual({
      id: 'bac-A', name: 'Bacenta A', isActive: false, attendanceSessions: sessions,
    });
    expect(fakePrisma.bacenta.findUnique).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'bac-A' },
      select: expect.objectContaining({ attendanceSessions: expect.objectContaining({ where: { status: 'OPEN' } }) }),
    }));
  });

  it('cancels exactly the previewed open sessions and closes the Bacenta in the same transaction', async () => {
    const fakePrisma: any = makeFakePrisma();
    fakePrisma.bacenta.findUnique.mockResolvedValueOnce({
      id: 'bac-A', name: 'Bacenta A', governorId: 'gov-A', isActive: true, people: [], users: [],
    });
    fakePrisma.$queryRaw.mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: 'session-1' }, { id: 'session-2' }]);
    fakePrisma.attendanceSession.findMany.mockResolvedValueOnce([
      { id: 'session-1', bacentaId: 'bac-A', sundayDate: new Date('2026-12-20'), status: 'OPEN' },
      { id: 'session-2', bacentaId: 'bac-A', sundayDate: new Date('2026-12-27'), status: 'OPEN' },
    ]);
    const service = new BacentasService(fakePrisma);

    await service.deactivate('bac-A', 'actor-1', {
      expectedOpenSessionIds: ['session-1', 'session-2'],
      confirmOpenSessionCancellation: true,
      cancellationReason: ' Bacenta closed ',
    });

    expect(fakePrisma.attendanceSession.updateMany).toHaveBeenCalledTimes(2);
    expect(fakePrisma.attendanceSession.updateMany).toHaveBeenNthCalledWith(1, expect.objectContaining({
      where: { id: 'session-1', status: 'OPEN' },
      data: expect.objectContaining({ status: 'CANCELLED', cancelledById: 'actor-1', cancellationReason: 'Bacenta closed' }),
    }));
    expect(fakePrisma.bacenta.update).toHaveBeenCalledWith({ where: { id: 'bac-A' }, data: { isActive: false } });
    expect(fakePrisma.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'BACENTA_DEACTIVATED', metadata: expect.objectContaining({ cancelledSessionIds: ['session-1', 'session-2'] }) }),
    }));
  });

  it('rejects stale preview IDs before cancelling sessions or closing the Bacenta', async () => {
    const fakePrisma: any = makeFakePrisma();
    fakePrisma.bacenta.findUnique.mockResolvedValueOnce({ id: 'bac-A', name: 'Bacenta A', isActive: true, people: [], users: [] });
    fakePrisma.$queryRaw.mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: 'session-new' }]);
    fakePrisma.attendanceSession.findMany.mockResolvedValueOnce([
      { id: 'session-new', bacentaId: 'bac-A', sundayDate: new Date(), status: 'OPEN' },
    ]);

    await expect(new BacentasService(fakePrisma).deactivate('bac-A', 'actor-1', {
      expectedOpenSessionIds: [], confirmOpenSessionCancellation: true, cancellationReason: 'Cleanup',
    })).rejects.toThrow('changed after the closure preview');
    expect(fakePrisma.attendanceSession.updateMany).not.toHaveBeenCalled();
    expect(fakePrisma.bacenta.update).not.toHaveBeenCalled();
  });

  it('requires explicit confirmation and a non-empty reason for open-session cancellation', async () => {
    const fakePrisma: any = makeFakePrisma();
    fakePrisma.bacenta.findUnique.mockResolvedValueOnce({ id: 'bac-A', name: 'Bacenta A', isActive: true, people: [], users: [] });
    fakePrisma.$queryRaw.mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: 'session-1' }]);
    fakePrisma.attendanceSession.findMany.mockResolvedValueOnce([
      { id: 'session-1', bacentaId: 'bac-A', sundayDate: new Date(), status: 'OPEN' },
    ]);

    await expect(new BacentasService(fakePrisma).deactivate('bac-A', 'actor-1', {
      expectedOpenSessionIds: ['session-1'], confirmOpenSessionCancellation: false, cancellationReason: '   ',
    })).rejects.toThrow('Explicitly confirm cancellation');
    expect(fakePrisma.attendanceSession.updateMany).not.toHaveBeenCalled();
    expect(fakePrisma.bacenta.update).not.toHaveBeenCalled();
  });

  it('cancels previewed open sessions for an already-inactive Bacenta without duplicating closure history', async () => {
    const fakePrisma: any = makeFakePrisma();
    fakePrisma.bacenta.findUnique.mockResolvedValueOnce({ id: 'bac-A', name: 'Bacenta A', isActive: false, people: [], users: [] });
    fakePrisma.$queryRaw.mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: 'session-1' }]);
    fakePrisma.attendanceSession.findMany.mockResolvedValueOnce([
      { id: 'session-1', bacentaId: 'bac-A', sundayDate: new Date(), status: 'OPEN' },
    ]);

    await new BacentasService(fakePrisma).deactivate('bac-A', 'actor-1', {
      expectedOpenSessionIds: ['session-1'], confirmOpenSessionCancellation: true, cancellationReason: 'Closed earlier',
    });

    expect(fakePrisma.attendanceSession.updateMany).toHaveBeenCalledTimes(1);
    expect(fakePrisma.bacenta.update).not.toHaveBeenCalled();
    expect(fakePrisma.orgEvent.create).not.toHaveBeenCalled();
    expect(fakePrisma.auditLog.create).toHaveBeenCalledTimes(1);
    expect(fakePrisma.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'ATTENDANCE_CANCELLED', entityId: 'session-1' }),
    }));
  });

  it('findOneForUser rejects a LEADER trying to fetch a Bacenta that is not theirs (URL/ID tampering defense)', async () => {
    const fakePrisma: any = makeFakePrisma();
    fakePrisma.bacenta.findUnique.mockResolvedValueOnce({
      id: 'bac-damas-samuel',
      governorId: 'gov-samuel',
      governor: { areaId: 'area-2' },
      people: [],
    });
    const service = new BacentasService(fakePrisma);

    const leaderAtDifferentBacenta: AuthenticatedUser = {
      userId: 'leader-1',
      roleId: 'r-leader',
      roleName: 'LEADER',
      permissions: ['bacenta:view:own'],
      scope: { type: 'BACENTA', bacentaId: 'bac-damas-noella' },
    };

    await expect(service.findOneForUser('bac-damas-samuel', leaderAtDifferentBacenta)).rejects.toThrow(ForbiddenException);
  });

  it('findOneForUser allows a LEADER to fetch their own Bacenta', async () => {
    const fakePrisma: any = makeFakePrisma();
    fakePrisma.bacenta.findUnique.mockResolvedValueOnce({
      id: 'bac-damas-noella',
      governorId: 'gov-noella',
      governor: { areaId: 'area-2' },
      people: [],
    });
    const service = new BacentasService(fakePrisma);

    const leaderAtThisBacenta: AuthenticatedUser = {
      userId: 'leader-2',
      roleId: 'r-leader',
      roleName: 'LEADER',
      permissions: ['bacenta:view:own'],
      scope: { type: 'BACENTA', bacentaId: 'bac-damas-noella' },
    };

    const result = await service.findOneForUser('bac-damas-noella', leaderAtThisBacenta);
    expect(result.id).toBe('bac-damas-noella');
  });
});
