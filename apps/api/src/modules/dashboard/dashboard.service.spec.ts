import { DashboardService } from './dashboard.service';
import { AuthenticatedUser } from '../../common/types/authenticated-user.type';

function makeFakePrisma(overrides: any = {}) {
  return {
    person: { count: jest.fn().mockResolvedValue(0) },
    attendanceSession: { findMany: jest.fn().mockResolvedValue([]), count: jest.fn().mockResolvedValue(0) },
    followUp: { count: jest.fn().mockResolvedValue(0) },
    bacenta: { count: jest.fn().mockResolvedValue(0) },
    ...overrides,
  };
}

const governor: AuthenticatedUser = { userId: 'gov-1', roleId: 'r-governor', roleName: 'GOVERNOR', permissions: [], scope: { type: 'GOVERNOR', governorId: 'gov-A' } };

describe('DashboardService', () => {
  it('reports NOT_OPENED and null attendancePercent when no session exists for this Sunday — never fabricates 0%', async () => {
    const fakePrisma: any = makeFakePrisma();
    const service = new DashboardService(fakePrisma);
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
    const service = new DashboardService(fakePrisma);
    const result = await service.getSummaryForUser(governor);
    expect(result.totalMembers).toBe(142);
    expect(result.presentCount).toBe(2);
    expect(result.absentCount).toBe(1);
    expect(result.attendancePercent).toBe(67);
    expect(result.submissionStatus).toBe('SUBMITTED');
  });

  it("scopes the person count query to the acting user scope (never counts another Governor's people)", async () => {
    const fakePrisma: any = makeFakePrisma();
    const service = new DashboardService(fakePrisma);
    await service.getSummaryForUser(governor);
    expect(fakePrisma.person.count).toHaveBeenCalledWith(expect.objectContaining({ where: { bacenta: { governorId: 'gov-A' } } }));
  });

  describe('bacentaSubmissionSummary — Overseer-only real data, never fabricated', () => {
    const overseer: AuthenticatedUser = { userId: 'overseer-1', roleId: 'r-overseer', roleName: 'OVERSEER', permissions: [], scope: { type: 'AREA', areaId: 'area-1' } };

    it('is undefined for a GOVERNOR — not meaningful outside Area scope', async () => {
      const fakePrisma: any = makeFakePrisma();
      const service = new DashboardService(fakePrisma);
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
      const service = new DashboardService(fakePrisma);
      const result = await service.getSummaryForUser(overseer);
      expect(result.bacentaSubmissionSummary).toEqual({ totalBacentas: 10, submittedOrReviewedBacentas: 2, pendingSubmissionsCount: 3 });
    });

    it("AND-combines the Overseer's Area scope into the Bacenta count query rather than querying all Bacentas org-wide", async () => {
      const fakePrisma: any = makeFakePrisma({ bacenta: { count: jest.fn().mockResolvedValue(0) } });
      const service = new DashboardService(fakePrisma);
      await service.getSummaryForUser(overseer);
      expect(fakePrisma.bacenta.count).toHaveBeenCalledWith({ where: { governor: { areaId: 'area-1' } } });
    });
  });
});
