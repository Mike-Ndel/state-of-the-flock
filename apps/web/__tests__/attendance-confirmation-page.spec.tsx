import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import type { AttendanceSession, Person } from '@/lib/api-client';

/* ------------------------------------------------------------------ */
/*  Mocks                                                              */
/* ------------------------------------------------------------------ */

const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockSessionId = 'sess-1';

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace, back: jest.fn() }),
  usePathname: () => `/attendance/${mockSessionId}/confirmation`,
  useParams: () => ({ id: mockSessionId }),
}));

jest.mock('next/image', () => ({
  __esModule: true,
  default: (props: Record<string, unknown>) => {
    const { fill, priority, ...rest } = props as Record<string, unknown>;
    return <img {...(rest as React.ImgHTMLAttributes<HTMLImageElement>)} />;
  },
}));

const mockRoster: Person[] = [
  { id: 'p1', stfCode: 'STF-00001', fullName: 'Alice Mbah', phone: '+237600000001', isFirstTimer: false, bacentaId: 'b1' },
  { id: 'p2', stfCode: 'STF-00002', fullName: 'Bob Ndi', phone: '+237600000002', isFirstTimer: true, bacentaId: 'b1' },
  { id: 'p3', stfCode: 'STF-00003', fullName: 'Claire Fon', phone: null, isFirstTimer: false, bacentaId: 'b1' },
];

const mockSubmittedSession: AttendanceSession = {
  id: mockSessionId,
  bacentaId: 'b1',
  sundayDate: '2026-10-04',
  status: 'SUBMITTED',
  submittedAt: '2026-10-04T10:30:00Z',
  reviewedAt: null,
  reviewNotes: null,
  bacenta: {
    id: 'b1',
    name: 'Alpha Bacenta',
    governor: { id: 'g1', displayName: 'Jean Dupont', areaId: 'a1' },
  },
  records: [
    { id: 'r1', personId: 'p1', present: true, person: mockRoster[0] },
    { id: 'r2', personId: 'p2', present: true, person: mockRoster[1] },
    { id: 'r3', personId: 'p3', present: false, person: mockRoster[2] },
  ],
};

const mockOpenSession: AttendanceSession = {
  ...mockSubmittedSession,
  status: 'OPEN',
  submittedAt: null,
  records: [],
};

let mockGetSession: jest.Mock;

jest.mock('@/lib/api-client', () => ({
  attendanceApi: {
    get: (...args: unknown[]) => mockGetSession(...args),
  },
  ApiError: class ApiError extends Error {
    status: number;
    constructor(status: number, message: string) {
      super(message);
      this.status = status;
    }
  },
}));

jest.mock('@/lib/auth-context', () => ({
  useAuth: () => ({
    accessToken: 'test-token',
    refreshToken: 'test-refresh',
    profile: {
      userId: 'u1',
      email: 'test@test.com',
      phone: null,
      roleName: 'LEADER',
      mustChangePassword: false,
      governor: null,
      area: null,
      bacenta: { id: 'b1', name: 'Alpha Bacenta', governor: { id: 'g1', displayName: 'Jean Dupont' } },
    },
    loading: false,
    error: null,
    logout: jest.fn(),
  }),
}));

import AttendanceConfirmationPage from '../app/(mobile)/attendance/[id]/confirmation/page';

/* ------------------------------------------------------------------ */
/*  Tests                                                              */
/* ------------------------------------------------------------------ */

describe('Attendance Confirmation page', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetSession = jest.fn().mockResolvedValue(mockSubmittedSession);
  });

  it('renders loading state initially', () => {
    mockGetSession.mockReturnValue(new Promise(() => {}));
    render(<AttendanceConfirmationPage />);
    expect(screen.getByText('Loading…')).toBeInTheDocument();
  });

  it('renders session details and counts after loading', async () => {
    render(<AttendanceConfirmationPage />);

    await waitFor(() =>
      expect(screen.getByText('Alpha Bacenta')).toBeInTheDocument(),
    );

    // Success message
    expect(screen.getByText('Attendance Submitted')).toBeInTheDocument();
    expect(
      screen.getByText('Your attendance report has been submitted for review.'),
    ).toBeInTheDocument();

    // Status badge
    expect(screen.getByText('Submitted')).toBeInTheDocument();

    // Counts derived from records: 2 present, 1 absent, 3 total
    expect(screen.getByText('2')).toBeInTheDocument(); // present
    expect(screen.getByText('1')).toBeInTheDocument(); // absent
    expect(screen.getByText('3')).toBeInTheDocument(); // total
    expect(screen.getByText('Present')).toBeInTheDocument();
    expect(screen.getByText('Absent')).toBeInTheDocument();
    expect(screen.getByText('Total')).toBeInTheDocument();
  });

  it('calls attendanceApi.get with the correct token and id', async () => {
    render(<AttendanceConfirmationPage />);
    await waitFor(() =>
      expect(mockGetSession).toHaveBeenCalledWith('test-token', mockSessionId),
    );
  });

  it('redirects to record page when session is OPEN', async () => {
    mockGetSession.mockResolvedValue(mockOpenSession);
    render(<AttendanceConfirmationPage />);

    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledWith(
        `/attendance/${mockSessionId}/record`,
      ),
    );
  });

  it('shows error state when API fails', async () => {
    mockGetSession.mockRejectedValue(new Error('Not found'));
    render(<AttendanceConfirmationPage />);

    await waitFor(() =>
      expect(screen.getByText('Could not load session.')).toBeInTheDocument(),
    );
  });

  it('navigates to dashboard when Back to Dashboard is clicked', async () => {
    render(<AttendanceConfirmationPage />);
    await waitFor(() =>
      expect(screen.getByText('Alpha Bacenta')).toBeInTheDocument(),
    );

    fireEvent.click(screen.getByText('Back to Dashboard'));
    expect(mockPush).toHaveBeenCalledWith('/dashboard');
  });

  it('shows zero counts when session has no records', async () => {
    mockGetSession.mockResolvedValue({
      ...mockSubmittedSession,
      records: [],
    });
    render(<AttendanceConfirmationPage />);

    await waitFor(() =>
      expect(screen.getByText('Attendance Submitted')).toBeInTheDocument(),
    );

    // All counts should be 0
    const zeros = screen.getAllByText('0');
    expect(zeros.length).toBe(3); // present=0, absent=0, total=0
  });
});
