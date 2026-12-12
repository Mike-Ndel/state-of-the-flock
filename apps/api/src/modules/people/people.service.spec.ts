import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { PeopleService } from './people.service';
import { AuthenticatedUser } from '../../common/types/authenticated-user.type';

function makeFakePrisma(overrides: any = {}) {
  const prisma: any = {
    bacenta: {
      findUnique: jest.fn().mockResolvedValue({
        id: 'bac-A',
        governorId: 'gov-A',
        isActive: true,
        governor: {
          areaId: 'area-1',
          isActive: true,
          area: { isActive: true },
          service: { isActive: true },
        },
      }),
    },
    person: {
      create: jest.fn(async ({ data }: any) => ({ id: 'person-new', ...data })),
      findFirst: jest.fn().mockResolvedValue(null),
      findUnique: jest.fn(),
      findMany: jest.fn(async () => []),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    auditLog: { create: jest.fn().mockResolvedValue({}) },
    $queryRaw: jest.fn().mockResolvedValue([]),
    $transaction: jest.fn(async (callback: any) => callback(prisma)),
    ...overrides,
  };
  return prisma;
}

const superAdmin: AuthenticatedUser = { userId: 'admin-1', roleId: 'r-admin', roleName: 'SUPER_ADMIN', permissions: ['person:manage'], scope: { type: 'ALL' } };
const personSnapshot = {
  id: 'person-1',
  stfCode: 'STF-00001',
  fullName: 'Old Name',
  phone: '123',
  isFirstTimer: false,
  bacentaId: 'bac-A',
  bacenta: {
    id: 'bac-A',
    governorId: 'gov-A',
    isActive: true,
    governor: {
      areaId: 'area-1',
      isActive: true,
      area: { isActive: true },
      service: { isActive: true },
    },
  },
};
const editDto: any = { expected: { fullName: 'Old Name', phone: '123', isFirstTimer: false, bacentaId: 'bac-A' }, fullName: 'New Name' };

const governorAtBacentaA: AuthenticatedUser = {
  userId: 'gov-user-1', roleId: 'r-governor', roleName: 'GOVERNOR',
  permissions: ['person:create'], scope: { type: 'GOVERNOR', governorId: 'gov-A' },
};
const governorAtBacentaB: AuthenticatedUser = {
  userId: 'gov-user-2', roleId: 'r-governor', roleName: 'GOVERNOR',
  permissions: ['person:create'], scope: { type: 'GOVERNOR', governorId: 'gov-B' },
};

describe('PeopleService', () => {
  describe('admin directory', () => {
    it('requires a SUPER_ADMIN and returns validated pagination/filter state', async () => {
      const person = { id: 'person-1', stfCode: 'STF-00001', fullName: 'First Timer', bacentaId: 'bac-A' };
      const fakePrisma: any = makeFakePrisma({
        person: {
          count: jest.fn().mockResolvedValue(21),
          findMany: jest.fn().mockResolvedValue([person]),
        },
      });
      const result = await new PeopleService(fakePrisma).findAdminDirectory(superAdmin, {
        isFirstTimer: true, areaId: 'area-1', governorId: 'gov-A', bacentaId: 'bac-A',
        sort: 'NAME_ASC', page: 2, pageSize: 10,
      });

      expect(result).toEqual({ items: [person], total: 21, page: 2, pageSize: 10, totalPages: 3 });
      expect(fakePrisma.person.count).toHaveBeenCalledWith({ where: { AND: [
        { isFirstTimer: true },
        { bacenta: { governor: { areaId: 'area-1' } } },
        { bacenta: { governorId: 'gov-A' } },
        { bacentaId: 'bac-A' },
      ] } });
      expect(fakePrisma.person.findMany).toHaveBeenCalledWith(expect.objectContaining({
        skip: 10, take: 10, orderBy: [{ fullName: 'asc' }, { id: 'asc' }],
      }));
    });

    it.each([governorAtBacentaA, governorAtBacentaB])('denies non-Super Admins', async (actor) => {
      const fakePrisma: any = makeFakePrisma({ person: { count: jest.fn(), findMany: jest.fn() } });
      await expect(new PeopleService(fakePrisma).findAdminDirectory(actor, {})).rejects.toThrow(ForbiddenException);
      expect(fakePrisma.person.findMany).not.toHaveBeenCalled();
    });

    it('counts unique First Timers by actual follow-up status within their region and date range', async () => {
      const fakePrisma: any = makeFakePrisma({
        person: { count: jest.fn().mockResolvedValueOnce(8).mockResolvedValueOnce(3) },
        followUp: { findMany: jest.fn().mockResolvedValueOnce([{ personId: 'p1' }, { personId: 'p2' }]).mockResolvedValueOnce([{ personId: 'p3' }]) },
      });
      const result = await new PeopleService(fakePrisma).firstTimerSummary(superAdmin, {
        dateFrom: '2025-01-01', dateTo: '2025-01-31', areaId: 'area-1',
      });

      expect(result).toEqual({ total: 8, registeredInRange: 3, withOutstandingFollowUps: 2, withCompletedFollowUps: 1 });
      expect(fakePrisma.followUp.findMany.mock.calls[0][0].where.AND).toContainEqual({ status: { in: ['OPEN', 'OVERDUE'] } });
      expect(fakePrisma.followUp.findMany.mock.calls[0][0].distinct).toEqual(['personId']);
      expect(fakePrisma.person.count.mock.calls[1][0].where.AND).toContainEqual({
        createdAt: { gte: new Date('2025-01-01'), lte: new Date('2025-01-31T23:59:59.999Z') },
      });
    });

    it('exports escaped filtered CSV without formula execution prefixes', async () => {
      const person = {
        stfCode: 'STF-00001',
        fullName: '=1+1',
        phone: null,
        isFirstTimer: true,
        bacenta: { name: 'Hope, East', governor: { area: { name: 'Area A' }, service: { name: 'Sunday' }, displayName: 'Governor "One"' } },
        attendance: [],
        followUps: [],
      };
      const fakePrisma: any = makeFakePrisma({
        person: { findMany: jest.fn().mockResolvedValueOnce([person]).mockResolvedValueOnce([]) },
      });
      const csv = await new PeopleService(fakePrisma).exportAdminDirectory(superAdmin, { isFirstTimer: true });

      expect(csv).toContain('"\'=1+1"');
      expect(csv).toContain('"Hope, East"');
      expect(csv).toContain('"Governor ""One"""');
      expect(fakePrisma.person.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { AND: [{ isFirstTimer: true }] }, take: 500 }));
    });
  });

  it('allows a Governor to add a person to their own Bacenta', async () => {
    const fakePrisma: any = makeFakePrisma();
    const service = new PeopleService(fakePrisma);
    const result = await service.create({ fullName: 'Test Person', bacentaId: 'bac-A' }, governorAtBacentaA.userId, governorAtBacentaA);
    expect(result.fullName).toBe('Test Person');
    expect(result.stfCode).toBe('STF-00001');
  });

  it('rejects a Governor adding a person to a Bacenta belonging to a different Governor (core security requirement)', async () => {
    const fakePrisma: any = makeFakePrisma();
    const service = new PeopleService(fakePrisma);
    await expect(
      service.create({ fullName: 'Test Person', bacentaId: 'bac-A' }, governorAtBacentaB.userId, governorAtBacentaB),
    ).rejects.toThrow(ForbiddenException);
  });

  it('generates the next sequential STF code after the current maximum', async () => {
    const fakePrisma: any = makeFakePrisma({
      person: {
        create: jest.fn(async ({ data }: any) => ({ id: 'person-new', ...data })),
        findFirst: jest.fn().mockResolvedValue({ stfCode: 'STF-04151' }),
        findUnique: jest.fn(),
        findMany: jest.fn(async () => []),
      },
    });
    const service = new PeopleService(fakePrisma);
    const result = await service.create({ fullName: 'Next Person', bacentaId: 'bac-A' }, governorAtBacentaA.userId, governorAtBacentaA);
    expect(result.stfCode).toBe('STF-04152');
  });

  it('retries only a generated STF-code uniqueness conflict in a fresh transaction', async () => {
    const created = { id: 'person-after-retry', stfCode: 'STF-00003', fullName: 'Retry Person', bacentaId: 'bac-A' };
    const fakePrisma: any = makeFakePrisma({
      person: {
        create: jest.fn().mockRejectedValueOnce({ code: 'P2002', meta: { target: ['stfCode'] } }).mockResolvedValueOnce(created),
        findFirst: jest.fn().mockResolvedValueOnce({ stfCode: 'STF-00001' }).mockResolvedValueOnce({ stfCode: 'STF-00002' }),
        findUnique: jest.fn(), findMany: jest.fn(),
      },
    });
    const result = await new PeopleService(fakePrisma).create({ fullName: 'Retry Person', bacentaId: 'bac-A' }, governorAtBacentaA.userId, governorAtBacentaA);
    expect(result).toBe(created);
    expect(fakePrisma.person.create.mock.calls.map((call: any[]) => call[0].data.stfCode)).toEqual(['STF-00002', 'STF-00003']);
    expect(fakePrisma.$transaction).toHaveBeenCalledTimes(2);
  });

  it('does not retry unrelated creation failures', async () => {
    const fakePrisma: any = makeFakePrisma({
      person: { create: jest.fn().mockRejectedValue(new Error('database unavailable')), findFirst: jest.fn(), findUnique: jest.fn(), findMany: jest.fn() },
    });
    await expect(new PeopleService(fakePrisma).create({ fullName: 'Retry Person', bacentaId: 'bac-A' }, governorAtBacentaA.userId, governorAtBacentaA)).rejects.toThrow('database unavailable');
    expect(fakePrisma.$transaction).toHaveBeenCalledTimes(1);
  });

  it('bounds generated-code retries and returns a conflict when contention persists', async () => {
    const fakePrisma: any = makeFakePrisma({
      person: {
        create: jest.fn().mockRejectedValue({ code: 'P2002', meta: { target: ['stfCode'] } }),
        findFirst: jest.fn().mockResolvedValue({ stfCode: 'STF-00001' }),
        findUnique: jest.fn(), findMany: jest.fn(),
      },
    });
    await expect(new PeopleService(fakePrisma).create({ fullName: 'Contended Person', bacentaId: 'bac-A' }, governorAtBacentaA.userId, governorAtBacentaA)).rejects.toThrow(ConflictException);
    expect(fakePrisma.$transaction).toHaveBeenCalledTimes(5);
    expect(fakePrisma.person.create).toHaveBeenCalledTimes(5);
  });

  it('respects an explicitly provided stfCode (e.g. from the migration pipeline) instead of generating one', async () => {
    const fakePrisma: any = makeFakePrisma();
    const service = new PeopleService(fakePrisma);
    const result = await service.create({ fullName: 'Migrated Person', bacentaId: 'bac-A', stfCode: 'STF-00042' }, governorAtBacentaA.userId, governorAtBacentaA);
    expect(result.stfCode).toBe('STF-00042');
    expect(fakePrisma.person.findFirst).not.toHaveBeenCalled();
  });

  describe('findAllForUser — bacentaId param cannot escape LEADER scope', () => {
    const leaderAtBacentaA: AuthenticatedUser = {
      userId: 'leader-1', roleId: 'r-leader', roleName: 'LEADER',
      permissions: ['person:view:own_unit'], scope: { type: 'BACENTA', bacentaId: 'bac-A' },
    };

    it('AND-combines scope and the bacentaId query param rather than letting the param overwrite scope', async () => {
      const fakePrisma: any = makeFakePrisma();
      const service = new PeopleService(fakePrisma);
      await service.findAllForUser(leaderAtBacentaA, undefined, 'bac-B');
      const callArgs = fakePrisma.person.findMany.mock.calls[0][0];
      expect(callArgs.where).toEqual({ AND: [{ bacentaId: 'bac-A' }, { bacentaId: 'bac-B' }] });
    });

    it("a legitimate bacentaId matching the Leader's own scope still works", async () => {
      const fakePrisma: any = makeFakePrisma();
      const service = new PeopleService(fakePrisma);
      await service.findAllForUser(leaderAtBacentaA, undefined, 'bac-A');
      const callArgs = fakePrisma.person.findMany.mock.calls[0][0];
      expect(callArgs.where).toEqual({ AND: [{ bacentaId: 'bac-A' }, { bacentaId: 'bac-A' }] });
    });

    it('filters by isFirstTimer when explicitly provided (admin First Timers view)', async () => {
      const fakePrisma: any = makeFakePrisma();
      const service = new PeopleService(fakePrisma);
      await service.findAllForUser(leaderAtBacentaA, undefined, undefined, true);
      const callArgs = fakePrisma.person.findMany.mock.calls[0][0];
      expect(callArgs.where.AND).toContainEqual({ isFirstTimer: true });
    });

    it('omits the isFirstTimer condition entirely when not provided (undefined, not false)', async () => {
      const fakePrisma: any = makeFakePrisma();
      const service = new PeopleService(fakePrisma);
      await service.findAllForUser(leaderAtBacentaA);
      const callArgs = fakePrisma.person.findMany.mock.calls[0][0];
      expect(callArgs.where.AND).not.toContainEqual(expect.objectContaining({ isFirstTimer: expect.anything() }));
    });
  });

  describe('update', () => {
    function makeUpdatePrisma(overrides: any = {}) {
      return makeFakePrisma({
        person: { create: jest.fn(), findFirst: jest.fn(), findUnique: jest.fn().mockResolvedValue(personSnapshot), findMany: jest.fn(), updateMany: jest.fn().mockResolvedValue({ count: 1 }), },
        ...overrides,
      });
    }

    it('updates allowed fields atomically and audits field names without personal values', async () => {
      const fake = makeUpdatePrisma();
      await new PeopleService(fake).update('person-1', editDto, superAdmin);
      expect(fake.person.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'person-1', ...editDto.expected }, data: { fullName: 'New Name' } }));
      expect(fake.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ userId: 'admin-1', action: 'PERSON_UPDATED', entityId: 'person-1', metadata: { changedFields: ['fullName'] } }) }));
    });

    it('rejects a person outside the actor scope', async () => {
      const fake = makeUpdatePrisma();
      await expect(new PeopleService(fake).update('person-1', editDto, governorAtBacentaB)).rejects.toThrow(ForbiddenException);
      expect(fake.person.updateMany).not.toHaveBeenCalled();
    });

    it('rejects a nonexistent destination Bacenta', async () => {
      const fake = makeUpdatePrisma({ bacenta: { findUnique: jest.fn().mockResolvedValue(null) } });
      await expect(new PeopleService(fake).update('person-1', { ...editDto, bacentaId: 'missing' }, superAdmin)).rejects.toThrow(NotFoundException);
      expect(fake.person.updateMany).not.toHaveBeenCalled();
    });

    it('rejects an assignment outside the actor scope', async () => {
      const fake = makeUpdatePrisma({ bacenta: { findUnique: jest.fn().mockResolvedValue({
        id: 'bac-B',
        governorId: 'gov-B',
        isActive: true,
        governor: { areaId: 'area-2', isActive: true, area: { isActive: true }, service: { isActive: true } },
      }) } });
      await expect(new PeopleService(fake).update('person-1', { ...editDto, bacentaId: 'bac-B' }, governorAtBacentaA)).rejects.toThrow(ForbiddenException);
      expect(fake.person.updateMany).not.toHaveBeenCalled();
    });

    it('returns a conflict when the expected snapshot is stale', async () => {
      const fake = makeUpdatePrisma({ person: { create: jest.fn(), findFirst: jest.fn(), findUnique: jest.fn().mockResolvedValue(personSnapshot), findMany: jest.fn(), updateMany: jest.fn().mockResolvedValue({ count: 0 }) } });
      await expect(new PeopleService(fake).update('person-1', editDto, superAdmin)).rejects.toThrow(ConflictException);
      expect(fake.auditLog.create).not.toHaveBeenCalled();
    });

    it('does not write or audit unchanged partial values', async () => {
      const fake = makeUpdatePrisma();
      await new PeopleService(fake).update('person-1', { expected: editDto.expected, fullName: 'Old Name' }, superAdmin);
      expect(fake.person.updateMany).not.toHaveBeenCalled();
      expect(fake.auditLog.create).not.toHaveBeenCalled();
    });

    it('keeps the update and audit in one transaction so audit failure rejects the operation', async () => {
      const fake = makeUpdatePrisma({ auditLog: { create: jest.fn().mockRejectedValue(new Error('audit failure')) } });
      await expect(new PeopleService(fake).update('person-1', editDto, superAdmin)).rejects.toThrow('audit failure');
      expect(fake.$transaction).toHaveBeenCalled();
      expect(fake.person.updateMany).toHaveBeenCalled();
    });
  });
});
