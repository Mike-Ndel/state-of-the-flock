import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import type { AttendanceSession } from '@/lib/api-client';

/* ------------------------------------------------------------------ */
/*  Mocks                                                              */
/* ------------------------------------------------------------------ */

const mockPush = jest.fn();

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush, replace: jest.fn(), back: jest.fn() }),
  usePathname: () => '/submissions',
  useParams: () => ({}),
}));

jest.mock('next/image', () => ({
  __esModule: true,
  default: (props: Record<string, unknown>) => {
    const { fill, priority, ...rest } = props as Record<string, unknown>;
    return <img {...(rest as React.ImgHTMLAttributes<HTMLImageElement>)} />;
  },
}));

const mockSession1: AttendanceSession = {
  id: 'sess-1',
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
  presentCount: 5,
  absentCount: 2,
  totalMarked: 7,
};

const mockSession2: AttendanceSession = {
  id: 'sess-2',
  bacentaId: 'b2',
  sundayDate: '2026-10-04',
  status: 'SUBMITTED',
  submittedAt: '2026-10-04T11:00:00Z',
  reviewedAt: null,
  reviewNotes: null,
  bacenta: {
    id: 'b2',
    name: 'Beta Bacenta',
    governor: { id: 'g2', displayName: 'Marie Ngo', areaId: 'a1' },
  },
  presentCount: 3,
  absentCount: 1,
  totalMarked: 4,
};

const mockSessionNoCounts: AttendanceSession = {
  id: 'sess-3',
  bacentaId: 'b3',
  sundayDate: '2026-09-27',
  status: 'SUBMITTED',
  submittedAt: '2026-09-27T09:00:00Z',
  reviewedAt: null,
  reviewNotes: null,
  bacenta: {
    id: 'b3',
    name: 'Gamma Bacenta',
    governor: { id: 'g3', displayName: 'Paul Atangana', areaId: 'a1' },
  },
};

const mockSessionNoGovernor: AttendanceSession = {
  id: 'sess-4',
  bacentaId: 'b4',
  sundayDate: '2026-10-04',
  status: 'SUBMITTED',
  submittedAt: null,
  reviewedAt: null,
  reviewNotes: null,
};

let mockListSessions: jest.Mock;

jest.mock('@/lib/api-client', () => ({
  attendanceApi: {
    list: (...args: unknown[]) => mockListSessions(...args),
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
      email: 'overseer@test.com',
      phone: null,
      roleName: 'OVERSEER',
      mustChangePassword: false,
      governor: null,
      area: { id: 'a1', name: 'Central Area' },
      bacenta: null,
    },
    loading: false,
    error: null,
    logout: jest.fn(),
  }),
}));

import SubmissionsPage from '../app/(mobile)/submissions/page';

/* ------------------------------------------------------------------ */
/*  Tests                                                              */
/* ------------------------------------------------------------------ */

describe('Submissions page', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockListSessions = jest.fn().mockResolvedValue([mockSession1, mockSession2]);
  });

  it('renders loading state initially', () => {
    mockListSessions.mockReturnValue(new Promise(() => {}));
    render(<SubmissionsPage />);
    expect(screen.getByText('Loading…')).toBeInTheDocument();
  });

  it('renders multiple submitted sessions with verified fields', async () => {
    render(<SubmissionsPage />);

    await waitFor(() =>
      expect(screen.getByText('Alpha Bacenta')).toBeInTheDocument(),
    );

    expect(screen.getByText('Beta Bacenta')).toBeInTheDocument();
    expect(screen.getByText('by Jean Dupont')).toBeInTheDocument();
    expect(screen.getByText('by Marie Ngo')).toBeInTheDocument();

    // Badges
    const badges = screen.getAllByText('Awaiting review');
    expect(badges.length).toBe(2);
  });

  it('calls attendanceApi.list with SUBMITTED status filter', async () => {
    render(<SubmissionsPage />);

    await waitFor(() =>
      expect(mockListSessions).toHaveBeenCalledWith('test-token', {
        status: 'SUBMITTED',
      }),
    );
  });

  it('navigates to review page when a session card is clicked', async () => {
    render(<SubmissionsPage />);

    await waitFor(() =>
      expect(screen.getByText('Alpha Bacenta')).toBeInTheDocument(),
    );

    fireEvent.click(screen.getByText('Alpha Bacenta'));
    expect(mockPush).toHaveBeenCalledWith('/attendance/sess-1/review');
  });

  it('navigates to review page on keyboard Enter', async () => {
    render(<SubmissionsPage />);

    await waitFor(() =>
      expect(screen.getByText('Alpha Bacenta')).toBeInTheDocument(),
    );

    const card = screen.getByText('Alpha Bacenta').closest('[role="link"]')!;
    fireEvent.keyDown(card, { key: 'Enter' });
    expect(mockPush).toHaveBeenCalledWith('/attendance/sess-1/review');
  });

  it('shows empty state when no sessions returned', async () => {
    mockListSessions.mockResolvedValue([]);
    render(<SubmissionsPage />);

    await waitFor(() =>
      expect(screen.getByText('No submissions to review')).toBeInTheDocument(),
    );

    expect(
      screen.getByText('Submitted attendance reports will appear here.'),
    ).toBeInTheDocument();
  });

  it('shows error state when API fails', async () => {
    mockListSessions.mockRejectedValue(new Error('Server error'));
    render(<SubmissionsPage />);

    await waitFor(() =>
      expect(
        screen.getByText('Could not load submissions.'),
      ).toBeInTheDocument(),
    );
  });

  it('shows ApiError message when API returns structured error', async () => {
    const { ApiError } = jest.requireMock('@/lib/api-client');
    mockListSessions.mockRejectedValue(new ApiError(403, 'Access denied.'));
    render(<SubmissionsPage />);

    await waitFor(() =>
      expect(screen.getByText('Access denied.')).toBeInTheDocument(),
    );
  });

  it('renders accurate counts from API response', async () => {
    mockListSessions.mockResolvedValue([mockSession1]);
    render(<SubmissionsPage />);

    await waitFor(() =>
      expect(screen.getByText('Alpha Bacenta')).toBeInTheDocument(),
    );

    expect(screen.getByText('5')).toBeInTheDocument(); // presentCount
    expect(screen.getByText('2')).toBeInTheDocument(); // absentCount
    expect(screen.getByText('7')).toBeInTheDocument(); // totalMarked
    expect(screen.getByText('Present')).toBeInTheDocument();
    expect(screen.getByText('Absent')).toBeInTheDocument();
    expect(screen.getByText('Total')).toBeInTheDocument();
  });

  it('handles missing count fields without fabricating values', async () => {
    mockListSessions.mockResolvedValue([mockSessionNoCounts]);
    render(<SubmissionsPage />);

    await waitFor(() =>
      expect(screen.getByText('Gamma Bacenta')).toBeInTheDocument(),
    );

    // Should not show count section when totalMarked is undefined
    expect(screen.queryByText('Present')).not.toBeInTheDocument();
    expect(screen.queryByText('Absent')).not.toBeInTheDocument();
    expect(screen.queryByText('Total')).not.toBeInTheDocument();
  });

  it('handles missing bacenta and governor gracefully', async () => {
    mockListSessions.mockResolvedValue([mockSessionNoGovernor]);
    render(<SubmissionsPage />);

    await waitFor(() =>
      expect(screen.getByText('Bacenta')).toBeInTheDocument(),
    );

    // Should not show "by ..." when governor is missing
    expect(screen.queryByText(/^by /)).not.toBeInTheDocument();
  });

  it('does not show loading after data arrives', async () => {
    render(<SubmissionsPage />);

    await waitFor(() =>
      expect(screen.getByText('Alpha Bacenta')).toBeInTheDocument(),
    );

    expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
  });

  it('calls API only once on mount', async () => {
    render(<SubmissionsPage />);

    await waitFor(() =>
      expect(screen.getByText('Alpha Bacenta')).toBeInTheDocument(),
    );

    expect(mockListSessions).toHaveBeenCalledTimes(1);
  });
});
