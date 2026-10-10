import { ForbiddenException } from '@nestjs/common';
import { FollowUpService } from './follow-up.service';
import { AuthenticatedUser } from '../../common/types/authenticated-user.type';

function makeFakePrisma(overrides: any = {}) {
  return {
    person: { findUnique: jest.fn().mockResolvedValue({ id: 'p1', bacentaId: 'bac-A', bacenta: { governorId: 'gov-A', governor: { areaId: 'area-1' } } }) },
    followUp: {
      create: jest.fn(async ({ data }: any) => ({ id: 'fu-1', status: 'OPEN', ...data })),
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      findMany: jest.fn().mockResolvedValue([]),
      findUnique: jest.fn(),
      update: jest.fn(async ({ data }: any) => ({ id: 'fu-1', ...data })),
    },
    auditLog: { create: jest.fn().mockResolvedValue({}) },
    ...overrides,
  };
}

const governorAtBacentaA: AuthenticatedUser = { userId: 'gov-1', roleId: 'r-governor', roleName: 'GOVERNOR', permissions: ['followup:manage:own_unit'], scope: { type: 'GOVERNOR', governorId: 'gov-A' } };
const governorAtBacentaB: AuthenticatedUser = { userId: 'gov-2', roleId: 'r-governor', roleName: 'GOVERNOR', permissions: ['followup:manage:own_unit'], scope: { type: 'GOVERNOR', governorId: 'gov-B' } };

describe('FollowUpService', () => {
  it('creates a follow-up for a person within the acting Governor scope', async () => {
    const fakePrisma: any = makeFakePrisma();
    const service = new FollowUpService(fakePrisma);
    const result = await service.create({ personId: 'p1', type: 'PHONE_CALL', note: 'Missed 2 Sundays' }, governorAtBacentaA);
    expect(result.type).toBe('PHONE_CALL');
    expect(fakePrisma.auditLog.create).toHaveBeenCalled();
  });

  it('rejects creating a follow-up for a person outside the acting Governor scope', async () => {
    const fakePrisma: any = makeFakePrisma();
    const service = new FollowUpService(fakePrisma);
    await expect(service.create({ personId: 'p1', type: 'PHONE_CALL' }, governorAtBacentaB)).rejects.toThrow(ForbiddenException);
  });

  it('flips OPEN + overdue follow-ups to OVERDUE before listing (scoped)', async () => {
    const fakePrisma: any = makeFakePrisma();
    const service = new FollowUpService(fakePrisma);
    await service.findAllForUser(governorAtBacentaA, { status: 'OPEN' });
    const callArgs = fakePrisma.followUp.updateMany.mock.calls[0][0];
    expect(callArgs.data).toEqual({ status: 'OVERDUE' });
    expect(callArgs.where.AND).toContainEqual(expect.objectContaining({ status: 'OPEN', dueDate: expect.objectContaining({ lt: expect.any(Date) }) }));
  });

  it('rejects completing a follow-up belonging to a person outside scope', async () => {
    const fakePrisma: any = makeFakePrisma();
    fakePrisma.followUp.findUnique.mockResolvedValueOnce({ id: 'fu-1', note: null, person: { bacentaId: 'bac-A', bacenta: { governorId: 'gov-A', governor: { areaId: 'area-1' } } } });
    const service = new FollowUpService(fakePrisma);
    await expect(service.complete('fu-1', {}, governorAtBacentaB)).rejects.toThrow(ForbiddenException);
  });

  it('completes a follow-up within scope and sets DONE + completedAt', async () => {
    const fakePrisma: any = makeFakePrisma();
    fakePrisma.followUp.findUnique.mockResolvedValueOnce({ id: 'fu-1', note: null, person: { bacentaId: 'bac-A', bacenta: { governorId: 'gov-A', governor: { areaId: 'area-1' } } } });
    const service = new FollowUpService(fakePrisma);
    const result = await service.complete('fu-1', { note: 'Visited, doing well' }, governorAtBacentaA);
    expect(result.status).toBe('DONE');
    expect(result.note).toBe('Visited, doing well');
  });

  describe('findAllForUser — admin drill-down filters cannot escape LEADER scope', () => {
    const leaderAtBacentaA: AuthenticatedUser = { userId: 'leader-1', roleId: 'r-leader', roleName: 'LEADER', permissions: [], scope: { type: 'BACENTA', bacentaId: 'bac-A' } };

    it('AND-combines scope with an admin-style bacentaId filter, never letting it overwrite scope', async () => {
      const fakePrisma: any = makeFakePrisma();
      const service = new FollowUpService(fakePrisma);
      await service.findAllForUser(leaderAtBacentaA, { bacentaId: 'bac-B' });
      const callArgs = fakePrisma.followUp.findMany.mock.calls[0][0];
      expect(callArgs.where.AND).toContainEqual({ person: { bacentaId: 'bac-A' } });
      expect(callArgs.where.AND).toContainEqual({ person: { bacentaId: 'bac-B' } });
    });
  });
});
