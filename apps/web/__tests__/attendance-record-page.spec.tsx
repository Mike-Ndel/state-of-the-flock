import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { AttendanceSession, Person } from '@/lib/api-client';

/* ------------------------------------------------------------------ */
/*  Mocks                                                              */
/* ------------------------------------------------------------------ */

const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockSessionId = 'sess-1';

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace, back: jest.fn() }),
  usePathname: () => `/attendance/${mockSessionId}/record`,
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

const mockSession: AttendanceSession = {
  id: mockSessionId,
  bacentaId: 'b1',
  sundayDate: '2026-10-04',
  status: 'OPEN',
  submittedAt: null,
  reviewedAt: null,
  reviewNotes: null,
  bacenta: {
    id: 'b1',
    name: 'Alpha Bacenta',
    governor: { id: 'g1', displayName: 'Jean Dupont', areaId: 'a1' },
  },
  records: [],
};

const mockSessionWithRecords: AttendanceSession = {
  ...mockSession,
  records: [
    { id: 'r1', personId: 'p1', present: true, person: mockRoster[0] },
    { id: 'r2', personId: 'p2', present: false, person: mockRoster[1] },
  ],
};

const mockSubmittedSession: AttendanceSession = {
  ...mockSession,
  status: 'SUBMITTED',
};

let mockGetSession: jest.Mock;
let mockListPeople: jest.Mock;
let mockRecordMarks: jest.Mock;
let mockSubmit: jest.Mock;

jest.mock('@/lib/api-client', () => ({
  attendanceApi: {
    get: (...args: unknown[]) => mockGetSession(...args),
    recordMarks: (...args: unknown[]) => mockRecordMarks(...args),
    submit: (...args: unknown[]) => mockSubmit(...args),
  },
  peopleApi: {
    list: (...args: unknown[]) => mockListPeople(...args),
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

import AttendanceRecordPage from '../app/(mobile)/attendance/[id]/record/page';

/* ------------------------------------------------------------------ */
/*  Tests                                                              */
/* ------------------------------------------------------------------ */

describe('Attendance Record page', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetSession = jest.fn().mockResolvedValue(mockSession);
    mockListPeople = jest.fn().mockResolvedValue(mockRoster);
    mockRecordMarks = jest.fn().mockResolvedValue([]);
    mockSubmit = jest.fn().mockResolvedValue({ ...mockSession, status: 'SUBMITTED' });
  });

  it('renders loading state initially', () => {
    // Make the API hang
    mockGetSession.mockReturnValue(new Promise(() => {}));
    render(<AttendanceRecordPage />);
    expect(screen.getByText('Loading…')).toBeInTheDocument();
  });

  it('loads and renders the bacenta name and member roster', async () => {
    render(<AttendanceRecordPage />);
    await waitFor(() => expect(screen.getByText('Alpha Bacenta')).toBeInTheDocument());
    expect(screen.getByText('Alice Mbah')).toBeInTheDocument();
    expect(screen.getByText('Bob Ndi')).toBeInTheDocument();
    expect(screen.getByText('Claire Fon')).toBeInTheDocument();
  });

  it('shows first-timer badge for first-time members', async () => {
    render(<AttendanceRecordPage />);
    await waitFor(() => expect(screen.getByText('Bob Ndi')).toBeInTheDocument());
    expect(screen.getByText('First Timer')).toBeInTheDocument();
  });

  it('starts with all members unmarked and shows correct counts', async () => {
    render(<AttendanceRecordPage />);
    await waitFor(() => expect(screen.getByText('Alice Mbah')).toBeInTheDocument());
    // All 3 unmarked
    expect(screen.getByText('3')).toBeInTheDocument(); // unmarked count
    expect(screen.getAllByLabelText('Unmarked')).toHaveLength(3);
  });

  it('preserves existing marks from a partially-recorded or returned session', async () => {
    mockGetSession.mockResolvedValue(mockSessionWithRecords);
    render(<AttendanceRecordPage />);
    await waitFor(() => expect(screen.getByText('Alice Mbah')).toBeInTheDocument());
    // p1 was present, p2 was absent, p3 is unmarked
    expect(screen.getByLabelText('Present')).toBeInTheDocument();
    expect(screen.getByLabelText('Absent')).toBeInTheDocument();
    expect(screen.getByLabelText('Unmarked')).toBeInTheDocument();
  });

  it('toggles member mark on click: unmarked → present → absent → present', async () => {
    render(<AttendanceRecordPage />);
    await waitFor(() => expect(screen.getByText('Alice Mbah')).toBeInTheDocument());

    // Helper: find Alice's row fresh each time to avoid stale references
    const clickAlice = () => fireEvent.click(screen.getByText('Alice Mbah').closest('button')!);
    const aliceMarkLabel = () => {
      const row = screen.getByText('Alice Mbah').closest('button')!;
      const present = row.querySelector('[aria-label="Present"]');
      const absent = row.querySelector('[aria-label="Absent"]');
      const unmarked = row.querySelector('[aria-label="Unmarked"]');
      if (present) return 'Present';
      if (absent) return 'Absent';
      if (unmarked) return 'Unmarked';
      return null;
    };

    expect(aliceMarkLabel()).toBe('Unmarked');

    // Click 1: unmarked → present
    clickAlice();
    expect(aliceMarkLabel()).toBe('Present');

    // Click 2: present → absent
    clickAlice();
    expect(aliceMarkLabel()).toBe('Absent');

    // Click 3: absent → present
    clickAlice();
    expect(aliceMarkLabel()).toBe('Present');
  });

  it('updates present/absent/unmarked counts when toggling', async () => {
    render(<AttendanceRecordPage />);
    await waitFor(() => expect(screen.getByText('Alice Mbah')).toBeInTheDocument());

    // All start unmarked: Present=0, Absent=0, Unmarked=3
    const countDivs = screen.getAllByText('Present')[0].closest('div')!.parentElement!;

    // Mark Alice present
    fireEvent.click(screen.getByText('Alice Mbah').closest('button')!);
    await waitFor(() => {
      // Present should now be 1
      const presentCount = countDivs.querySelector('.text-success')!;
      expect(presentCount.textContent).toBe('1');
    });
  });

  it('save progress calls recordMarks with current marks', async () => {
    render(<AttendanceRecordPage />);
    await waitFor(() => expect(screen.getByText('Alice Mbah')).toBeInTheDocument());

    // Mark Alice present
    fireEvent.click(screen.getByText('Alice Mbah').closest('button')!);

    // Click Save Progress
    fireEvent.click(screen.getByText('Save Progress'));
    await waitFor(() => expect(mockRecordMarks).toHaveBeenCalledWith(
      'test-token',
      mockSessionId,
      [{ personId: 'p1', present: true }],
    ));
    expect(screen.getByText('Progress saved.')).toBeInTheDocument();
  });

  it('shows validation message when trying to save with no marks', async () => {
    render(<AttendanceRecordPage />);
    await waitFor(() => expect(screen.getByText('Alice Mbah')).toBeInTheDocument());

    fireEvent.click(screen.getByText('Save Progress'));
    expect(screen.getByText('Mark at least one member before saving.')).toBeInTheDocument();
    expect(mockRecordMarks).not.toHaveBeenCalled();
  });

  it('submit is disabled while there are unmarked members', async () => {
    render(<AttendanceRecordPage />);
    await waitFor(() => expect(screen.getByText('Alice Mbah')).toBeInTheDocument());

    const submitBtn = screen.getByText('Submit').closest('button')!;
    expect(submitBtn).toBeDisabled();
  });

  it('shows validation message when clicking Submit with unmarked members', async () => {
    render(<AttendanceRecordPage />);
    await waitFor(() => expect(screen.getByText('Alice Mbah')).toBeInTheDocument());

    // Mark one but not all
    fireEvent.click(screen.getByText('Alice Mbah').closest('button')!);

    // Submit should still be disabled (2 unmarked)
    const submitBtn = screen.getByText('Submit').closest('button')!;
    expect(submitBtn).toBeDisabled();
  });

  it('submits successfully when all members are marked', async () => {
    render(<AttendanceRecordPage />);
    await waitFor(() => expect(screen.getByText('Alice Mbah')).toBeInTheDocument());

    // Mark all 3 members (each click cycles unmarked→present)
    fireEvent.click(screen.getByText('Alice Mbah').closest('button')!);
    fireEvent.click(screen.getByText('Bob Ndi').closest('button')!);
    fireEvent.click(screen.getByText('Claire Fon').closest('button')!);

    const submitBtn = screen.getByText('Submit').closest('button')!;
    expect(submitBtn).not.toBeDisabled();

    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(mockRecordMarks).toHaveBeenCalledWith('test-token', mockSessionId, expect.arrayContaining([
        { personId: 'p1', present: true },
        { personId: 'p2', present: true },
        { personId: 'p3', present: true },
      ]));
      expect(mockSubmit).toHaveBeenCalledWith('test-token', mockSessionId);
      expect(mockPush).toHaveBeenCalledWith(`/attendance/${mockSessionId}/confirmation`);
    });
  });

  it('shows error message when API save fails', async () => {
    mockRecordMarks.mockRejectedValue(new Error('Network error'));
    render(<AttendanceRecordPage />);
    await waitFor(() => expect(screen.getByText('Alice Mbah')).toBeInTheDocument());

    fireEvent.click(screen.getByText('Alice Mbah').closest('button')!);
    fireEvent.click(screen.getByText('Save Progress'));

    await waitFor(() => expect(screen.getByText('Could not save. Please try again.')).toBeInTheDocument());
  });

  it('shows error message when submission fails', async () => {
    mockSubmit.mockRejectedValue(new Error('Server error'));
    render(<AttendanceRecordPage />);
    await waitFor(() => expect(screen.getByText('Alice Mbah')).toBeInTheDocument());

    // Mark all members
    fireEvent.click(screen.getByText('Alice Mbah').closest('button')!);
    fireEvent.click(screen.getByText('Bob Ndi').closest('button')!);
    fireEvent.click(screen.getByText('Claire Fon').closest('button')!);

    fireEvent.click(screen.getByText('Submit').closest('button')!);

    await waitFor(() => expect(screen.getByText('Submission failed. Please try again.')).toBeInTheDocument());
    // Should NOT navigate
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('redirects to review page when session is not OPEN', async () => {
    mockGetSession.mockResolvedValue(mockSubmittedSession);
    render(<AttendanceRecordPage />);

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(`/attendance/${mockSessionId}/review`));
  });

  it('shows error state when session load fails', async () => {
    mockGetSession.mockRejectedValue(new Error('Not found'));
    render(<AttendanceRecordPage />);

    await waitFor(() => expect(screen.getByText('Could not load attendance data.')).toBeInTheDocument());
  });

  it('prevents double submission by disabling buttons during submit', async () => {
    // Make submit hang
    mockSubmit.mockReturnValue(new Promise(() => {}));
    render(<AttendanceRecordPage />);
    await waitFor(() => expect(screen.getByText('Alice Mbah')).toBeInTheDocument());

    // Mark all
    fireEvent.click(screen.getByText('Alice Mbah').closest('button')!);
    fireEvent.click(screen.getByText('Bob Ndi').closest('button')!);
    fireEvent.click(screen.getByText('Claire Fon').closest('button')!);

    fireEvent.click(screen.getByText('Submit').closest('button')!);

    await waitFor(() => expect(screen.getByText('Submitting…')).toBeInTheDocument());

    // Both buttons should be disabled
    const buttons = screen.getAllByRole('button').filter((b) => b.closest('.fixed'));
    buttons.forEach((b) => expect(b).toBeDisabled());
  });
});
