import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { FollowUpService } from './follow-up.service';
import { AuthenticatedUser } from '../../common/types/authenticated-user.type';

const person = { id: 'p1', bacentaId: 'bac-A', bacenta: { governorId: 'gov-A', governor: { areaId: 'area-1' } } };
const eligibleGovernor = {
  id: 'gov-1', email: 'governor@example.test', phone: null, isActive: true, role: { name: 'GOVERNOR', permissions: [{ permission: { key: 'followup:manage:own_unit' } }] },
  governorId: 'gov-A', areaId: null, bacentaId: null,
};
const inScopeFollowUp = { id: 'fu-1', personId: 'p1', type: 'PHONE_CALL', note: 'Check in', dueDate: null, status: 'OPEN', assignedToId: 'gov-1', person };

function makeFakePrisma(overrides: any = {}) {
  const prisma: any = {
    person: { findUnique: jest.fn().mockResolvedValue(person) },
    user: { findUnique: jest.fn().mockResolvedValue(eligibleGovernor), findMany: jest.fn().mockResolvedValue([eligibleGovernor]) },
    followUp: {
      create: jest.fn(async ({ data }: any) => ({ id: 'fu-1', status: 'OPEN', ...data })),
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      findMany: jest.fn().mockResolvedValue([]),
      findUnique: jest.fn().mockResolvedValue(inScopeFollowUp),
      update: jest.fn(async ({ data }: any) => ({ ...inScopeFollowUp, ...data })),
    },
    auditLog: { create: jest.fn().mockResolvedValue({}) },
    $queryRaw: jest.fn().mockResolvedValue([]),
    $transaction: jest.fn(async (callback: any) => callback(prisma)),
    ...overrides,
  };
  return prisma;
}

const governorAtBacentaA: AuthenticatedUser = { userId: 'gov-1', roleId: 'r-governor', roleName: 'GOVERNOR', permissions: ['followup:manage:own_unit'], scope: { type: 'GOVERNOR', governorId: 'gov-A' } };
const governorAtBacentaB: AuthenticatedUser = { userId: 'gov-2', roleId: 'r-governor', roleName: 'GOVERNOR', permissions: ['followup:manage:own_unit'], scope: { type: 'GOVERNOR', governorId: 'gov-B' } };

describe('FollowUpService', () => {
  it('creates a scoped follow-up assigned to the actor by default and audits it transactionally', async () => {
    const fake: any = makeFakePrisma();
    const result = await new FollowUpService(fake).create({ personId: 'p1', type: 'PHONE_CALL', note: 'Missed 2 Sundays' }, governorAtBacentaA);
    expect(result.type).toBe('PHONE_CALL');
    expect(fake.followUp.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ assignedToId: 'gov-1' }) }));
    expect(fake.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ action: 'FOLLOW_UP_CREATED' }) }));
    expect(fake.$transaction).toHaveBeenCalled();
  });

  it('rejects creating a follow-up for a person outside the acting Governor scope', async () => {
    const fake: any = makeFakePrisma();
    await expect(new FollowUpService(fake).create({ personId: 'p1', type: 'PHONE_CALL' }, governorAtBacentaB)).rejects.toThrow(ForbiddenException);
    expect(fake.followUp.create).not.toHaveBeenCalled();
  });

  it('rejects missing and ineligible assignees', async () => {
    const missing: any = makeFakePrisma({ user: { findUnique: jest.fn().mockResolvedValue(null), findMany: jest.fn() } });
    await expect(new FollowUpService(missing).create({ personId: 'p1', type: 'PHONE_CALL', assignedToId: 'missing' }, governorAtBacentaA)).rejects.toThrow(NotFoundException);

    const outsideScope = { ...eligibleGovernor, governorId: 'gov-B' };
    const ineligible: any = makeFakePrisma({ user: { findUnique: jest.fn().mockResolvedValue(outsideScope), findMany: jest.fn() } });
    await expect(new FollowUpService(ineligible).create({ personId: 'p1', type: 'PHONE_CALL', assignedToId: 'other-governor' }, governorAtBacentaA)).rejects.toThrow(BadRequestException);
  });

  it('lists only active follow-up managers whose role scope covers the selected person', async () => {
    const areaManager = { ...eligibleGovernor, id: 'area-manager', role: { name: 'OVERSEER', permissions: [{ permission: { key: 'followup:manage:own_unit' } }] }, governorId: null, areaId: 'area-1' };
    const otherGovernor = { ...eligibleGovernor, id: 'other', governorId: 'gov-B' };
    const noPermission = { ...eligibleGovernor, id: 'no-permission', role: { name: 'GOVERNOR', permissions: [] } };
    const inactive = { ...eligibleGovernor, id: 'inactive', isActive: false };
    const fake: any = makeFakePrisma({ user: { findUnique: jest.fn(), findMany: jest.fn().mockResolvedValue([eligibleGovernor, areaManager, otherGovernor, noPermission, inactive]) } });
    const result = await new FollowUpService(fake).listAssignees('p1', governorAtBacentaA);
    expect(result.map((entry: any) => entry.id)).toEqual(['gov-1', 'area-manager']);
  });

  it('rejects assignee listing for a person outside the actor scope', async () => {
    const fake: any = makeFakePrisma();
    await expect(new FollowUpService(fake).listAssignees('p1', governorAtBacentaB)).rejects.toThrow(ForbiddenException);
    expect(fake.user.findMany).not.toHaveBeenCalled();
  });

  it('flips OPEN + overdue follow-ups to OVERDUE before listing (scoped)', async () => {
    const fake: any = makeFakePrisma();
    await new FollowUpService(fake).findAllForUser(governorAtBacentaA, { status: 'OPEN' });
    const callArgs = fake.followUp.updateMany.mock.calls[0][0];
    expect(callArgs.data).toEqual({ status: 'OVERDUE' });
    expect(callArgs.where.AND).toContainEqual(expect.objectContaining({ status: 'OPEN', dueDate: expect.objectContaining({ lt: expect.any(Date) }) }));
    expect(fake.followUp.findMany.mock.calls[0][0].include.assignedTo).toBeDefined();
  });

  it('updates an in-scope follow-up and audits field names without note contents', async () => {
    const fake: any = makeFakePrisma();
    const result = await new FollowUpService(fake).update('fu-1', { note: 'Updated context', type: 'HOME_VISIT' }, governorAtBacentaA);
    expect(fake.$queryRaw).toHaveBeenCalled();
    expect(result.note).toBe('Updated context');
    expect(fake.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ action: 'FOLLOW_UP_UPDATED', metadata: { changedFields: ['type', 'note'] } }) }));
  });

  it('rejects update of an out-of-scope follow-up and of a completed follow-up', async () => {
    const outOfScope: any = makeFakePrisma({ followUp: { findUnique: jest.fn().mockResolvedValue(inScopeFollowUp), update: jest.fn() } });
    await expect(new FollowUpService(outOfScope).update('fu-1', { note: 'x' }, governorAtBacentaB)).rejects.toThrow(ForbiddenException);
    expect(outOfScope.followUp.update).not.toHaveBeenCalled();

    const done: any = makeFakePrisma({ followUp: { findUnique: jest.fn().mockResolvedValue({ ...inScopeFollowUp, status: 'DONE' }), update: jest.fn() } });
    await expect(new FollowUpService(done).update('fu-1', { note: 'x' }, governorAtBacentaA)).rejects.toThrow(ConflictException);
  });

  it('records completion time and outcome separately from the original note', async () => {
    const fake: any = makeFakePrisma();
    const result = await new FollowUpService(fake).complete('fu-1', { completionNote: 'Visited, doing well' }, governorAtBacentaA);
    expect(result.status).toBe('DONE');
    expect(result.note).toBe('Check in');
    expect(result.completionNote).toBe('Visited, doing well');
    expect(result.completedAt).toBeInstanceOf(Date);
  });

  it('rejects completing out-of-scope and already completed follow-ups', async () => {
    const fake: any = makeFakePrisma();
    await expect(new FollowUpService(fake).complete('fu-1', {}, governorAtBacentaB)).rejects.toThrow(ForbiddenException);
    const done: any = makeFakePrisma({ followUp: { findUnique: jest.fn().mockResolvedValue({ ...inScopeFollowUp, status: 'DONE' }) } });
    await expect(new FollowUpService(done).complete('fu-1', {}, governorAtBacentaA)).rejects.toThrow(ConflictException);
  });

  it('keeps the update rolled back when audit creation fails', async () => {
    const fake: any = makeFakePrisma({ auditLog: { create: jest.fn().mockRejectedValue(new Error('audit failure')) } });
    await expect(new FollowUpService(fake).update('fu-1', { note: 'new note' }, governorAtBacentaA)).rejects.toThrow('audit failure');
    expect(fake.$transaction).toHaveBeenCalled();
    expect(fake.followUp.update).toHaveBeenCalled();
  });

  describe('findAllForUser filters', () => {
    const leader: AuthenticatedUser = { userId: 'leader-1', roleId: 'r-leader', roleName: 'LEADER', permissions: [], scope: { type: 'BACENTA', bacentaId: 'bac-A' } };
    it('AND-combines scope with drill-down bacenta filters', async () => {
      const fake: any = makeFakePrisma();
      await new FollowUpService(fake).findAllForUser(leader, { bacentaId: 'bac-B' });
      const where = fake.followUp.findMany.mock.calls[0][0].where;
      expect(where.AND).toContainEqual({ person: { bacentaId: 'bac-A' } });
      expect(where.AND).toContainEqual({ person: { bacentaId: 'bac-B' } });
    });
  });
});
