import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

/* ------------------------------------------------------------------ */
/*  Mocks                                                              */
/* ------------------------------------------------------------------ */

const mockPush = jest.fn();
const mockReplace = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace }),
  usePathname: () => '/admin/organization',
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

/* Default empty responses — individual tests override via mockImplementation */
const mockAreasList = jest.fn().mockResolvedValue([]);
const mockAreasCreate = jest.fn().mockResolvedValue({ id: 'new-area', name: 'New Area' });
const mockServicesList = jest.fn().mockResolvedValue([]);
const mockServicesCreate = jest.fn().mockResolvedValue({ id: 'new-svc', name: 'New Service' });
const mockGovernorsList = jest.fn().mockResolvedValue([]);
const mockGovernorsCreate = jest.fn().mockResolvedValue({ id: 'new-gov', displayName: 'New Governor' });
const mockGovernorsUpdate = jest.fn().mockResolvedValue({ id: 'gov-1', displayName: 'Updated Governor' });
const mockGovernorsDeactivate = jest.fn().mockResolvedValue({ id: 'gov-1', isActive: false });
const mockBacentasList = jest.fn().mockResolvedValue([]);
const mockBacentasCreate = jest.fn().mockResolvedValue({ id: 'new-bac', name: 'New Bacenta' });

jest.mock('@/lib/api-client', () => ({
  areasApi: { list: (...a: unknown[]) => mockAreasList(...a), create: (...a: unknown[]) => mockAreasCreate(...a) },
  servicesApi: { list: (...a: unknown[]) => mockServicesList(...a), create: (...a: unknown[]) => mockServicesCreate(...a) },
  governorsApi: {
    list: (...a: unknown[]) => mockGovernorsList(...a),
    create: (...a: unknown[]) => mockGovernorsCreate(...a),
    update: (...a: unknown[]) => mockGovernorsUpdate(...a),
    deactivate: (...a: unknown[]) => mockGovernorsDeactivate(...a),
  },
  bacentasApi: { list: (...a: unknown[]) => mockBacentasList(...a), create: (...a: unknown[]) => mockBacentasCreate(...a) },
  ApiError: class ApiError extends Error {},
}));

import OrganizationPage from '@/app/(admin)/admin/organization/page';

/* ------------------------------------------------------------------ */
/*  Test data                                                          */
/* ------------------------------------------------------------------ */

const AREAS = [
  { id: 'area-1', name: 'Accra West' },
  { id: 'area-2', name: 'Accra East' },
];

const SERVICES = [
  { id: 'svc-1', name: 'Sunday Worship' },
  { id: 'svc-2', name: 'Midweek Service' },
];

const GOVERNORS = [
  { id: 'gov-1', displayName: 'Elder James', areaId: 'area-1', serviceId: 'svc-1', area: { id: 'area-1', name: 'Accra West' }, service: { id: 'svc-1', name: 'Sunday Worship' } },
];

const BACENTAS = [
  { id: 'bac-1', name: 'Bacenta Alpha', governorId: 'gov-1', governor: { id: 'gov-1', displayName: 'Elder James' } },
];

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

/** Wait for the page to finish loading (loading spinner disappears). */
async function waitForLoaded() {
  await waitFor(() => {
    expect(screen.queryByText('Loading organization data...')).not.toBeInTheDocument();
  });
}

function renderPage() {
  return render(<OrganizationPage />);
}

beforeEach(() => {
  jest.clearAllMocks();
  mockAreasList.mockResolvedValue([]);
  mockServicesList.mockResolvedValue([]);
  mockGovernorsList.mockResolvedValue([]);
  mockGovernorsUpdate.mockResolvedValue({ id: 'gov-1', displayName: 'Updated Governor' });
  mockGovernorsDeactivate.mockResolvedValue({ id: 'gov-1', isActive: false });
  mockBacentasList.mockResolvedValue([]);
});

/* ------------------------------------------------------------------ */
/*  Tests                                                              */
/* ------------------------------------------------------------------ */

describe('Organization Structure page', () => {
  it('renders the page heading and summary cards after loading', async () => {
    renderPage();
    await waitForLoaded();
    expect(screen.getByText('Organization Structure')).toBeInTheDocument();
    // Each label appears in both the summary card and the tab bar
    expect(screen.getAllByText('Areas').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Services').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Governors').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Bacentas').length).toBeGreaterThanOrEqual(1);
  });

  it('shows loading state while fetching data', () => {
    // Make the API calls never resolve during this test
    mockAreasList.mockReturnValue(new Promise(() => {}));
    renderPage();
    expect(screen.getByText('Loading organization data...')).toBeInTheDocument();
  });

  it('shows error state when API fails', async () => {
    mockAreasList.mockRejectedValue(new Error('Network error'));
    renderPage();
    await waitFor(() => {
      expect(screen.getByText('Failed to load organization data')).toBeInTheDocument();
    });
    expect(screen.getByText('Try again')).toBeInTheDocument();
  });

  it('displays areas when data is loaded', async () => {
    mockAreasList.mockResolvedValue(AREAS);
    renderPage();
    await waitForLoaded();
    expect(screen.getByText('Accra West')).toBeInTheDocument();
    expect(screen.getByText('Accra East')).toBeInTheDocument();
  });

  it('shows empty state when no areas exist', async () => {
    renderPage();
    await waitForLoaded();
    expect(screen.getByText('No areas')).toBeInTheDocument();
  });

  it('switches to Services tab and displays services', async () => {
    mockServicesList.mockResolvedValue(SERVICES);
    renderPage();
    await waitForLoaded();

    // Click the Services tab button (in the tab bar)
    const serviceTabs = screen.getAllByText('Services');
    const tabBtn = serviceTabs.find((el) => el.closest('button'))?.closest('button');
    await userEvent.click(tabBtn!);

    expect(screen.getByText('Sunday Worship')).toBeInTheDocument();
    expect(screen.getByText('Midweek Service')).toBeInTheDocument();
  });

  it('switches to Governors tab and displays governors', async () => {
    mockGovernorsList.mockResolvedValue(GOVERNORS);
    mockAreasList.mockResolvedValue(AREAS);
    mockServicesList.mockResolvedValue(SERVICES);
    renderPage();
    await waitForLoaded();

    const govTabs = screen.getAllByText('Governors');
    const tabBtn = govTabs.find((el) => el.closest('button'))?.closest('button');
    await userEvent.click(tabBtn!);

    expect(screen.getByText('Elder James')).toBeInTheDocument();
  });

  it('renames and reassigns a Governor through the guarded admin workflow', async () => {
    const user = userEvent.setup();
    mockGovernorsList.mockResolvedValue(GOVERNORS);
    mockAreasList.mockResolvedValue(AREAS);
    mockServicesList.mockResolvedValue(SERVICES);
    renderPage();
    await waitForLoaded();
    await user.click(screen.getAllByText('Governors').find((el) => el.closest('button'))!.closest('button')!);
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.clear(screen.getByRole('textbox', { name: 'Governor name' }));
    await user.type(screen.getByRole('textbox', { name: 'Governor name' }), 'Elder Joseph');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Governor Area' }), 'area-2');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(mockGovernorsUpdate).toHaveBeenCalledWith(mockAccessToken, 'gov-1', {
      displayName: 'Elder Joseph', areaId: 'area-2', serviceId: 'svc-1',
    }));
  }, 20000);

  it('blocks deactivation while active dependencies remain', async () => {
    const user = userEvent.setup();
    mockGovernorsList.mockResolvedValue([{ ...GOVERNORS[0], _count: { bacentas: 1, users: 0 } }]);
    mockAreasList.mockResolvedValue(AREAS);
    mockServicesList.mockResolvedValue(SERVICES);
    renderPage();
    await waitForLoaded();
    await user.click(screen.getAllByText('Governors').find((el) => el.closest('button'))!.closest('button')!);
    expect(screen.getByRole('button', { name: 'Deactivate' })).toBeDisabled();
    expect(screen.getByText(/blocked by 1 active Bacenta/)).toBeInTheDocument();
    expect(mockGovernorsDeactivate).not.toHaveBeenCalled();
  });

  it('confirms deactivation when active Governor dependencies are absent', async () => {
    const user = userEvent.setup();
    mockGovernorsList.mockResolvedValue([{ ...GOVERNORS[0], _count: { bacentas: 0, users: 0 } }]);
    mockAreasList.mockResolvedValue(AREAS);
    mockServicesList.mockResolvedValue(SERVICES);
    renderPage();
    await waitForLoaded();
    await user.click(screen.getAllByText('Governors').find((el) => el.closest('button'))!.closest('button')!);
    await user.click(screen.getByRole('button', { name: 'Deactivate' }));
    expect(screen.getByText(/inactive historical links remain available/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Confirm deactivate' }));
    await waitFor(() => expect(mockGovernorsDeactivate).toHaveBeenCalledWith(mockAccessToken, 'gov-1'));
  }, 20000);

  it('switches to Bacentas tab and displays bacentas', async () => {
    mockBacentasList.mockResolvedValue(BACENTAS);
    mockGovernorsList.mockResolvedValue(GOVERNORS);
    renderPage();
    await waitForLoaded();

    const bacTabs = screen.getAllByText('Bacentas');
    const tabBtn = bacTabs.find((el) => el.closest('button'))?.closest('button');
    await userEvent.click(tabBtn!);

    expect(screen.getByText('Bacenta Alpha')).toBeInTheDocument();
  });

  it('creates a new area via the form', async () => {
    const user = userEvent.setup();
    renderPage();
    await waitForLoaded();

    await user.type(screen.getByLabelText('Area name'), 'Kumasi North');
    await user.click(screen.getByText('Add Area'));

    await waitFor(() => {
      expect(mockAreasCreate).toHaveBeenCalledWith(mockAccessToken, { name: 'Kumasi North' });
    });
  });

  it('creates a new service via the form', async () => {
    const user = userEvent.setup();
    renderPage();
    await waitForLoaded();

    // Switch to Services tab
    const serviceTabs = screen.getAllByText('Services');
    const tabBtn = serviceTabs.find((el) => el.closest('button'))?.closest('button');
    await user.click(tabBtn!);

    await user.type(screen.getByLabelText('Service name'), 'Friday Revival');
    await user.click(screen.getByText('Add Service'));

    await waitFor(() => {
      expect(mockServicesCreate).toHaveBeenCalledWith(mockAccessToken, { name: 'Friday Revival' });
    });
  });

  it('shows summary counts in the summary cards', async () => {
    mockAreasList.mockResolvedValue(AREAS);
    mockServicesList.mockResolvedValue(SERVICES);
    mockGovernorsList.mockResolvedValue(GOVERNORS);
    mockBacentasList.mockResolvedValue(BACENTAS);
    renderPage();
    await waitForLoaded();

    // 2 areas, 2 services — both show "2"
    const twos = screen.getAllByText('2');
    expect(twos.length).toBe(2); // areas + services

    // 1 governor, 1 bacenta — both show "1"
    const ones = screen.getAllByText('1');
    expect(ones.length).toBeGreaterThanOrEqual(2);
  });

  it('refetches data after creating an area', async () => {
    const user = userEvent.setup();
    renderPage();
    await waitForLoaded();

    // Initial fetch = 1 call per API
    expect(mockAreasList).toHaveBeenCalledTimes(1);

    await user.type(screen.getByLabelText('Area name'), 'Test Area');
    await user.click(screen.getByText('Add Area'));

    // After creation, fetchAll is called again
    await waitFor(() => {
      expect(mockAreasList).toHaveBeenCalledTimes(2);
    });
  });
});
