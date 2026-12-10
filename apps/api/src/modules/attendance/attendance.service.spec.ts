import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { AttendanceService } from './attendance.service';
import { AuthenticatedUser } from '../../common/types/authenticated-user.type';

function makeFakePrisma(overrides: any = {}) {
  const base: any = {
    bacenta: { findUnique: jest.fn().mockResolvedValue({ id: 'bac-A', governorId: 'gov-A', governor: { areaId: 'area-1' } }) },
    attendanceSession: {
      findUnique: jest.fn(),
      findMany: jest.fn().mockResolvedValue([]),
      create: jest.fn(async ({ data }: any) => ({ id: 'sess-1', ...data })),
      update: jest.fn(async ({ data }: any) => ({ id: 'sess-1', ...data })),
    },
    person: { findMany: jest.fn().mockResolvedValue([{ id: 'p1', bacentaId: 'bac-A' }]) },
    attendanceRecord: { upsert: jest.fn(async ({ create }: any) => ({ id: 'rec-1', ...create })) },
    auditLog: { create: jest.fn().mockResolvedValue({}) },
    $queryRaw: jest.fn().mockResolvedValue([]),
  };
  const prisma = { ...base, ...overrides } as any;
  prisma.$transaction = jest.fn(async (operation: any) =>
    typeof operation === 'function' ? operation(prisma) : Promise.all(operation),
  );
  return prisma;
}

const governorAtBacentaA: AuthenticatedUser = {
  userId: 'gov-1', roleId: 'r-governor', roleName: 'GOVERNOR',
  permissions: ['attendance:record', 'attendance:submit'], scope: { type: 'GOVERNOR', governorId: 'gov-A' },
};
const governorAtBacentaB: AuthenticatedUser = {
  userId: 'gov-2', roleId: 'r-governor', roleName: 'GOVERNOR',
  permissions: ['attendance:record', 'attendance:submit'], scope: { type: 'GOVERNOR', governorId: 'gov-B' },
};
const overseerAtArea1: AuthenticatedUser = {
  userId: 'overseer-1', roleId: 'r-overseer', roleName: 'OVERSEER',
  permissions: ['attendance:review'], scope: { type: 'AREA', areaId: 'area-1' },
};

describe('AttendanceService', () => {
  describe('openSession', () => {
    it('rejects a Governor opening a session for a Bacenta outside their scope', async () => {
      const fakePrisma: any = makeFakePrisma();
      const service = new AttendanceService(fakePrisma);
      await expect(
        service.openSession({ bacentaId: 'bac-A', sundayDate: '2026-08-16' }, governorAtBacentaB),
      ).rejects.toThrow(ForbiddenException);
    });

    it('is idempotent — returns the existing session instead of creating a duplicate', async () => {
      const fakePrisma: any = makeFakePrisma();
      fakePrisma.attendanceSession.findUnique.mockResolvedValueOnce({ id: 'existing-sess', bacentaId: 'bac-A', sundayDate: new Date('2026-08-16'), status: 'OPEN' });
      const service = new AttendanceService(fakePrisma);
      const result = await service.openSession({ bacentaId: 'bac-A', sundayDate: '2026-08-16' }, governorAtBacentaA);
      expect(result.id).toBe('existing-sess');
      expect(fakePrisma.attendanceSession.create).not.toHaveBeenCalled();
    });
  });

  describe('recordAttendance', () => {
    function sessionFixture(status: string) {
      return { id: 'sess-1', bacentaId: 'bac-A', status, bacenta: { governorId: 'gov-A', governor: { areaId: 'area-1' } }, records: [] };
    }

    it('rejects recording attendance once a session is no longer OPEN', async () => {
      const fakePrisma: any = makeFakePrisma();
      fakePrisma.attendanceSession.findUnique.mockResolvedValueOnce(sessionFixture('SUBMITTED'));
      const service = new AttendanceService(fakePrisma);
      await expect(
        service.recordAttendance('sess-1', { marks: [{ personId: 'p1', present: true }] }, governorAtBacentaA),
      ).rejects.toThrow(ConflictException);
    });

    it('rejects marking a person who does not belong to the session Bacenta', async () => {
      const fakePrisma: any = makeFakePrisma();
      fakePrisma.attendanceSession.findUnique.mockResolvedValueOnce(sessionFixture('OPEN'));
      fakePrisma.person.findMany.mockResolvedValueOnce([{ id: 'p1', bacentaId: 'bac-OTHER' }]);
      const service = new AttendanceService(fakePrisma);
      await expect(
        service.recordAttendance('sess-1', { marks: [{ personId: 'p1', present: true }] }, governorAtBacentaA),
      ).rejects.toThrow(BadRequestException);
    });

    it('records marks successfully when session is OPEN and people belong to the Bacenta', async () => {
      const fakePrisma: any = makeFakePrisma();
      fakePrisma.attendanceSession.findUnique.mockResolvedValueOnce(sessionFixture('OPEN'));
      const service = new AttendanceService(fakePrisma);
      const result = await service.recordAttendance('sess-1', { marks: [{ personId: 'p1', present: true }] }, governorAtBacentaA);
      expect(result).toHaveLength(1);
      expect(fakePrisma.attendanceRecord.upsert).toHaveBeenCalledTimes(1);
      expect(fakePrisma.$queryRaw).toHaveBeenCalledTimes(1);
      expect(fakePrisma.$transaction).toHaveBeenCalledWith(expect.any(Function));
    });
  });

  describe('submitSession — double-submit prevention', () => {
    it('allows submitting an OPEN session', async () => {
      const fakePrisma: any = makeFakePrisma();
      fakePrisma.attendanceSession.findUnique.mockResolvedValueOnce({ id: 'sess-1', bacentaId: 'bac-A', status: 'OPEN', bacenta: { governorId: 'gov-A', governor: { areaId: 'area-1' } }, records: [] });
      const service = new AttendanceService(fakePrisma);
      const result = await service.submitSession('sess-1', governorAtBacentaA);
      expect(result.status).toBe('SUBMITTED');
      expect(fakePrisma.$queryRaw).toHaveBeenCalledTimes(1);
      expect(fakePrisma.$transaction).toHaveBeenCalledWith(expect.any(Function));
    });

    it('rejects submitting a session that is already SUBMITTED (core requirement: no double-submit)', async () => {
      const fakePrisma: any = makeFakePrisma();
      fakePrisma.attendanceSession.findUnique.mockResolvedValueOnce({ id: 'sess-1', bacentaId: 'bac-A', status: 'SUBMITTED', bacenta: { governorId: 'gov-A', governor: { areaId: 'area-1' } }, records: [] });
      const service = new AttendanceService(fakePrisma);
      await expect(service.submitSession('sess-1', governorAtBacentaA)).rejects.toThrow(ConflictException);
    });

    it('rejects submitting an already-REVIEWED session', async () => {
      const fakePrisma: any = makeFakePrisma();
      fakePrisma.attendanceSession.findUnique.mockResolvedValueOnce({ id: 'sess-1', bacentaId: 'bac-A', status: 'REVIEWED', bacenta: { governorId: 'gov-A', governor: { areaId: 'area-1' } }, records: [] });
      const service = new AttendanceService(fakePrisma);
      await expect(service.submitSession('sess-1', governorAtBacentaA)).rejects.toThrow(ConflictException);
    });
  });

  describe('reviewSession', () => {
    function submittedSessionFixture() {
      return { id: 'sess-1', bacentaId: 'bac-A', status: 'SUBMITTED', bacenta: { governorId: 'gov-A', governor: { areaId: 'area-1' } }, records: [] };
    }

    it('APPROVE transitions to REVIEWED', async () => {
      const fakePrisma: any = makeFakePrisma();
      fakePrisma.attendanceSession.findUnique.mockResolvedValueOnce(submittedSessionFixture());
      const service = new AttendanceService(fakePrisma);
      const result = await service.reviewSession('sess-1', { decision: 'APPROVE' }, overseerAtArea1);
      expect(result.status).toBe('REVIEWED');
      expect(fakePrisma.$queryRaw).toHaveBeenCalledTimes(1);
      expect(fakePrisma.$transaction).toHaveBeenCalledWith(expect.any(Function));
    });

    it('RETURN requires reviewNotes', async () => {
      const fakePrisma: any = makeFakePrisma();
      fakePrisma.attendanceSession.findUnique.mockResolvedValueOnce(submittedSessionFixture());
      const service = new AttendanceService(fakePrisma);
      await expect(service.reviewSession('sess-1', { decision: 'RETURN' }, overseerAtArea1)).rejects.toThrow(BadRequestException);
    });

    it('RETURN with notes transitions back to OPEN so it can be corrected and resubmitted', async () => {
      const fakePrisma: any = makeFakePrisma();
      fakePrisma.attendanceSession.findUnique.mockResolvedValueOnce(submittedSessionFixture());
      const service = new AttendanceService(fakePrisma);
      const result = await service.reviewSession('sess-1', { decision: 'RETURN', reviewNotes: 'Please recount row 4' }, overseerAtArea1);
      expect(result.status).toBe('OPEN');
    });

    it('rejects an Overseer from a different Area reviewing this session', async () => {
      const fakePrisma: any = makeFakePrisma();
      fakePrisma.attendanceSession.findUnique.mockResolvedValueOnce(submittedSessionFixture());
      const service = new AttendanceService(fakePrisma);
      const overseerAtArea2: any = { ...overseerAtArea1, scope: { type: 'AREA', areaId: 'area-2' } };
      await expect(service.reviewSession('sess-1', { decision: 'APPROVE' }, overseerAtArea2)).rejects.toThrow(ForbiddenException);
    });

    it('rejects reviewing a session that is still OPEN (not yet submitted)', async () => {
      const fakePrisma: any = makeFakePrisma();
      fakePrisma.attendanceSession.findUnique.mockResolvedValueOnce({ id: 'sess-1', bacentaId: 'bac-A', status: 'OPEN', bacenta: { governorId: 'gov-A', governor: { areaId: 'area-1' } }, records: [] });
      const service = new AttendanceService(fakePrisma);
      await expect(service.reviewSession('sess-1', { decision: 'APPROVE' }, overseerAtArea1)).rejects.toThrow(ConflictException);
    });
  });

  describe('listSessionsForUser — org-wide filters (Super Admin overview)', () => {
    it('AND-combines LEADER scope with an admin-style bacentaId filter, never letting the filter overwrite scope', async () => {
      const fakePrisma: any = makeFakePrisma();
      fakePrisma.attendanceSession.findMany = jest.fn().mockResolvedValue([]);
      const service = new AttendanceService(fakePrisma);
      const leaderAtBacentaA: any = { userId: 'leader-1', roleId: 'r-leader', roleName: 'LEADER', permissions: [], scope: { type: 'BACENTA', bacentaId: 'bac-A' } };
      await service.listSessionsForUser(leaderAtBacentaA, { bacentaId: 'bac-B' });
      const callArgs = fakePrisma.attendanceSession.findMany.mock.calls[0][0];
      expect(callArgs.where.AND).toContainEqual({ bacentaId: 'bac-A' });
      expect(callArgs.where.AND).toContainEqual({ bacentaId: 'bac-B' });
    });

    it('computes real presentCount/absentCount/totalMarked from actual records, per session', async () => {
      const fakePrisma: any = makeFakePrisma();
      fakePrisma.attendanceSession.findMany = jest.fn().mockResolvedValue([
        { id: 'sess-1', status: 'SUBMITTED', records: [{ present: true }, { present: true }, { present: false }] },
        { id: 'sess-2', status: 'OPEN', records: [] },
      ]);
      const service = new AttendanceService(fakePrisma);
      const result = await service.listSessionsForUser(overseerAtArea1, {});
      expect(result[0]).toMatchObject({ presentCount: 2, absentCount: 1, totalMarked: 3 });
      expect(result[1]).toMatchObject({ presentCount: 0, absentCount: 0, totalMarked: 0 });
      expect(result[0]).not.toHaveProperty('records');
    });

    it('SUPER_ADMIN with no filters sees org-wide sessions (empty AND beyond the ALL scope)', async () => {
      const fakePrisma: any = makeFakePrisma();
      fakePrisma.attendanceSession.findMany = jest.fn().mockResolvedValue([]);
      const service = new AttendanceService(fakePrisma);
      const superAdmin: any = { userId: 'admin-1', roleId: 'r-admin', roleName: 'SUPER_ADMIN', permissions: [], scope: { type: 'ALL' } };
      await service.listSessionsForUser(superAdmin, {});
      const callArgs = fakePrisma.attendanceSession.findMany.mock.calls[0][0];
      expect(callArgs.where).toEqual({ AND: [{}] });
    });
  });
});
