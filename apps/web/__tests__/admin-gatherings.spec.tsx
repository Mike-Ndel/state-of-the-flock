import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AttendanceSession, Bacenta, Person } from '@/lib/api-client';

const mockAttendanceList = jest.fn();
const mockAttendanceDirectory = jest.fn();
const mockAttendanceSummary = jest.fn();
const mockAttendanceOpenSession = jest.fn();
const mockAttendanceGet = jest.fn();
const mockAttendanceRecordMarks = jest.fn();
const mockAttendanceSubmit = jest.fn();
const mockAttendanceCancel = jest.fn();
const mockPeopleList = jest.fn();
const mockAreasDirectory = jest.fn();
const mockAreaUpdate = jest.fn();
const mockAreaDelete = jest.fn();
const mockServicesDirectory = jest.fn();
const mockServiceCreate = jest.fn();
const mockServiceUpdate = jest.fn();
const mockServiceDeactivate = jest.fn();
const mockGovernorsList = jest.fn();
const mockBacentasDirectory = jest.fn();
const mockBacentaUpdate = jest.fn();
const mockBacentaDeactivate = jest.fn();
const mockBacentaClosurePreview = jest.fn();

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
  usePathname: () => '/admin/attendance',
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({ id: 'session-1' }),
}));

jest.mock('@/lib/auth-context', () => ({
  useAuth: () => ({ accessToken: 'test-token', profile: { roleName: 'SUPER_ADMIN', permissions: ['attendance:cancel'] }, loading: false, logout: jest.fn() }),
}));

jest.mock('@/lib/api-client', () => ({
  ApiError: class ApiError extends Error {
    status: number;
    constructor(status: number, message: string) {
      super(message);
      this.status = status;
    }
  },
  attendanceApi: {
    list: (...args: unknown[]) => mockAttendanceList(...args),
    adminDirectory: (...args: unknown[]) => mockAttendanceDirectory(...args),
    adminSummary: (...args: unknown[]) => mockAttendanceSummary(...args),
    openSession: (...args: unknown[]) => mockAttendanceOpenSession(...args),
    get: (...args: unknown[]) => mockAttendanceGet(...args),
    recordMarks: (...args: unknown[]) => mockAttendanceRecordMarks(...args),
    submit: (...args: unknown[]) => mockAttendanceSubmit(...args),
    cancel: (...args: unknown[]) => mockAttendanceCancel(...args),
  },
  peopleApi: { list: (...args: unknown[]) => mockPeopleList(...args) },
  areasApi: {
    adminDirectory: (...args: unknown[]) => mockAreasDirectory(...args),
    update: (...args: unknown[]) => mockAreaUpdate(...args),
    delete: (...args: unknown[]) => mockAreaDelete(...args),
  },
  servicesApi: {
    adminDirectory: (...args: unknown[]) => mockServicesDirectory(...args),
    create: (...args: unknown[]) => mockServiceCreate(...args),
    update: (...args: unknown[]) => mockServiceUpdate(...args),
    deactivate: (...args: unknown[]) => mockServiceDeactivate(...args),
  },
  governorsApi: { list: (...args: unknown[]) => mockGovernorsList(...args) },
  bacentasApi: {
    adminDirectory: (...args: unknown[]) => mockBacentasDirectory(...args),
    closurePreview: (...args: unknown[]) => mockBacentaClosurePreview(...args),
    update: (...args: unknown[]) => mockBacentaUpdate(...args),
    deactivate: (...args: unknown[]) => mockBacentaDeactivate(...args),
  },
}));

import AdminAttendancePage from '@/components/admin/AdminAttendancePage';
import AdminAttendanceSessionsPage from '@/components/admin/AdminAttendanceSessionsPage';
import AdminAttendanceSessionDetailsPage from '@/components/admin/AdminAttendanceSessionDetailsPage';
import MinistriesPage from '@/app/(admin)/admin/ministries/page';
import AdminBacentasDirectory from '@/components/admin/AdminBacentasDirectory';
import { AdminOrgUnitsDirectory } from '@/components/admin/AdminOrgUnitsDirectory';

const bacenta: Bacenta = {
  id: 'b1',
  name: 'North Bacenta',
  governorId: 'g1',
  isActive: true,
  governor: {
    id: 'g1',
    displayName: 'Governor One',
    isActive: true,
    area: { id: 'a1', name: 'North Area', isActive: true },
    service: { id: 's1', name: 'Sunday Service', isActive: true },
  },
};

const roster: Person[] = [
  { id: 'p1', stfCode: 'STF-00001', fullName: 'Alice Mbah', phone: null, isFirstTimer: false, bacentaId: 'b1' },
  { id: 'p2', stfCode: 'STF-00002', fullName: 'Bob Ndi', phone: null, isFirstTimer: true, bacentaId: 'b1' },
];

const openSession: AttendanceSession = {
  id: 'session-1',
  bacentaId: 'b1',
  sundayDate: '2026-07-12T00:00:00.000Z',
  status: 'OPEN',
  submittedAt: null,
  reviewedAt: null,
  reviewNotes: null,
  bacenta: {
    id: 'b1',
    name: 'North Bacenta',
    governor: {
      id: 'g1',
      displayName: 'Governor One',
      areaId: 'a1',
      area: { id: 'a1', name: 'North Area' },
      service: { id: 's1', name: 'Sunday Service' },
    },
  },
  records: [{ id: 'r1', personId: 'p1', present: true, person: roster[0] }],
};

beforeEach(() => {
  jest.clearAllMocks();
  mockAttendanceList.mockResolvedValue([]);
  mockAttendanceDirectory.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 10, totalPages: 0 });
  mockAttendanceSummary.mockResolvedValue({
    totalSessions: 0,
    openSessions: 0,
    awaitingReview: 0,
    reviewedSessions: 0,
    cancelledSessions: 0,
    presentCount: 0,
    absentCount: 0,
    totalMarked: 0,
    attendanceRate: 0,
  });
  mockAttendanceOpenSession.mockResolvedValue(openSession);
  mockAttendanceGet.mockResolvedValue(openSession);
  mockAttendanceRecordMarks.mockResolvedValue([]);
  mockAttendanceSubmit.mockResolvedValue({ ...openSession, status: 'SUBMITTED' });
  mockPeopleList.mockResolvedValue(roster);
  mockAreasDirectory.mockResolvedValue([]);
  mockAreaUpdate.mockResolvedValue({});
  mockAreaDelete.mockResolvedValue({});
  mockServicesDirectory.mockResolvedValue([]);
  mockServiceCreate.mockResolvedValue({});
  mockServiceUpdate.mockResolvedValue({});
  mockServiceDeactivate.mockResolvedValue({});
  mockGovernorsList.mockResolvedValue([]);
  mockBacentasDirectory.mockResolvedValue([bacenta]);
  mockBacentaUpdate.mockResolvedValue({});
  mockBacentaDeactivate.mockResolvedValue({});
  mockBacentaClosurePreview.mockResolvedValue({ id: 'b1', name: 'North Bacenta', isActive: true, attendanceSessions: [] });
  mockAttendanceCancel.mockResolvedValue({});
});

describe('Gatherings administration', () => {
  it('loads session history with the selected date, scope and status filters', async () => {
    const user = userEvent.setup();
    mockAreasDirectory.mockResolvedValue([{ id: 'area-1', name: 'North Area', isActive: true, governors: [], users: [] }]);
    render(<AdminAttendanceSessionsPage />);

    await waitFor(() => expect(mockAttendanceDirectory).toHaveBeenCalled());
    await user.selectOptions(screen.getByLabelText('Session status filter'), 'REVIEWED');
    await user.selectOptions(screen.getByLabelText('Session Area filter'), 'area-1');
    fireEvent.change(screen.getByLabelText('Sessions from date'), { target: { value: '2026-07-01' } });
    fireEvent.change(screen.getByLabelText('Sessions to date'), { target: { value: '2026-07-31' } });

    await waitFor(() => expect(mockAttendanceDirectory).toHaveBeenLastCalledWith('test-token', expect.objectContaining({
      status: 'REVIEWED',
      areaId: 'area-1',
      dateFrom: '2026-07-01',
      dateTo: '2026-07-31',
    })));
    await user.selectOptions(screen.getByLabelText('Session status filter'), 'CANCELLED');
    await waitFor(() => expect(mockAttendanceDirectory).toHaveBeenLastCalledWith('test-token', expect.objectContaining({ status: 'CANCELLED' })));
    expect(await screen.findByText('No attendance sessions found')).toBeInTheDocument();
  });

  it('keeps searched attendance marks, enforces complete marks, and saves before submission', async () => {
    const user = userEvent.setup();
    render(<AdminAttendancePage />);

    await waitFor(() => expect(screen.getByLabelText('Attendance entry Bacenta')).toHaveValue('b1'));
    fireEvent.change(screen.getByLabelText('Attendance entry date'), { target: { value: '2026-07-12' } });
    await user.click(screen.getByRole('button', { name: 'Load roster' }));

    expect(await screen.findByText('Alice Mbah')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'North Bacenta' })).toBeInTheDocument();
    expect(screen.getByText(/Governor One · Sunday Service/)).toBeInTheDocument();
    expect(screen.getByText('Sunday, 12 Jul 2026')).toBeInTheDocument();
    expect(screen.getByText('First Timer')).toBeInTheDocument();
    expect(mockAttendanceOpenSession).toHaveBeenCalledWith('test-token', 'b1', '2026-07-12');

    const submit = screen.getByRole('button', { name: /Submit Attendance/ });
    expect(submit).toBeDisabled();
    expect(screen.getByText('/ 2 marked')).toBeInTheDocument();
    expect(screen.getByText('50%')).toBeInTheDocument();

    const search = screen.getByLabelText('Search members');
    await user.type(search, 'Bob');
    const present = screen.getByRole('button', { name: 'Mark Bob Ndi present' });
    const absent = screen.getByRole('button', { name: 'Mark Bob Ndi absent' });
    await user.click(present);
    expect(present).toHaveAttribute('aria-pressed', 'true');
    expect(absent).toHaveAttribute('aria-pressed', 'false');
    await user.click(absent);
    expect(present).toHaveAttribute('aria-pressed', 'false');
    expect(absent).toHaveAttribute('aria-pressed', 'true');

    await user.clear(search);
    expect(screen.getByRole('button', { name: 'Mark Alice Mbah present' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('100%')).toBeInTheDocument();
    await user.type(search, 'Bob');
    expect(screen.getByRole('button', { name: 'Mark Bob Ndi absent' })).toHaveAttribute('aria-pressed', 'true');
    expect(submit).toBeEnabled();

    await user.click(submit);
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Attendance submitted successfully for review.'));
    expect(mockAttendanceRecordMarks).toHaveBeenCalledWith('test-token', 'session-1', expect.arrayContaining([
      { personId: 'p1', present: true },
      { personId: 'p2', present: false },
    ]));
    expect(mockAttendanceRecordMarks.mock.invocationCallOrder[0]).toBeLessThan(mockAttendanceSubmit.mock.invocationCallOrder[0]);
    expect(mockAttendanceSubmit).toHaveBeenCalledWith('test-token', 'session-1');
  });

  it('shows Ministries as unavailable without offering unsupported actions', () => {
    render(<MinistriesPage />);

    expect(screen.getByRole('heading', { name: 'Ministries' })).toBeInTheDocument();
    expect(screen.getByText('Ministry management is unavailable')).toBeInTheDocument();
    expect(screen.getByText(/no Ministry API/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /create|edit|delete/i })).not.toBeInTheDocument();
  });

  it('renames an Area through the admin API and refreshes the directory', async () => {
    const user = userEvent.setup();
    mockAreasDirectory.mockResolvedValue([{ id: 'a1', name: 'North Area', isActive: true, governors: [], users: [] }]);
    render(<AdminOrgUnitsDirectory kind="areas" />);

    await screen.findByRole('heading', { name: 'North Area' });
    await user.click(screen.getByRole('button', { name: 'Rename' }));
    const nameInput = screen.getByLabelText('Rename Area');
    await user.clear(nameInput);
    await user.type(nameInput, 'North District');
    await user.click(screen.getByRole('button', { name: 'Save name' }));

    await waitFor(() => {
      expect(mockAreaUpdate).toHaveBeenCalledWith('test-token', 'a1', { name: 'North District' });
      expect(screen.getByRole('status')).toHaveTextContent('Area renamed.');
    });
    expect(mockAreasDirectory).toHaveBeenCalledTimes(2);
  });

  it('deletes an unlinked Area only after explicit confirmation', async () => {
    const user = userEvent.setup();
    mockAreasDirectory.mockResolvedValue([{ id: 'a1', name: 'North Area', isActive: true, governors: [], users: [], _count: { governors: 0, users: 0 } }]);
    render(<AdminOrgUnitsDirectory kind="areas" />);

    await user.click(await screen.findByRole('button', { name: 'Delete Area' }));
    expect(screen.getByText(/This is permanent/)).toBeInTheDocument();
    expect(mockAreaDelete).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Confirm delete' }));

    await waitFor(() => {
      expect(mockAreaDelete).toHaveBeenCalledWith('test-token', 'a1');
      expect(screen.getByRole('status')).toHaveTextContent('Area deleted. Audit history remains available.');
    });
  });

  it('explains and disables Area deletion when historical dependencies remain', async () => {
    mockAreasDirectory.mockResolvedValue([{ id: 'a1', name: 'North Area', isActive: false, governors: [], users: [], _count: { governors: 2, users: 1 } }]);
    render(<AdminOrgUnitsDirectory kind="areas" />);

    expect(await screen.findByText('North Area')).toBeInTheDocument();
    expect(screen.getAllByText('Inactive').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole('button', { name: 'Delete Area' })).toBeDisabled();
    expect(screen.getByLabelText('Area deletion restriction for North Area')).toHaveTextContent(/2 linked Governors and 1 scoped account/);
    expect(mockAreaDelete).not.toHaveBeenCalled();
  });

  it('creates and renames Services through the admin directory API', async () => {
    const user = userEvent.setup();
    mockServicesDirectory.mockResolvedValue([{ id: 's1', name: 'Sunday Service', isActive: true, governors: [] }]);
    render(<AdminOrgUnitsDirectory kind="services" />);

    const nameInput = await screen.findByLabelText('Service name');
    await user.type(nameInput, 'Evening Service');
    await user.click(screen.getByRole('button', { name: 'Add Service' }));
    await waitFor(() => expect(mockServiceCreate).toHaveBeenCalledWith('test-token', { name: 'Evening Service' }));

    await user.click(screen.getByRole('button', { name: 'Rename' }));
    const renameInput = screen.getByLabelText('Rename Service');
    await user.clear(renameInput);
    await user.type(renameInput, 'Saturday Service');
    await user.click(screen.getByRole('button', { name: 'Save name' }));
    await waitFor(() => expect(mockServiceUpdate).toHaveBeenCalledWith('test-token', 's1', { name: 'Saturday Service' }));
  });

  it('confirms Service deactivation and preserves the inactive status in the directory', async () => {
    const user = userEvent.setup();
    mockServicesDirectory
      .mockResolvedValueOnce([{ id: 's1', name: 'Sunday Service', isActive: true, governors: [] }])
      .mockResolvedValueOnce([{ id: 's1', name: 'Sunday Service', isActive: false, governors: [] }]);
    render(<AdminOrgUnitsDirectory kind="services" />);

    await user.click(await screen.findByRole('button', { name: 'Deactivate' }));
    expect(screen.getByText(/Existing records remain available/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Confirm deactivate' }));
    await waitFor(() => {
      expect(mockServiceDeactivate).toHaveBeenCalledWith('test-token', 's1');
      expect(screen.getAllByText('Inactive').length).toBeGreaterThanOrEqual(1);
    });
  });

  it('explains that active Governors block Service deactivation', async () => {
    mockServicesDirectory.mockResolvedValue([{ id: 's1', name: 'Sunday Service', isActive: true, governors: [{ id: 'g1', displayName: 'Governor One', isActive: true, area: { id: 'a1', name: 'North' }, bacentas: [] }] }]);
    render(<AdminOrgUnitsDirectory kind="services" />);

    await screen.findByRole('heading', { name: 'Sunday Service' });
    expect(screen.getByRole('button', { name: 'Deactivate' })).toBeDisabled();
    expect(screen.getByText(/Deactivate is unavailable while 1 active Governor/)).toBeInTheDocument();
    expect(mockServiceDeactivate).not.toHaveBeenCalled();
  });

  it('prevents closing a Bacenta while members remain assigned', async () => {
    mockBacentasDirectory.mockResolvedValue([{
      ...bacenta,
      _count: { people: 2, attendanceSessions: 1 },
    }]);
    mockGovernorsList.mockResolvedValue([{
      ...bacenta.governor,
      areaId: 'a1',
      serviceId: 's1',
    }]);
    render(<AdminBacentasDirectory />);

    await screen.findByRole('heading', { name: 'North Bacenta' });
    expect(screen.getByRole('button', { name: 'Close Bacenta' })).toBeDisabled();
    expect(screen.getByText(/Closing is blocked while 2 members/)).toBeInTheDocument();
    expect(mockBacentaDeactivate).not.toHaveBeenCalled();
  });

  it('shows every open session and requires confirmation and a reason before closing a Bacenta', async () => {
    const user = userEvent.setup();
    mockBacentasDirectory.mockResolvedValue([{ ...bacenta, _count: { people: 0, attendanceSessions: 2 } }]);
    mockBacentaClosurePreview.mockResolvedValue({
      id: 'b1', name: 'North Bacenta', isActive: true,
      attendanceSessions: [
        { id: 'session-1', sundayDate: '2026-07-12T00:00:00.000Z', _count: { records: 2 } },
        { id: 'session-2', sundayDate: '2026-07-19T00:00:00.000Z', _count: { records: 0 } },
      ],
    });
    render(<AdminBacentasDirectory />);

    await screen.findByRole('heading', { name: 'North Bacenta' });
    await user.click(screen.getByRole('button', { name: 'Close Bacenta' }));
    expect(await screen.findByText('These open sessions will be cancelled:')).toBeInTheDocument();
    expect(screen.getByText(/12 Jul 2026 · 2 saved marks/)).toBeInTheDocument();
    expect(screen.getByText(/19 Jul 2026 · 0 saved marks/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirm close' })).toBeDisabled();

    await user.click(screen.getByRole('checkbox', { name: /I reviewed these sessions/ }));
    await user.type(screen.getByLabelText('Cancellation reason (required)'), 'Bacenta closed');
    await user.click(screen.getByRole('button', { name: 'Confirm close' }));

    await waitFor(() => expect(mockBacentaDeactivate).toHaveBeenCalledWith('test-token', 'b1', {
      expectedOpenSessionIds: ['session-1', 'session-2'],
      confirmOpenSessionCancellation: true,
      cancellationReason: 'Bacenta closed',
    }));
  });

  it('cancels an open session with a required reason and displays its terminal state', async () => {
    const user = userEvent.setup();
    const cancelled = {
      ...openSession,
      status: 'CANCELLED' as const,
      cancelledById: 'admin-1',
      cancelledAt: '2026-12-30T12:00:00.000Z',
      cancellationReason: 'Bacenta closed',
    };
    mockAttendanceGet.mockResolvedValueOnce(openSession).mockResolvedValueOnce(cancelled);
    mockAttendanceCancel.mockResolvedValue(cancelled);
    render(<AdminAttendanceSessionDetailsPage />);

    await screen.findByRole('heading', { name: 'North Bacenta' });
    await user.click(screen.getByRole('button', { name: 'Cancel open session' }));
    expect(screen.getByRole('button', { name: 'Confirm cancellation' })).toBeDisabled();
    await user.type(screen.getByLabelText('Reason (required)'), 'Bacenta closed');
    await user.click(screen.getByRole('button', { name: 'Confirm cancellation' }));

    await waitFor(() => expect(mockAttendanceCancel).toHaveBeenCalledWith('test-token', 'session-1', 'Bacenta closed'));
    expect(await screen.findByText('Cancelled · read-only')).toBeInTheDocument();
    expect(screen.getByText('Cancellation reason: Bacenta closed')).toBeInTheDocument();
    expect(screen.getByText('Alice Mbah')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancel open session' })).not.toBeInTheDocument();
  });

  it('reassigns one Bacenta while preserving its member and attendance attachment', async () => {
    const user = userEvent.setup();
    const currentGovernor = bacenta.governor!;
    mockBacentasDirectory.mockResolvedValue([bacenta]);
    mockGovernorsList.mockResolvedValue([
      { ...currentGovernor, areaId: 'a1', serviceId: 's1' },
      { id: 'g2', displayName: 'Governor Two', isActive: true, areaId: 'a1', serviceId: 's1', area: currentGovernor.area, service: currentGovernor.service },
    ]);
    render(<AdminBacentasDirectory />);

    await screen.findByRole('heading', { name: 'North Bacenta' });
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.getByText(/does not move members or attendance records/)).toBeInTheDocument();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Edit Bacenta Governor' }), 'g2');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(mockBacentaUpdate).toHaveBeenCalledWith('test-token', 'b1', {
      name: 'North Bacenta', governorId: 'g2', expectedName: 'North Bacenta', expectedGovernorId: 'g1',
    }));
    expect(screen.getByRole('status')).toHaveTextContent(/Members and attendance remain attached/);
  });
});
