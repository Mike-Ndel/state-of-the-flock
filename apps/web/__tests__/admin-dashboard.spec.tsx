import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const mockGetAdminSummary = jest.fn();

jest.mock('@/lib/auth-context', () => ({
  useAuth: () => ({
    accessToken: 'test-token',
    profile: {
      userId: 'admin-1',
      email: 'admin@flc.org',
      phone: null,
      roleName: 'SUPER_ADMIN',
      mustChangePassword: false,
      governor: null,
      area: null,
      bacenta: null,
    },
  }),
}));

jest.mock('@/lib/api-client', () => ({
  ...jest.requireActual('@/lib/api-client'),
  dashboardApi: {
    ...jest.requireActual('@/lib/api-client').dashboardApi,
    getAdminSummary: (...args: unknown[]) => mockGetAdminSummary(...args),
  },
}));

import AdminDashboardPage from '../app/(admin)/admin/page';
import { AdminDashboardSummary } from '../lib/api-client';

function makeSummary(): AdminDashboardSummary {
  return {
    reportingTimeZone: 'Africa/Douala',
    period: { weekStart: '2026-07-20', weekEnd: '2026-07-26' },
    kpis: {
      totalMembers: 1240,
      totalMembersNote: 'All stored Person records.',
      attendancePresentRecords: 92,
      attendanceMarkedRecords: 113,
      firstTimersRegistered: 7,
      firstTimersNote: 'First-time records created during this week.',
      explicitlyAbsentRecords: 21,
      growthPercentage: null,
      growthUnavailableReason: 'Historical membership snapshots are unavailable.',
      pendingReports: 1,
      sessionCounts: { OPEN: 1, SUBMITTED: 0, REVIEWED: 2, LOCKED: 0, CANCELLED: 0 },
      pendingReportsNote: 'Recorded OPEN and SUBMITTED sessions.',
    },
    attendanceTrend: {
      granularity: 'weekly',
      points: Array.from({ length: 8 }, (_, index) => ({
        periodStart: new Date(Date.UTC(2026, 5, 1 + index * 7)).toISOString().slice(0, 10),
        presentCount: index * 10,
        absentCount: index,
      })),
      expectedSeriesAvailable: false,
      expectedSeriesUnavailableReason: 'Historical roster snapshots are unavailable.',
    },
    areaDistribution: [{ name: 'North Area', presentCount: 92, sharePercent: 100 }],
    serviceDistribution: [{ name: 'First Service', presentCount: 92 }],
    monthlyRegistrations: Array.from({ length: 6 }, (_, index) => ({
      month: `2026-${String(index + 1).padStart(2, '0')}-01`,
      count: index * 2,
    })),
    memberClassification: { available: false, reason: 'Classification rules are not implemented.' },
    bacentaSubmissions: [{
      id: 'session-1',
      sundayDate: '2026-07-26',
      status: 'OPEN',
      markedCount: 113,
      bacentaName: 'Bacenta 4',
      governorName: 'Grace N.',
      areaName: 'North Area',
      serviceName: 'First Service',
    }],
    submissionNote: 'Missing Bacentas are not inferred as pending.',
    recentActivity: [{
      action: 'PERSON_CREATED',
      description: 'Member registered',
      entityId: 'person-1',
      createdAt: '2026-07-26T10:00:00.000Z',
      actor: 'admin@flc.org',
    }],
    followUps: { needFollowUp: 9, overdueVisits: 2, upcomingCounselling: 3, callRemindersToday: 4 },
  };
}

describe('Super Admin dashboard', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetAdminSummary.mockResolvedValue(makeSummary());
  });

  it('renders live metrics and explains metrics the backend cannot calculate', async () => {
    render(<AdminDashboardPage />);

    expect(await screen.findByText('1,240')).toBeInTheDocument();
    expect(screen.getByText('Attendance This Week')).toBeInTheDocument();
    expect(screen.getAllByText('92').length).toBeGreaterThan(0);
    expect(screen.getByText('Historical membership snapshots are unavailable.')).toBeInTheDocument();
    expect(screen.getByText('Classification data unavailable')).toBeInTheDocument();
    expect(screen.getByText('Bacenta 4')).toBeInTheDocument();
    expect(screen.getByText('Member registered')).toBeInTheDocument();
    expect(screen.getByText('Upcoming counselling')).toBeInTheDocument();
  });

  it('requests the selected Monday and switches attendance trend granularity', async () => {
    render(<AdminDashboardPage />);
    await screen.findByText('1,240');

    fireEvent.change(screen.getByLabelText('Select week'), { target: { value: '2026-07-22' } });
    await waitFor(() => {
      expect(mockGetAdminSummary).toHaveBeenLastCalledWith('test-token', { weekStart: '2026-07-20', trend: 'weekly' });
    });

    fireEvent.click(screen.getByRole('tab', { name: 'monthly' }));
    await waitFor(() => {
      expect(mockGetAdminSummary).toHaveBeenLastCalledWith('test-token', { weekStart: '2026-07-20', trend: 'monthly' });
    });
  });

  it('shows API errors instead of a success-shaped empty dashboard', async () => {
    mockGetAdminSummary.mockRejectedValueOnce(new Error('request failed'));
    render(<AdminDashboardPage />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the administration dashboard.');
    expect(screen.queryByText('No dashboard data is available for this period.')).not.toBeInTheDocument();
  });

  it('retries a failed summary request', async () => {
    mockGetAdminSummary.mockRejectedValueOnce(new Error('request failed'));
    render(<AdminDashboardPage />);
    await screen.findByRole('alert');

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('1,240')).toBeInTheDocument();
    expect(mockGetAdminSummary).toHaveBeenCalledTimes(2);
  });

  it('shows accessible loading and real empty-data states', async () => {
    mockGetAdminSummary.mockImplementationOnce(() => new Promise(() => {}));
    const { unmount } = render(<AdminDashboardPage />);
    expect(screen.getByText('Loading administration dashboard…')).toBeInTheDocument();
    unmount();

    const empty = makeSummary();
    empty.areaDistribution = [];
    empty.serviceDistribution = [];
    empty.bacentaSubmissions = [];
    empty.recentActivity = [];
    mockGetAdminSummary.mockResolvedValueOnce(empty);
    render(<AdminDashboardPage />);
    expect(await screen.findByText('No attendance sessions were opened for this week.')).toBeInTheDocument();
    expect(screen.getByText('No recent activity is available.')).toBeInTheDocument();
    expect(screen.getAllByText('No attendance records for this week.').length).toBeGreaterThanOrEqual(1);
  });
});
