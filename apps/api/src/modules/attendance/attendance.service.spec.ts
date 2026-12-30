import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { AttendanceService } from './attendance.service';
import { AuthenticatedUser } from '../../common/types/authenticated-user.type';

function makeFakePrisma(overrides: any = {}) {
  const base: any = {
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
    attendanceSession: {
      findUnique: jest.fn(),
      findUniqueOrThrow: jest.fn(async ({ where }: any) => ({ id: where.id, status: 'CANCELLED' })),
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
      groupBy: jest.fn().mockResolvedValue([]),
      upsert: jest.fn(async ({ create }: any) => ({ id: 'sess-1', ...create })),
      create: jest.fn(async ({ data }: any) => ({ id: 'sess-1', ...data })),
      update: jest.fn(async ({ data }: any) => ({ id: 'sess-1', ...data })),
      updateMany: jest.fn(async () => ({ count: 1 })),
    },
    person: { findMany: jest.fn().mockResolvedValue([{ id: 'p1', bacentaId: 'bac-A' }]) },
    attendanceRecord: {
      findMany: jest.fn().mockResolvedValue([{ personId: 'p1' }]),
      upsert: jest.fn(async ({ create }: any) => ({ id: 'rec-1', ...create })),
      groupBy: jest.fn().mockResolvedValue([]),
    },
    auditLog: { create: jest.fn().mockResolvedValue({}) },
    user: { findMany: jest.fn().mockResolvedValue([]) },
    $queryRaw: jest.fn(async (strings: TemplateStringsArray) =>
      strings.join('').includes('SELECT "bacentaId"') ? [{ bacentaId: 'bac-A' }] : []),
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
      fakePrisma.attendanceSession.upsert.mockResolvedValueOnce({ id: 'existing-sess', bacentaId: 'bac-A', sundayDate: new Date('2026-08-16'), status: 'REVIEWED', reviewNotes: 'approved' });
      const service = new AttendanceService(fakePrisma);
      const result = await service.openSession({ bacentaId: 'bac-A', sundayDate: '2026-08-16' }, governorAtBacentaA);
      expect(result.id).toBe('existing-sess');
      expect(result.status).toBe('REVIEWED');
      expect(fakePrisma.attendanceSession.upsert).toHaveBeenCalledWith({
        where: { bacentaId_sundayDate: { bacentaId: 'bac-A', sundayDate: new Date('2026-08-16') } },
        create: { bacentaId: 'bac-A', sundayDate: new Date('2026-08-16'), status: 'OPEN' },
        update: {},
      });
      expect(fakePrisma.attendanceSession.create).not.toHaveBeenCalled();
    });
  });

  it('does not return a cancelled session as an active retry', async () => {
    const fakePrisma: any = makeFakePrisma();
    fakePrisma.attendanceSession.upsert.mockResolvedValueOnce({ id: 'cancelled-sess', status: 'CANCELLED' });
    const service = new AttendanceService(fakePrisma);
    await expect(service.openSession({ bacentaId: 'bac-A', sundayDate: '2026-08-16' }, governorAtBacentaA))
      .rejects.toThrow('cancelled and cannot be reopened');
  });

  it('rejects session opening for an inactive Bacenta while holding the Bacenta lock', async () => {
    const fakePrisma: any = makeFakePrisma();
    fakePrisma.bacenta.findUnique.mockResolvedValueOnce({
      id: 'bac-A', governorId: 'gov-A', isActive: false,
      governor: { areaId: 'area-1', isActive: true, area: { isActive: true }, service: { isActive: true } },
    });
    const service = new AttendanceService(fakePrisma);
    await expect(service.openSession({ bacentaId: 'bac-A', sundayDate: '2026-08-16' }, governorAtBacentaA))
      .rejects.toThrow('inactive organization');
    expect(fakePrisma.$queryRaw).toHaveBeenCalledTimes(1);
    expect(fakePrisma.attendanceSession.upsert).not.toHaveBeenCalled();
  });

  describe('cancelSession', () => {
    it('trims the reason, records actor and time, preserves marks, and audits cancellation', async () => {
      const fakePrisma: any = makeFakePrisma();
      const session = { id: 'sess-1', bacentaId: 'bac-A', sundayDate: new Date('2026-08-16'), status: 'OPEN', bacenta: { governorId: 'gov-A', governor: { areaId: 'area-1' } } };
      fakePrisma.attendanceSession.findUnique.mockResolvedValueOnce(session);
      const service = new AttendanceService(fakePrisma);

      await service.cancelSession('sess-1', { reason: '  Bacenta closed  ' }, governorAtBacentaA);

      expect(fakePrisma.attendanceSession.updateMany).toHaveBeenCalledWith(expect.objectContaining({
        where: { id: 'sess-1', status: 'OPEN' },
        data: expect.objectContaining({ status: 'CANCELLED', cancelledById: 'gov-1', cancellationReason: 'Bacenta closed', cancelledAt: expect.any(Date) }),
      }));
      expect(fakePrisma.attendanceRecord.upsert).not.toHaveBeenCalled();
      expect(fakePrisma.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ action: 'ATTENDANCE_CANCELLED', entityType: 'AttendanceSession', entityId: 'sess-1', metadata: expect.objectContaining({ reason: 'Bacenta closed' }) }),
      }));
      expect(fakePrisma.$transaction).toHaveBeenCalledWith(expect.any(Function));
    });

    it('rejects empty or whitespace-only reasons before starting a transaction', async () => {
      const fakePrisma: any = makeFakePrisma();
      const service = new AttendanceService(fakePrisma);
      await expect(service.cancelSession('sess-1', { reason: '   ' }, governorAtBacentaA)).rejects.toThrow(BadRequestException);
      expect(fakePrisma.$transaction).not.toHaveBeenCalled();
    });

    it('rejects a non-open session without writing cancellation data or audit', async () => {
      const fakePrisma: any = makeFakePrisma();
      fakePrisma.attendanceSession.findUnique.mockResolvedValueOnce({ id: 'sess-1', bacentaId: 'bac-A', sundayDate: new Date(), status: 'SUBMITTED', bacenta: { governorId: 'gov-A', governor: { areaId: 'area-1' } } });
      const service = new AttendanceService(fakePrisma);
      await expect(service.cancelSession('sess-1', { reason: 'Duplicate session' }, governorAtBacentaA)).rejects.toThrow(ConflictException);
      expect(fakePrisma.attendanceSession.updateMany).not.toHaveBeenCalled();
      expect(fakePrisma.auditLog.create).not.toHaveBeenCalled();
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
      expect(fakePrisma.$queryRaw).toHaveBeenCalledTimes(3);
      expect(fakePrisma.$transaction).toHaveBeenCalledWith(expect.any(Function));
    });

    it('rejects duplicate people in one request before any attendance record can be overwritten', async () => {
      const fakePrisma: any = makeFakePrisma();
      fakePrisma.attendanceSession.findUnique.mockResolvedValueOnce(sessionFixture('OPEN'));
      const service = new AttendanceService(fakePrisma);
      await expect(service.recordAttendance('sess-1', { marks: [
        { personId: 'p1', present: true },
        { personId: 'p1', present: false },
      ] }, governorAtBacentaA)).rejects.toThrow(BadRequestException);
      expect(fakePrisma.attendanceRecord.upsert).not.toHaveBeenCalled();
    });
  });

  describe('submitSession — double-submit prevention', () => {
    it('allows submitting an OPEN session', async () => {
      const fakePrisma: any = makeFakePrisma();
      fakePrisma.attendanceSession.findUnique.mockResolvedValueOnce({ id: 'sess-1', bacentaId: 'bac-A', status: 'OPEN', bacenta: { governorId: 'gov-A', governor: { areaId: 'area-1' } }, records: [] });
      const service = new AttendanceService(fakePrisma);
      const result = await service.submitSession('sess-1', governorAtBacentaA);
      expect(result.status).toBe('SUBMITTED');
      expect(fakePrisma.$queryRaw).toHaveBeenCalledTimes(3);
      expect(fakePrisma.$transaction).toHaveBeenCalledWith(expect.any(Function));
    });

    it('rejects submitting when eligible members remain unmarked', async () => {
      const fakePrisma: any = makeFakePrisma();
      fakePrisma.person.findMany.mockResolvedValueOnce([{ id: 'p1' }, { id: 'p2' }]);
      fakePrisma.attendanceRecord.findMany.mockResolvedValueOnce([{ personId: 'p1' }]);
      fakePrisma.attendanceSession.findUnique.mockResolvedValueOnce({
        id: 'sess-1',
        bacentaId: 'bac-A',
        status: 'OPEN',
        bacenta: { governorId: 'gov-A', governor: { areaId: 'area-1' } },
      });
      const service = new AttendanceService(fakePrisma);

      await expect(service.submitSession('sess-1', governorAtBacentaA))
        .rejects.toThrow('Attendance is incomplete: 1 of 2 eligible members are unmarked.');
      expect(fakePrisma.attendanceSession.update).not.toHaveBeenCalled();
      expect(fakePrisma.auditLog.create).not.toHaveBeenCalled();
    });

    it('rejects submitting when the Bacenta has no eligible members', async () => {
      const fakePrisma: any = makeFakePrisma();
      fakePrisma.person.findMany.mockResolvedValueOnce([]);
      fakePrisma.attendanceRecord.findMany.mockResolvedValueOnce([]);
      fakePrisma.attendanceSession.findUnique.mockResolvedValueOnce({
        id: 'sess-1',
        bacentaId: 'bac-A',
        status: 'OPEN',
        bacenta: { governorId: 'gov-A', governor: { areaId: 'area-1' } },
      });
      const service = new AttendanceService(fakePrisma);

      await expect(service.submitSession('sess-1', governorAtBacentaA))
        .rejects.toThrow('Attendance cannot be submitted because this Bacenta has no eligible members.');
      expect(fakePrisma.attendanceSession.update).not.toHaveBeenCalled();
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
      expect(fakePrisma.$queryRaw).toHaveBeenCalledTimes(3);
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

    describe('admin attendance directory', () => {
      it('returns summary counts from actual session and Boolean mark records', async () => {
        const fakePrisma: any = makeFakePrisma();
        fakePrisma.attendanceSession.groupBy.mockResolvedValue([
          { status: 'OPEN', _count: { _all: 2 } },
          { status: 'SUBMITTED', _count: { _all: 1 } },
          { status: 'REVIEWED', _count: { _all: 1 } },
          { status: 'LOCKED', _count: { _all: 1 } },
          { status: 'CANCELLED', _count: { _all: 1 } },
        ]);
        fakePrisma.attendanceRecord.groupBy.mockResolvedValue([
          { present: true, _count: { _all: 7 } },
          { present: false, _count: { _all: 3 } },
        ]);
        const service = new AttendanceService(fakePrisma);
        const superAdmin: any = { userId: 'admin-1', roleId: 'r-admin', roleName: 'SUPER_ADMIN', permissions: [], scope: { type: 'ALL' } };

        await expect(service.adminDirectorySummary(superAdmin, { page: 1, pageSize: 20 })).resolves.toEqual({
          totalSessions: 6,
          openSessions: 2,
          awaitingReview: 1,
          reviewedSessions: 1,
          cancelledSessions: 1,
          presentCount: 7,
          absentCount: 3,
          totalMarked: 10,
          attendanceRate: 70,
        });
      });

      it('rejects directory access for non-Super Admins before querying', async () => {
        const fakePrisma: any = makeFakePrisma();
        const service = new AttendanceService(fakePrisma);

        await expect(service.findAdminDirectory(governorAtBacentaA, {} as any)).rejects.toThrow(ForbiddenException);
        expect(fakePrisma.attendanceSession.count).not.toHaveBeenCalled();
        expect(fakePrisma.attendanceSession.findMany).not.toHaveBeenCalled();
      });
    });

    describe('findSessionForUser lifecycle actors', () => {
      it('returns only public actor identity fields for submission and review history', async () => {
        const fakePrisma: any = makeFakePrisma();
        fakePrisma.attendanceSession.findUnique.mockResolvedValue({
          id: 'sess-1',
          bacentaId: 'bac-A',
          submittedById: 'user-submit',
          reviewedById: 'user-review',
          bacenta: { governorId: 'gov-A', governor: { areaId: 'area-1' } },
          records: [],
        });
        fakePrisma.user.findMany.mockResolvedValue([
          { id: 'user-submit', email: 'governor@example.local', phone: null },
          { id: 'user-review', email: null, phone: '+123456789' },
        ]);
        const service = new AttendanceService(fakePrisma);
        const superAdmin: AuthenticatedUser = {
          userId: 'admin-1',
          roleId: 'r-admin',
          roleName: 'SUPER_ADMIN',
          permissions: [],
          scope: { type: 'ALL' },
        };

        const session = await service.findSessionForUser('sess-1', superAdmin);

        expect(session.submittedBy).toEqual({ id: 'user-submit', email: 'governor@example.local', phone: null });
        expect(session.reviewedBy).toEqual({ id: 'user-review', email: null, phone: '+123456789' });
        expect(fakePrisma.user.findMany).toHaveBeenCalledWith({
          where: { id: { in: ['user-submit', 'user-review'] } },
          select: { id: true, email: true, phone: true },
        });
      });

      it('does not expose actor email or phone to scoped attendance users', async () => {
        const fakePrisma: any = makeFakePrisma();
        fakePrisma.attendanceSession.findUnique.mockResolvedValue({
          id: 'sess-1',
          bacentaId: 'bac-A',
          submittedById: 'user-submit',
          bacenta: { governorId: 'gov-A', governor: { areaId: 'area-1' } },
          records: [],
        });
        const service = new AttendanceService(fakePrisma);

        const session = await service.findSessionForUser('sess-1', governorAtBacentaA);

        expect(session.submittedBy).toBeNull();
        expect(fakePrisma.user.findMany).not.toHaveBeenCalled();
      });
    });
  });
});
