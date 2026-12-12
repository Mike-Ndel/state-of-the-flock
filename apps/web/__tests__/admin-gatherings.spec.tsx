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
const mockPeopleList = jest.fn();
const mockAreasDirectory = jest.fn();
const mockAreaUpdate = jest.fn();
const mockServicesDirectory = jest.fn();
const mockServiceUpdate = jest.fn();
const mockGovernorsList = jest.fn();
const mockBacentasDirectory = jest.fn();
const mockBacentaUpdate = jest.fn();
const mockBacentaDeactivate = jest.fn();

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
  usePathname: () => '/admin/attendance',
  useSearchParams: () => new URLSearchParams(),
}));

jest.mock('@/lib/auth-context', () => ({
  useAuth: () => ({ accessToken: 'test-token', profile: { roleName: 'SUPER_ADMIN' }, loading: false, logout: jest.fn() }),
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
  },
  peopleApi: { list: (...args: unknown[]) => mockPeopleList(...args) },
  areasApi: {
    adminDirectory: (...args: unknown[]) => mockAreasDirectory(...args),
    update: (...args: unknown[]) => mockAreaUpdate(...args),
  },
  servicesApi: {
    adminDirectory: (...args: unknown[]) => mockServicesDirectory(...args),
    update: (...args: unknown[]) => mockServiceUpdate(...args),
  },
  governorsApi: { list: (...args: unknown[]) => mockGovernorsList(...args) },
  bacentasApi: {
    adminDirectory: (...args: unknown[]) => mockBacentasDirectory(...args),
    update: (...args: unknown[]) => mockBacentaUpdate(...args),
    deactivate: (...args: unknown[]) => mockBacentaDeactivate(...args),
  },
}));

import AdminAttendancePage from '@/components/admin/AdminAttendancePage';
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
  mockServicesDirectory.mockResolvedValue([]);
  mockServiceUpdate.mockResolvedValue({});
  mockGovernorsList.mockResolvedValue([]);
  mockBacentasDirectory.mockResolvedValue([bacenta]);
  mockBacentaUpdate.mockResolvedValue({});
  mockBacentaDeactivate.mockResolvedValue({});
});

describe('Gatherings administration', () => {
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
});
