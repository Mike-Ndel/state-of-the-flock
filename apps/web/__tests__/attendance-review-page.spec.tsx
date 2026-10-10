import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import type { AttendanceSession, Person } from '@/lib/api-client';

/* ------------------------------------------------------------------ */
/*  Mocks                                                              */
/* ------------------------------------------------------------------ */

const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockBack = jest.fn();
const mockSessionId = 'sess-1';

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace, back: mockBack }),
  usePathname: () => `/attendance/${mockSessionId}/review`,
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

const mockReviewedSession: AttendanceSession = {
  ...mockSubmittedSession,
  status: 'REVIEWED',
  reviewedAt: '2026-10-04T14:00:00Z',
  reviewNotes: 'Looks good.',
};

const mockOpenSession: AttendanceSession = {
  ...mockSubmittedSession,
  status: 'OPEN',
  submittedAt: null,
  records: [],
};

let mockGetSession: jest.Mock;
let mockReviewSession: jest.Mock;

jest.mock('@/lib/api-client', () => ({
  attendanceApi: {
    get: (...args: unknown[]) => mockGetSession(...args),
    review: (...args: unknown[]) => mockReviewSession(...args),
  },
  ApiError: class ApiError extends Error {
    status: number;
    constructor(status: number, message: string) {
      super(message);
      this.status = status;
    }
  },
}));

/* Helper to set the mock auth profile role */
let mockProfileOverride: Record<string, unknown> | null = null;

jest.mock('@/lib/auth-context', () => ({
  useAuth: () => ({
    accessToken: 'test-token',
    refreshToken: 'test-refresh',
    profile: mockProfileOverride ?? {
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

import AttendanceReviewPage from '../app/(mobile)/attendance/[id]/review/page';

/* ------------------------------------------------------------------ */
/*  Tests                                                              */
/* ------------------------------------------------------------------ */

describe('Attendance Review page', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetSession = jest.fn().mockResolvedValue(mockSubmittedSession);
    mockReviewSession = jest.fn().mockResolvedValue({ ...mockSubmittedSession, status: 'REVIEWED' });
    mockProfileOverride = null;
  });

  it('renders loading state initially', () => {
    mockGetSession.mockReturnValue(new Promise(() => {}));
    render(<AttendanceReviewPage />);
    expect(screen.getByText('Loading…')).toBeInTheDocument();
  });

  it('renders session details and correct counts after loading', async () => {
    render(<AttendanceReviewPage />);

    await waitFor(() =>
      expect(screen.getByText('Alpha Bacenta')).toBeInTheDocument(),
    );

    // Counts: 2 present, 1 absent, 3 total
    expect(screen.getByText('2')).toBeInTheDocument();
    expect(screen.getByText('1')).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
    expect(screen.getByText('Present')).toBeInTheDocument();
    expect(screen.getByText('Absent')).toBeInTheDocument();
    expect(screen.getByText('Total')).toBeInTheDocument();

    // Badge
    expect(screen.getByText('Submitted')).toBeInTheDocument();
  });

  it('shows first-timer indicator when backed by API data', async () => {
    render(<AttendanceReviewPage />);

    await waitFor(() =>
      expect(screen.getByText('Bob Ndi')).toBeInTheDocument(),
    );

    expect(screen.getByText('First Timer')).toBeInTheDocument();
  });

  it('shows member names with present/absent marks', async () => {
    render(<AttendanceReviewPage />);

    await waitFor(() =>
      expect(screen.getByText('Alice Mbah')).toBeInTheDocument(),
    );

    expect(screen.getByText('Claire Fon')).toBeInTheDocument();

    // Present/Absent aria labels
    const presentMarks = screen.getAllByLabelText('Present');
    const absentMarks = screen.getAllByLabelText('Absent');
    expect(presentMarks.length).toBe(2);
    expect(absentMarks.length).toBe(1);
  });

  it('redirects to record page when session is OPEN', async () => {
    mockGetSession.mockResolvedValue(mockOpenSession);
    render(<AttendanceReviewPage />);

    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledWith(
        `/attendance/${mockSessionId}/record`,
      ),
    );
  });

  it('hides review actions from LEADER role', async () => {
    mockProfileOverride = {
      userId: 'u2',
      email: 'leader@test.com',
      phone: null,
      roleName: 'LEADER',
      mustChangePassword: false,
      governor: null,
      area: null,
      bacenta: { id: 'b1', name: 'Alpha Bacenta', governor: { id: 'g1', displayName: 'Jean Dupont' } },
    };

    render(<AttendanceReviewPage />);

    await waitFor(() =>
      expect(screen.getByText('Alpha Bacenta')).toBeInTheDocument(),
    );

    // Review actions should not be visible
    expect(screen.queryByText('Approve')).not.toBeInTheDocument();
    expect(screen.queryByText('Return')).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText('Review notes (required to return)')).not.toBeInTheDocument();

    // Back button should be visible instead
    expect(screen.getByText('Back')).toBeInTheDocument();
  });

  it('hides review actions from GOVERNOR role', async () => {
    mockProfileOverride = {
      userId: 'u3',
      email: 'governor@test.com',
      phone: null,
      roleName: 'GOVERNOR',
      mustChangePassword: false,
      governor: { id: 'g1', displayName: 'Jean Dupont', area: { name: 'Central' } },
      area: null,
      bacenta: null,
    };

    render(<AttendanceReviewPage />);

    await waitFor(() =>
      expect(screen.getByText('Alpha Bacenta')).toBeInTheDocument(),
    );

    expect(screen.queryByText('Approve')).not.toBeInTheDocument();
    expect(screen.queryByText('Return')).not.toBeInTheDocument();
  });

  it('shows review actions for OVERSEER on SUBMITTED session', async () => {
    render(<AttendanceReviewPage />);

    await waitFor(() =>
      expect(screen.getByText('Approve')).toBeInTheDocument(),
    );

    expect(screen.getByText('Return')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Review notes (required to return)')).toBeInTheDocument();
  });

  it('approves successfully and navigates to submissions', async () => {
    render(<AttendanceReviewPage />);

    await waitFor(() =>
      expect(screen.getByText('Approve')).toBeInTheDocument(),
    );

    fireEvent.click(screen.getByText('Approve'));

    await waitFor(() =>
      expect(mockReviewSession).toHaveBeenCalledWith(
        'test-token',
        mockSessionId,
        'APPROVE',
        undefined,
      ),
    );

    expect(mockPush).toHaveBeenCalledWith('/submissions');
  });

  it('disables Return button when notes are empty', async () => {
    render(<AttendanceReviewPage />);

    await waitFor(() =>
      expect(screen.getByText('Return')).toBeInTheDocument(),
    );

    const returnBtn = screen.getByText('Return').closest('button')!;
    expect(returnBtn).toBeDisabled();
  });

  it('sends correct return payload with notes', async () => {
    mockReviewSession.mockResolvedValue({ ...mockSubmittedSession, status: 'OPEN' });

    render(<AttendanceReviewPage />);

    await waitFor(() =>
      expect(screen.getByText('Return')).toBeInTheDocument(),
    );

    // Type notes
    const textarea = screen.getByPlaceholderText('Review notes (required to return)');
    fireEvent.change(textarea, { target: { value: 'Missing members' } });

    // Return button should now be enabled
    const returnBtn = screen.getByText('Return').closest('button')!;
    expect(returnBtn).not.toBeDisabled();

    fireEvent.click(returnBtn);

    await waitFor(() =>
      expect(mockReviewSession).toHaveBeenCalledWith(
        'test-token',
        mockSessionId,
        'RETURN',
        'Missing members',
      ),
    );

    expect(mockPush).toHaveBeenCalledWith('/submissions');
  });

  it('shows error state when API fails', async () => {
    mockGetSession.mockRejectedValue(new Error('Network error'));
    render(<AttendanceReviewPage />);

    await waitFor(() =>
      expect(screen.getByText('Could not load session.')).toBeInTheDocument(),
    );
  });

  it('shows review error and prevents duplicate requests', async () => {
    const { ApiError } = jest.requireMock('@/lib/api-client');
    mockReviewSession.mockRejectedValue(new ApiError(409, 'Session already reviewed.'));

    render(<AttendanceReviewPage />);

    await waitFor(() =>
      expect(screen.getByText('Approve')).toBeInTheDocument(),
    );

    fireEvent.click(screen.getByText('Approve'));

    await waitFor(() =>
      expect(screen.getByText('Session already reviewed.')).toBeInTheDocument(),
    );

    // Buttons should be re-enabled after error
    const approveBtn = screen.getByText('Approve').closest('button')!;
    expect(approveBtn).not.toBeDisabled();
  });

  it('shows read-only view for REVIEWED sessions without review actions', async () => {
    mockGetSession.mockResolvedValue(mockReviewedSession);
    render(<AttendanceReviewPage />);

    await waitFor(() =>
      expect(screen.getByText('Reviewed')).toBeInTheDocument(),
    );

    // Shows approved card
    expect(screen.getByText('Approved')).toBeInTheDocument();
    expect(screen.getByText('Notes: Looks good.')).toBeInTheDocument();

    // No review actions
    expect(screen.queryByText('Approve')).not.toBeInTheDocument();
    expect(screen.queryByText('Return')).not.toBeInTheDocument();

    // Back button visible
    expect(screen.getByText('Back')).toBeInTheDocument();
  });

  it('calls attendanceApi.get with the correct token and id', async () => {
    render(<AttendanceReviewPage />);
    await waitFor(() =>
      expect(mockGetSession).toHaveBeenCalledWith('test-token', mockSessionId),
    );
  });
});
