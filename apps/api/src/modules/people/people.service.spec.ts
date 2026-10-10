import { ForbiddenException } from '@nestjs/common';
import { PeopleService } from './people.service';
import { AuthenticatedUser } from '../../common/types/authenticated-user.type';

function makeFakePrisma(overrides: any = {}) {
  return {
    bacenta: { findUnique: jest.fn().mockResolvedValue({ id: 'bac-A', governorId: 'gov-A', governor: { areaId: 'area-1' } }) },
    person: {
      create: jest.fn(async ({ data }: any) => ({ id: 'person-new', ...data })),
      findFirst: jest.fn().mockResolvedValue(null),
      findUnique: jest.fn(),
      findMany: jest.fn(async () => []),
    },
    auditLog: { create: jest.fn().mockResolvedValue({}) },
    ...overrides,
  };
}

const governorAtBacentaA: AuthenticatedUser = {
  userId: 'gov-user-1', roleId: 'r-governor', roleName: 'GOVERNOR',
  permissions: ['person:create'], scope: { type: 'GOVERNOR', governorId: 'gov-A' },
};
const governorAtBacentaB: AuthenticatedUser = {
  userId: 'gov-user-2', roleId: 'r-governor', roleName: 'GOVERNOR',
  permissions: ['person:create'], scope: { type: 'GOVERNOR', governorId: 'gov-B' },
};

describe('PeopleService', () => {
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
});
