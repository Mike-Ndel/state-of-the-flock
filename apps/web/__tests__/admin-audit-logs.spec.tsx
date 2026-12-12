import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

/* ------------------------------------------------------------------ */
/*  Mocks                                                              */
/* ------------------------------------------------------------------ */

const mockPush = jest.fn();
const mockReplace = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace }),
  usePathname: () => '/admin/audit-logs',
}));

const mockAccessToken = 'test-token';
const mockProfile = { id: '1', email: 'admin@example.local', roleName: 'SUPER_ADMIN' };
const mockLogout = jest.fn();

jest.mock('@/lib/auth-context', () => ({
  useAuth: () => ({
    accessToken: mockAccessToken,
    profile: mockProfile,
    loading: false,
    logout: mockLogout,
  }),
  AuthProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

/* API mocks */
const mockList = jest.fn();
const mockFilterOptions = jest.fn();

jest.mock('@/lib/api-client', () => ({
  auditApi: {
    list: (...a: unknown[]) => mockList(...a),
    filterOptions: (...a: unknown[]) => mockFilterOptions(...a),
  },
  ApiError: class ApiError extends Error {},
}));

import AuditLogsPage from '@/app/(admin)/admin/audit-logs/page';

/* ------------------------------------------------------------------ */
/*  Test data                                                          */
/* ------------------------------------------------------------------ */

const SAMPLE_LOGS = [
  {
    id: 'log-1',
    action: 'USER_CREATED',
    entityType: 'User',
    entityId: 'user-abc-12345678',
    userId: 'admin-1',
    user: { id: 'admin-1', email: 'admin@flc.org', phone: null },
    metadata: { role: 'GOVERNOR' },
    createdAt: '2026-11-06T10:30:00Z',
  },
  {
    id: 'log-2',
    action: 'LOGIN_SUCCESS',
    entityType: 'Session',
    entityId: 'session-xyz-99999999',
    userId: 'admin-1',
    user: { id: 'admin-1', email: 'admin@flc.org', phone: null },
    metadata: {},
    createdAt: '2026-11-06T09:00:00Z',
  },
  {
    id: 'log-3',
    action: 'AREA_CREATED',
    entityType: 'Area',
    entityId: 'area-xyz-78901234',
    userId: 'admin-1',
    user: { id: 'admin-1', email: 'admin@flc.org', phone: null },
    metadata: { name: 'Accra West' },
    createdAt: '2026-11-05T14:00:00Z',
  },
];

const FILTER_OPTIONS = {
  actions: ['USER_CREATED', 'LOGIN_SUCCESS', 'AREA_CREATED'],
  entityTypes: ['User', 'Session', 'Area'],
};

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

async function waitForLoaded() {
  await waitFor(() => {
    expect(screen.queryByText('Loading audit logs…')).not.toBeInTheDocument();
  });
}

function renderPage() {
  return render(<AuditLogsPage />);
}

beforeEach(() => {
  jest.clearAllMocks();
  mockList.mockResolvedValue({
    items: SAMPLE_LOGS,
    total: SAMPLE_LOGS.length,
    page: 1,
    pageSize: 100,
    totalPages: 1,
  });
  mockFilterOptions.mockResolvedValue(FILTER_OPTIONS);
});

/* ------------------------------------------------------------------ */
/*  Tests                                                              */
/* ------------------------------------------------------------------ */

describe('Audit Logs page', () => {
  it('renders the page heading and subtitle', async () => {
    renderPage();
    await waitForLoaded();
    expect(screen.getByText('Audit Logs')).toBeInTheDocument();
    expect(
      screen.getByText('Review system activity and administrative actions across the platform.'),
    ).toBeInTheDocument();
  });

  it('shows loading state while fetching data', () => {
    mockList.mockReturnValue(new Promise(() => {}));
    renderPage();
    expect(screen.getByText('Loading audit logs…')).toBeInTheDocument();
  });

  it('shows error state when API fails', async () => {
    mockList.mockRejectedValue(new Error('Network error'));
    renderPage();
    await waitFor(() => {
      expect(screen.getByText('Failed to load audit logs')).toBeInTheDocument();
    });
    expect(screen.getByText('Try again')).toBeInTheDocument();
  });

  it('retries fetch when Try again is clicked', async () => {
    mockList.mockRejectedValueOnce(new Error('Network error'));
    renderPage();
    await waitFor(() => {
      expect(screen.getByText('Try again')).toBeInTheDocument();
    });

    mockList.mockResolvedValueOnce({
      items: SAMPLE_LOGS,
      total: SAMPLE_LOGS.length,
      page: 1,
      pageSize: 100,
      totalPages: 1,
    });
    await userEvent.click(screen.getByText('Try again'));

    await waitForLoaded();
    expect(mockList).toHaveBeenCalledTimes(2);
  });

  it('shows empty state when no logs exist', async () => {
    mockList.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 100, totalPages: 0 });
    renderPage();
    await waitForLoaded();
    expect(screen.getByText('No audit logs yet')).toBeInTheDocument();
  });

  it('displays audit log records from API data', async () => {
    renderPage();
    await waitForLoaded();

    // Check actions render (formatted)
    expect(screen.getAllByText('User Created').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Login Success').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Area Created').length).toBeGreaterThanOrEqual(1);

    // Check actor email renders
    expect(screen.getAllByText('admin@flc.org').length).toBeGreaterThanOrEqual(1);
  });

  it('shows summary bar with record count', async () => {
    renderPage();
    await waitForLoaded();

    expect(screen.getByText(/Showing/)).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
  });

  it('renders filter controls with options from API', async () => {
    renderPage();
    await waitForLoaded();

    // Action filter dropdown
    expect(screen.getByLabelText('Action')).toBeInTheDocument();

    // Entity type filter dropdown
    expect(screen.getByLabelText('Entity type')).toBeInTheDocument();

    // Date inputs
    expect(screen.getByLabelText('From date')).toBeInTheDocument();
    expect(screen.getByLabelText('To date')).toBeInTheDocument();
  });

  it('clears filters when Clear filters is clicked', async () => {
    const user = userEvent.setup();
    renderPage();
    await waitForLoaded();

    // Apply a filter
    const actionSelect = screen.getByLabelText('Action') as HTMLSelectElement;
    await user.selectOptions(actionSelect, 'USER_CREATED');

    // Clear filters button should appear
    const clearBtn = screen.getByText('Clear filters');
    expect(clearBtn).toBeInTheDocument();

    await user.click(clearBtn);

    // Action filter should be reset
    expect(actionSelect.value).toBe('');
  });

  it('shows no-results state when filters match nothing', async () => {
    const pageResult = (items: typeof SAMPLE_LOGS) => ({
      items,
      total: items.length,
      page: 1,
      pageSize: 100,
      totalPages: items.length ? 1 : 0,
    });
    mockList
      .mockResolvedValueOnce(pageResult(SAMPLE_LOGS))
      .mockResolvedValueOnce(pageResult([]));

    const user = userEvent.setup();
    renderPage();
    await waitForLoaded();

    const actionSelect = screen.getByLabelText('Action');
    await user.selectOptions(actionSelect, 'USER_CREATED');

    await waitFor(() => {
      expect(screen.getByText('No matching logs')).toBeInTheDocument();
    });
  });

  it('refetches data when a filter changes', async () => {
    const user = userEvent.setup();
    renderPage();
    await waitForLoaded();

    expect(mockList).toHaveBeenCalledTimes(1);

    const entitySelect = screen.getByLabelText('Entity type');
    await user.selectOptions(entitySelect, 'User');

    await waitFor(() => {
      expect(mockList).toHaveBeenCalledTimes(2);
    });

    // Verify the filter was passed to the API
    expect(mockList).toHaveBeenLastCalledWith(
      mockAccessToken,
      expect.objectContaining({ entityType: 'User' }),
    );
  });

  it('calls auditApi.filterOptions on mount', async () => {
    renderPage();
    await waitForLoaded();
    expect(mockFilterOptions).toHaveBeenCalledWith(mockAccessToken);
  });

  it('displays entity type in each row', async () => {
    renderPage();
    await waitForLoaded();

    // Entity types should appear in the table
    expect(screen.getAllByText('User').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Session').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Area').length).toBeGreaterThanOrEqual(1);
  });
});
