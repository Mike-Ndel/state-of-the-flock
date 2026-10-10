import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { BacentasService } from './bacentas.service';
import { AuthenticatedUser } from '../../common/types/authenticated-user.type';

function makeFakePrisma(overrides: any = {}) {
  return {
    governor: { findUnique: jest.fn().mockResolvedValue({ id: 'gov-noella', areaId: 'area-2' }) },
    bacenta: {
      create: jest.fn(async ({ data }: any) => ({ id: `bac-${data.name}-${data.governorId}`, ...data })),
      findUnique: jest.fn(),
      findMany: jest.fn().mockResolvedValue([]),
    },
    auditLog: { create: jest.fn().mockResolvedValue({}) },
    ...overrides,
  };
}

describe('BacentasService', () => {
  it('creates two Bacentas named "Damas" under two different Governors without any conflict — the core church rule', async () => {
    const fakePrisma: any = makeFakePrisma();
    fakePrisma.governor.findUnique.mockResolvedValueOnce({ id: 'gov-noella', areaId: 'area-2' });
    const service = new BacentasService(fakePrisma);

    const damasNoella = await service.create({ name: 'Damas', governorId: 'gov-noella' }, 'actor-1');

    fakePrisma.governor.findUnique.mockResolvedValueOnce({ id: 'gov-samuel', areaId: 'area-2' });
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
