import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

/* ------------------------------------------------------------------ */
/*  Mocks                                                              */
/* ------------------------------------------------------------------ */

const pushMock = jest.fn();
const replaceMock = jest.fn();

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock, replace: replaceMock, back: jest.fn(), forward: jest.fn(), refresh: jest.fn(), prefetch: jest.fn() }),
  usePathname: () => '/admin/users',
}));

jest.mock('next/image', () => ({
  __esModule: true,
  default: (props: Record<string, unknown>) => {
    const { priority, ...rest } = props;
    return <img {...rest} />;
  },
}));

/* Auth mock — always SUPER_ADMIN with a token */
jest.mock('@/lib/auth-context', () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useAuth: () => ({
    accessToken: 'test-token',
    profile: {
      userId: 'u1',
      email: 'admin@flc.org',
      phone: null,
      roleName: 'SUPER_ADMIN',
      mustChangePassword: false,
      governor: null,
      area: null,
      bacenta: null,
    },
    loading: false,
    logout: jest.fn(),
  }),
}));

/* API client mock */
const mockListUsers = jest.fn();
const mockCreateUser = jest.fn();
const mockUpdateUser = jest.fn();
const mockDeactivateUser = jest.fn();
const mockAreasList = jest.fn();
const mockGovernorsList = jest.fn();
const mockBacentasList = jest.fn();
jest.mock('@/lib/api-client', () => ({
  ...jest.requireActual('@/lib/api-client'),
  usersApi: {
    list: (...args: unknown[]) => mockListUsers(...args),
    get: jest.fn(),
    create: (...args: unknown[]) => mockCreateUser(...args),
    update: (...args: unknown[]) => mockUpdateUser(...args),
    deactivate: (...args: unknown[]) => mockDeactivateUser(...args),
  },
  areasApi: { list: (...args: unknown[]) => mockAreasList(...args) },
  governorsApi: { list: (...args: unknown[]) => mockGovernorsList(...args) },
  bacentasApi: { list: (...args: unknown[]) => mockBacentasList(...args) },
  ApiError: class ApiError extends Error {
    status: number;
    constructor(status: number, message: string) {
      super(message);
      this.status = status;
    }
  },
}));

const { ApiError } = jest.requireMock('@/lib/api-client');

/* Static import after mocks are hoisted */
import UserManagementPage from '../app/(admin)/admin/users/page';

/* ------------------------------------------------------------------ */
/*  Fixtures                                                           */
/* ------------------------------------------------------------------ */

function makeUser(overrides: Record<string, unknown> = {}) {
  return {
    id: 'user-1',
    email: 'leader@flc.org',
    phone: '+237600000001',
    isActive: true,
    mustChangePassword: false,
    createdAt: '2025-06-15T10:00:00.000Z',
    createdById: 'u1',
    role: { id: 'r1', name: 'LEADER' },
    governor: null,
    area: null,
    bacenta: { id: 'b1', name: 'Hope Bacenta', governorId: 'g1' },
    ...overrides,
  };
}

/* ------------------------------------------------------------------ */
/*  Tests                                                              */
/* ------------------------------------------------------------------ */

describe('User Management page', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAreasList.mockResolvedValue([]);
    mockGovernorsList.mockResolvedValue([]);
    mockBacentasList.mockResolvedValue([]);
    mockCreateUser.mockResolvedValue({
      user: { id: 'new-user', email: 'provisioned@example.test', phone: null, role: 'LEADER' },
      temporaryPassword: 'Synthetic-Temporary-Password!',
    });
    mockUpdateUser.mockResolvedValue(makeUser({ email: 'updated@flc.org' }));
    mockDeactivateUser.mockResolvedValue({ success: true });
    jest.useFakeTimers({ advanceTimers: true });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  /* ---- Loading state ---- */
  it('shows loading state while fetching users', () => {
    mockListUsers.mockReturnValue(new Promise(() => {})); // never resolves
    render(<UserManagementPage />);
    expect(screen.getByText('Loading users...')).toBeInTheDocument();
  });

  /* ---- Error state ---- */
  it('shows error state when API call fails', async () => {
    mockListUsers.mockRejectedValue(new ApiError(500, 'Internal server error'));
    render(<UserManagementPage />);

    await waitFor(() => {
      expect(screen.getByText('Failed to load users')).toBeInTheDocument();
    });
    expect(screen.getByText('Internal server error')).toBeInTheDocument();
    expect(screen.getByText('Try again')).toBeInTheDocument();
  });

  /* ---- Empty state (no filters) ---- */
  it('shows empty state when no users exist', async () => {
    mockListUsers.mockResolvedValue([]);
    render(<UserManagementPage />);

    await waitFor(() => {
      expect(screen.getByText('No users found')).toBeInTheDocument();
    });
    expect(screen.getByText('There are no user accounts in the system yet.')).toBeInTheDocument();
  });

  /* ---- No-results state (with filters) ---- */
  it('shows no-results state when filters produce no matches', async () => {
    // First render fetches all users
    mockListUsers.mockResolvedValue([makeUser()]);
    render(<UserManagementPage />);

    await waitFor(() => {
      expect(screen.getByText('leader@flc.org')).toBeInTheDocument();
    });

    // Change role filter — returns empty
    mockListUsers.mockResolvedValue([]);
    const roleSelect = screen.getByLabelText('Role');
    await userEvent.selectOptions(roleSelect, 'OVERSEER');

    // Advance past debounce
    jest.advanceTimersByTime(350);

    await waitFor(() => {
      expect(screen.getByText('No matching users')).toBeInTheDocument();
    });
    expect(screen.getByText('No users match the current search or filters.')).toBeInTheDocument();
  });

  /* ---- Table rendering ---- */
  it('renders user table with all expected columns', async () => {
    const users = [
      makeUser({ id: 'u1', email: 'admin@flc.org', phone: '+237600000000', role: { id: 'r0', name: 'SUPER_ADMIN' }, isActive: true, bacenta: null }),
      makeUser({ id: 'u2', email: 'leader@flc.org', phone: '+237600000001', role: { id: 'r1', name: 'LEADER' }, isActive: true }),
      makeUser({ id: 'u3', email: 'inactive@flc.org', phone: null, role: { id: 'r2', name: 'GOVERNOR' }, isActive: false, bacenta: null, governor: { id: 'g1', displayName: 'Gov John', areaId: 'a1' } }),
    ];
    mockListUsers.mockResolvedValue(users);
    render(<UserManagementPage />);

    await waitFor(() => {
      expect(screen.getByText('admin@flc.org')).toBeInTheDocument();
    });

    // Check all users appear
    expect(screen.getByText('leader@flc.org')).toBeInTheDocument();
    expect(screen.getByText('inactive@flc.org')).toBeInTheDocument();

    // Check role badges (in table, not mobile inline)
    const superAdminBadges = screen.getAllByText('Super Admin');
    expect(superAdminBadges.length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Leader').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Governor').length).toBeGreaterThanOrEqual(1);

    // Check status badges
    const activeBadges = screen.getAllByText('Active');
    const inactiveBadges = screen.getAllByText('Inactive');
    expect(activeBadges.length).toBeGreaterThanOrEqual(2);
    expect(inactiveBadges.length).toBeGreaterThanOrEqual(1);

    // Check organizational assignments
    expect(screen.getByText('Hope Bacenta')).toBeInTheDocument();
    expect(screen.getByText('Gov John')).toBeInTheDocument();

    // Check result count
    expect(screen.getByText('3 users')).toBeInTheDocument();
  });

  /* ---- Search triggers re-fetch with debounce ---- */
  it('debounces search and passes search parameter to API', async () => {
    mockListUsers.mockResolvedValue([makeUser()]);
    render(<UserManagementPage />);

    await waitFor(() => {
      expect(mockListUsers).toHaveBeenCalledTimes(1);
    });

    // Initial call with no filters
    expect(mockListUsers).toHaveBeenCalledWith('test-token', {});

    // Type a search term
    mockListUsers.mockResolvedValue([]);
    const searchInput = screen.getByPlaceholderText('Search by email, phone, or name...');
    await userEvent.type(searchInput, 'john');

    // Should not have called API yet (debounce)
    expect(mockListUsers).toHaveBeenCalledTimes(1);

    // Advance timers past debounce
    jest.advanceTimersByTime(350);

    await waitFor(() => {
      expect(mockListUsers).toHaveBeenCalledWith('test-token', { search: 'john' });
    });
  });

  /* ---- Role filter ---- */
  it('passes roleName filter to API when role is selected', async () => {
    mockListUsers.mockResolvedValue([makeUser()]);
    render(<UserManagementPage />);

    await waitFor(() => {
      expect(mockListUsers).toHaveBeenCalledTimes(1);
    });

    mockListUsers.mockResolvedValue([makeUser({ role: { id: 'r1', name: 'GOVERNOR' } })]);
    const roleSelect = screen.getByLabelText('Role');
    await userEvent.selectOptions(roleSelect, 'GOVERNOR');

    jest.advanceTimersByTime(350);

    await waitFor(() => {
      expect(mockListUsers).toHaveBeenCalledWith('test-token', { roleName: 'GOVERNOR' });
    });
  });

  /* ---- Status filter ---- */
  it('passes isActive filter to API when status is selected', async () => {
    mockListUsers.mockResolvedValue([makeUser()]);
    render(<UserManagementPage />);

    await waitFor(() => {
      expect(mockListUsers).toHaveBeenCalledTimes(1);
    });

    mockListUsers.mockResolvedValue([makeUser({ isActive: false })]);
    const statusSelect = screen.getByLabelText('Status');
    await userEvent.selectOptions(statusSelect, 'false');

    jest.advanceTimersByTime(350);

    await waitFor(() => {
      expect(mockListUsers).toHaveBeenCalledWith('test-token', { isActive: false });
    });
  });

  /* ---- 200-result cap notice ---- */
  it('shows cap notice when exactly 200 results are returned', async () => {
    const twoHundredUsers = Array.from({ length: 200 }, (_, i) =>
      makeUser({ id: `u-${i}`, email: `user${i}@flc.org` }),
    );
    mockListUsers.mockResolvedValue(twoHundredUsers);
    render(<UserManagementPage />);

    await waitFor(() => {
      expect(screen.getByText('200 users')).toBeInTheDocument();
    });

    expect(screen.getByText('Showing the first 200 results. Use search or filters to narrow down the list.')).toBeInTheDocument();
  });

  it('does not show cap notice when fewer than 200 results are returned', async () => {
    mockListUsers.mockResolvedValue([makeUser()]);
    render(<UserManagementPage />);

    await waitFor(() => {
      expect(screen.getByText('1 user')).toBeInTheDocument();
    });

    expect(screen.queryByText(/Showing the first 200/)).not.toBeInTheDocument();
  });

  /* ---- Clear filters button ---- */
  it('clears all filters when Clear button is clicked', async () => {
    mockListUsers.mockResolvedValue([makeUser()]);
    render(<UserManagementPage />);

    await waitFor(() => {
      expect(screen.getByText('leader@flc.org')).toBeInTheDocument();
    });

    // Apply a role filter
    const roleSelect = screen.getByLabelText('Role');
    await userEvent.selectOptions(roleSelect, 'LEADER');

    jest.advanceTimersByTime(350);

    await waitFor(() => {
      expect(screen.getByText('Clear')).toBeInTheDocument();
    });

    // Click clear
    mockListUsers.mockResolvedValue([makeUser()]);
    await userEvent.click(screen.getByText('Clear'));

    jest.advanceTimersByTime(350);

    await waitFor(() => {
      expect(mockListUsers).toHaveBeenLastCalledWith('test-token', {});
    });
  });

  /* ---- Page header ---- */
  it('renders the page heading', async () => {
    mockListUsers.mockResolvedValue([]);
    render(<UserManagementPage />);

    expect(screen.getByText('User Management')).toBeInTheDocument();
  });

  /* ---- Retry after error ---- */
  it('retries fetch when Try again is clicked', async () => {
    mockListUsers.mockRejectedValueOnce(new ApiError(500, 'Server error'));
    render(<UserManagementPage />);

    await waitFor(() => {
      expect(screen.getByText('Failed to load users')).toBeInTheDocument();
    });

    // Retry
    mockListUsers.mockResolvedValue([makeUser()]);
    await userEvent.click(screen.getByText('Try again'));

    await waitFor(() => {
      expect(screen.getByText('leader@flc.org')).toBeInTheDocument();
    });
  });

  it('provisions a Super Admin and displays its temporary credential once', async () => {
    jest.useRealTimers();
    mockListUsers.mockResolvedValue([makeUser()]);
    render(<UserManagementPage />);
    await waitFor(() => expect(screen.getByText('leader@flc.org')).toBeInTheDocument());

    await userEvent.click(screen.getByRole('button', { name: 'Provision account' }));
    await userEvent.type(screen.getByPlaceholderText('account@example.test'), 'provisioned@example.test');
    const roleComboboxes = screen.getAllByRole('combobox', { name: 'Role' });
    const provisionRoleSelect = roleComboboxes.find((element) =>
      (element as HTMLSelectElement).options[0]?.value === 'SUPER_ADMIN',
    ) as HTMLSelectElement;
    await userEvent.selectOptions(provisionRoleSelect, 'SUPER_ADMIN');
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));

    await waitFor(() => expect(mockCreateUser).toHaveBeenCalledWith('test-token', {
      email: 'provisioned@example.test',
      roleName: 'SUPER_ADMIN',
    }));
    expect(screen.getByText(/Temporary password:/)).toBeInTheDocument();
  });

  it('deactivates an active account after confirmation', async () => {
    jest.useRealTimers();
    mockListUsers.mockResolvedValue([makeUser()]);
    render(<UserManagementPage />);
    await waitFor(() => expect(screen.getByText('leader@flc.org')).toBeInTheDocument());

    await userEvent.click(screen.getByRole('button', { name: 'Deactivate' }));
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));

    await waitFor(() => expect(mockDeactivateUser).toHaveBeenCalledWith('test-token', 'user-1'));
    expect(screen.getByText('Account deactivated and existing sessions revoked.')).toBeInTheDocument();
  });

  it('edits account contact details and refreshes the account list', async () => {
    jest.useRealTimers();
    mockListUsers.mockResolvedValue([makeUser()]);
    render(<UserManagementPage />);
    await waitFor(() => expect(screen.getByText('leader@flc.org')).toBeInTheDocument());

    await userEvent.click(screen.getByRole('button', { name: /Edit/ }));
    expect(screen.getByText('Role and organizational assignment are unchanged.')).toBeInTheDocument();
    const emailInput = screen.getByLabelText('Email', { selector: 'input' });
    await userEvent.clear(emailInput);
    await userEvent.type(emailInput, 'updated@flc.org');
    await userEvent.click(screen.getByRole('button', { name: 'Save account' }));

    await waitFor(() => expect(mockUpdateUser).toHaveBeenCalledWith('test-token', 'user-1', {
      email: 'updated@flc.org', phone: '+237600000001',
    }));
    expect(await screen.findByText('Account details updated.')).toBeInTheDocument();
    expect(mockListUsers).toHaveBeenCalledTimes(2);
  });

  it('validates that at least one contact remains before submitting an account edit', async () => {
    jest.useRealTimers();
    mockListUsers.mockResolvedValue([makeUser()]);
    render(<UserManagementPage />);
    await waitFor(() => expect(screen.getByText('leader@flc.org')).toBeInTheDocument());

    await userEvent.click(screen.getByRole('button', { name: /Edit/ }));
    await userEvent.clear(screen.getByLabelText('Email', { selector: 'input' }));
    await userEvent.clear(screen.getByLabelText('Phone', { selector: 'input' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save account' }));

    expect(screen.getByRole('alert')).toHaveTextContent('Provide an email or phone number.');
    expect(mockUpdateUser).not.toHaveBeenCalled();
  });

  it('shows duplicate-account API errors in the edit form', async () => {
    jest.useRealTimers();
    mockListUsers.mockResolvedValue([makeUser()]);
    mockUpdateUser.mockRejectedValue(new ApiError(409, 'A user with this email or phone number already exists.'));
    render(<UserManagementPage />);
    await waitFor(() => expect(screen.getByText('leader@flc.org')).toBeInTheDocument());

    await userEvent.click(screen.getByRole('button', { name: /Edit/ }));
    const emailInput = screen.getByLabelText('Email', { selector: 'input' });
    await userEvent.clear(emailInput);
    await userEvent.type(emailInput, 'taken@flc.org');
    await userEvent.click(screen.getByRole('button', { name: 'Save account' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('A user with this email or phone number already exists.');
  });
});

/* ------------------------------------------------------------------ */
/*  API query construction tests                                       */
/* ------------------------------------------------------------------ */
describe('usersApi.list query construction', () => {
  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('builds URL with no params when filters are empty', async () => {
    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve([]),
    });

    // Import the real usersApi (not the mock)
    const { usersApi: realUsersApi } = jest.requireActual('@/lib/api-client');
    await realUsersApi.list('tok123');

    const url = (globalThis.fetch as jest.Mock).mock.calls[0][0] as string;
    expect(url).toMatch(/\/users$/);
    expect(url).not.toContain('?');
  });

  it('builds URL with search, roleName, and isActive params', async () => {
    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve([]),
    });

    const { usersApi: realUsersApi } = jest.requireActual('@/lib/api-client');
    await realUsersApi.list('tok123', { search: 'john', roleName: 'GOVERNOR', isActive: true });

    const url = (globalThis.fetch as jest.Mock).mock.calls[0][0] as string;
    expect(url).toContain('search=john');
    expect(url).toContain('roleName=GOVERNOR');
    expect(url).toContain('isActive=true');
  });

  it('omits undefined and empty filter values', async () => {
    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve([]),
    });

    const { usersApi: realUsersApi } = jest.requireActual('@/lib/api-client');
    await realUsersApi.list('tok123', { search: '', roleName: undefined });

    const url = (globalThis.fetch as jest.Mock).mock.calls[0][0] as string;
    expect(url).not.toContain('search');
    expect(url).not.toContain('roleName');
  });

  it('sends Authorization header with bearer token', async () => {
    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve([]),
    });

    const { usersApi: realUsersApi } = jest.requireActual('@/lib/api-client');
    await realUsersApi.list('my-secret-token');

    const init = (globalThis.fetch as jest.Mock).mock.calls[0][1];
    expect(init.headers.Authorization).toBe('Bearer my-secret-token');
  });
});
