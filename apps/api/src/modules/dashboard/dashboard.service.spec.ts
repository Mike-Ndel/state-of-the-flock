import { DashboardService } from './dashboard.service';
import { AuthenticatedUser } from '../../common/types/authenticated-user.type';

function makeFakePrisma(overrides: any = {}) {
  return {
    person: { count: jest.fn().mockResolvedValue(0) },
    attendanceSession: { findMany: jest.fn().mockResolvedValue([]), count: jest.fn().mockResolvedValue(0) },
    followUp: { count: jest.fn().mockResolvedValue(0) },
    bacenta: { count: jest.fn().mockResolvedValue(0) },
    $queryRaw: jest.fn().mockResolvedValue([]),
    ...overrides,
  };
}

function makeFakeAuditService() {
  return { listRecentDashboardActivity: jest.fn().mockResolvedValue([]) };
}

const governor: AuthenticatedUser = { userId: 'gov-1', roleId: 'r-governor', roleName: 'GOVERNOR', permissions: [], scope: { type: 'GOVERNOR', governorId: 'gov-A' } };
const superAdmin: AuthenticatedUser = { userId: 'admin-1', roleId: 'r-admin', roleName: 'SUPER_ADMIN', permissions: [], scope: { type: 'ALL' } };

describe('DashboardService', () => {
  it('reports NOT_OPENED and null attendancePercent when no session exists for this Sunday — never fabricates 0%', async () => {
    const fakePrisma: any = makeFakePrisma();
    const service = new DashboardService(fakePrisma, makeFakeAuditService() as any);
    const result = await service.getSummaryForUser(governor);
    expect(result.submissionStatus).toBe('NOT_OPENED');
    expect(result.attendancePercent).toBeNull();
    expect(result.presentCount).toBe(0);
    expect(result.absentCount).toBe(0);
  });

  it('computes real present/absent counts and percentage from actual records', async () => {
    const fakePrisma: any = makeFakePrisma({
      person: { count: jest.fn().mockResolvedValue(142) },
      attendanceSession: {
        findMany: jest.fn().mockResolvedValue([{ id: 'sess-1', status: 'SUBMITTED', records: [{ present: true }, { present: true }, { present: false }] }]),
        count: jest.fn().mockResolvedValue(0),
      },
    });
    const service = new DashboardService(fakePrisma, makeFakeAuditService() as any);
    const result = await service.getSummaryForUser(governor);
    expect(result.totalMembers).toBe(142);
    expect(result.presentCount).toBe(2);
    expect(result.absentCount).toBe(1);
    expect(result.attendancePercent).toBe(67);
    expect(result.submissionStatus).toBe('SUBMITTED');
  });

  it("scopes the person count query to the acting user scope (never counts another Governor's people)", async () => {
    const fakePrisma: any = makeFakePrisma();
    const service = new DashboardService(fakePrisma, makeFakeAuditService() as any);
    await service.getSummaryForUser(governor);
    expect(fakePrisma.person.count).toHaveBeenCalledWith(expect.objectContaining({ where: { bacenta: { governorId: 'gov-A' } } }));
  });

  describe('bacentaSubmissionSummary — Overseer-only real data, never fabricated', () => {
    const overseer: AuthenticatedUser = { userId: 'overseer-1', roleId: 'r-overseer', roleName: 'OVERSEER', permissions: [], scope: { type: 'AREA', areaId: 'area-1' } };

    it('is undefined for a GOVERNOR — not meaningful outside Area scope', async () => {
      const fakePrisma: any = makeFakePrisma();
      const service = new DashboardService(fakePrisma, makeFakeAuditService() as any);
      const result = await service.getSummaryForUser(governor);
      expect(result.bacentaSubmissionSummary).toBeUndefined();
    });

    it('computes real totals for an OVERSEER from actual Bacenta and AttendanceSession counts', async () => {
      const fakePrisma: any = makeFakePrisma({
        bacenta: { count: jest.fn().mockResolvedValue(10) },
        attendanceSession: {
          findMany: jest.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([{ bacentaId: 'b1' }, { bacentaId: 'b2' }]),
          count: jest.fn().mockResolvedValue(3),
        },
      });
      const service = new DashboardService(fakePrisma, makeFakeAuditService() as any);
      const result = await service.getSummaryForUser(overseer);
      expect(result.bacentaSubmissionSummary).toEqual({ totalBacentas: 10, submittedOrReviewedBacentas: 2, pendingSubmissionsCount: 3 });
    });

    it("AND-combines the Overseer's Area scope into the Bacenta count query rather than querying all Bacentas org-wide", async () => {
      const fakePrisma: any = makeFakePrisma({ bacenta: { count: jest.fn().mockResolvedValue(0) } });
      const service = new DashboardService(fakePrisma, makeFakeAuditService() as any);
      await service.getSummaryForUser(overseer);
      expect(fakePrisma.bacenta.count).toHaveBeenCalledWith({ where: { governor: { areaId: 'area-1' } } });
    });
  });

  describe('getAdminSummary', () => {
    it('rejects users without both the Super Admin role and global scope before querying data', async () => {
      const fakePrisma: any = makeFakePrisma();
      const service = new DashboardService(fakePrisma, makeFakeAuditService() as any);

      await expect(service.getAdminSummary(governor, { weekStart: '2026-07-20' })).rejects.toThrow('restricted to Super Admin');
      expect(fakePrisma.person.count).not.toHaveBeenCalled();
    });

    it('rejects a Super Admin token with a non-global organizational scope before querying data', async () => {
      const fakePrisma: any = makeFakePrisma();
      const service = new DashboardService(fakePrisma, makeFakeAuditService() as any);
      const scopedAdmin: AuthenticatedUser = { ...superAdmin, scope: { type: 'AREA', areaId: 'area-1' } };

      await expect(service.getAdminSummary(scopedAdmin, { weekStart: '2026-07-20' })).rejects.toThrow('restricted to Super Admin');
      expect(fakePrisma.person.count).not.toHaveBeenCalled();
      expect(fakePrisma.$queryRaw).not.toHaveBeenCalled();
    });

    it('uses the selected Monday and derives the current week from one attendance aggregate', async () => {
      const fakePrisma: any = makeFakePrisma({
        person: { count: jest.fn().mockResolvedValueOnce(125).mockResolvedValueOnce(4) },
        $queryRaw: jest.fn().mockResolvedValue([
          { bucket: '2026-07-20', areaName: 'Central', serviceName: 'First', presentCount: 9, absentCount: 3 },
        ]),
      });
      const fakeAudit = makeFakeAuditService();
      const service = new DashboardService(fakePrisma, fakeAudit as any);

      const result = await service.getAdminSummary(superAdmin, { weekStart: '2026-07-20', trend: 'weekly' });

      expect(result.period).toEqual({ weekStart: '2026-07-20', weekEnd: '2026-07-26' });
      expect(result.kpis).toMatchObject({
        totalMembers: 125,
        attendancePresentRecords: 9,
        attendanceMarkedRecords: 12,
        firstTimersRegistered: 4,
      });
      expect(result.attendanceTrend.points).toHaveLength(8);
      expect(result.areaDistribution).toEqual([{ name: 'Central', presentCount: 9, sharePercent: 100 }]);
      expect(fakePrisma.$queryRaw).toHaveBeenCalledTimes(2);
      expect(fakePrisma.followUp.count).toHaveBeenCalledWith({
        where: expect.objectContaining({ type: 'COUNSELING', status: 'OPEN' }),
      });
      expect(fakeAudit.listRecentDashboardActivity).toHaveBeenCalledWith(superAdmin, 8);
    });

    it('rejects non-Monday week starts', async () => {
      const fakePrisma: any = makeFakePrisma();
      const service = new DashboardService(fakePrisma, makeFakeAuditService() as any);

      await expect(service.getAdminSummary(superAdmin, { weekStart: '2026-07-21' })).rejects.toThrow('must be a Monday');
      expect(fakePrisma.person.count).not.toHaveBeenCalled();
    });
  });
});
