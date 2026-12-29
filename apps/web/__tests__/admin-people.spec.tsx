import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const mockAdminDirectory = jest.fn();
const mockFirstTimerSummary = jest.fn();
const mockCreatePerson = jest.fn();
const mockExportDirectory = jest.fn();
const mockListAreas = jest.fn();
const mockListGovernors = jest.fn();
const mockListBacentas = jest.fn();
const mockListAssignees = jest.fn();
const mockCreateFollowUp = jest.fn();

jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ href, children, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) =>
    <a href={href} {...props}>{children}</a>,
}));

jest.mock('@/lib/auth-context', () => ({
  useAuth: () => ({
    accessToken: 'test-token',
    profile: { userId: 'admin-1', permissions: ['person:manage'], roleName: 'SUPER_ADMIN' },
  }),
}));

jest.mock('@/lib/api-client', () => ({
  ...jest.requireActual('@/lib/api-client'),
  peopleApi: {
    adminDirectory: (...args: unknown[]) => mockAdminDirectory(...args),
    firstTimerSummary: (...args: unknown[]) => mockFirstTimerSummary(...args),
    create: (...args: unknown[]) => mockCreatePerson(...args),
    exportDirectory: (...args: unknown[]) => mockExportDirectory(...args),
  },
  areasApi: { list: (...args: unknown[]) => mockListAreas(...args) },
  governorsApi: { list: (...args: unknown[]) => mockListGovernors(...args) },
  bacentasApi: { list: (...args: unknown[]) => mockListBacentas(...args) },
  followUpApi: {
    listAssignees: (...args: unknown[]) => mockListAssignees(...args),
    create: (...args: unknown[]) => mockCreateFollowUp(...args),
  },
}));

import { AdminPeopleDirectory } from '@/components/admin/AdminPeopleDirectory';

const person = {
  id: 'person-1',
  stfCode: 'STF-00001',
  fullName: 'A Member',
  phone: '+123456789',
  isFirstTimer: true,
  bacentaId: 'bac-1',
  createdAt: '2025-01-03T00:00:00.000Z',
  bacenta: {
    id: 'bac-1',
    name: 'Hope Bacenta',
    governor: {
      id: 'gov-1',
      displayName: 'Governor One',
      area: { id: 'area-1', name: 'North Area' },
      service: { id: 'service-1', name: 'Sunday Service' },
    },
  },
  attendance: [],
  followUps: [],
};

function directory(items = [person]) {
  return { items, total: items.length, page: 1, pageSize: 20, totalPages: 1 };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockAdminDirectory.mockResolvedValue(directory());
  mockFirstTimerSummary.mockResolvedValue({
    total: 4, registeredInRange: 2, withOutstandingFollowUps: 1, withCompletedFollowUps: 3,
  });
  mockCreatePerson.mockResolvedValue({ ...person, fullName: 'New Member', stfCode: 'STF-00002' });
  mockListAreas.mockResolvedValue([{ id: 'area-1', name: 'North Area' }]);
  mockListGovernors.mockResolvedValue([{ id: 'gov-1', displayName: 'Governor One', areaId: 'area-1', serviceId: 'service-1' }]);
  mockListBacentas.mockResolvedValue([{
    id: 'bac-1', name: 'Hope Bacenta', governorId: 'gov-1',
    governor: { id: 'gov-1', displayName: 'Governor One', area: { id: 'area-1', name: 'North Area' }, service: { id: 'service-1', name: 'Sunday Service' } },
  }]);
  mockListAssignees.mockResolvedValue([{ id: 'leader-1', email: 'leader@example.local', phone: null, role: 'LEADER' }]);
  mockCreateFollowUp.mockResolvedValue({ id: 'follow-up-1' });
});

jest.setTimeout(15000);

describe('Super Admin people pages', () => {
  it('loads the Members directory and creates a member using the existing API', async () => {
    const user = userEvent.setup();
    render(<AdminPeopleDirectory />);

    expect(await screen.findByText('A Member')).toBeInTheDocument();
    expect(screen.getAllByText('North Area').length).toBeGreaterThan(0);
    expect(mockAdminDirectory).toHaveBeenCalledWith('test-token', expect.objectContaining({ page: 1, pageSize: 20, sort: 'NEWEST' }));

    await user.click(screen.getByRole('button', { name: 'Add Member' }));
    const form = within(screen.getByRole('dialog'));
    await user.type(form.getByLabelText('Full name'), 'New Member');
    await user.type(form.getByLabelText('Phone number (optional)'), '+10000001');
    await form.findByRole('option', { name: /Hope Bacenta/ });
    await user.selectOptions(form.getByLabelText('Bacenta'), 'bac-1');
    await user.click(form.getByRole('checkbox', { name: 'This person is a First Timer' }));
    await user.click(form.getByRole('button', { name: 'Save Member' }));

    await waitFor(() => {
      expect(mockCreatePerson).toHaveBeenCalledWith('test-token', {
        fullName: 'New Member', phone: '+10000001', isFirstTimer: true, bacentaId: 'bac-1',
      });
    });
    expect(await screen.findByText(/STF-00002/)).toBeInTheDocument();
  });

  it('filters Bacenta options by Governor, clears an invalid Bacenta, and restores scoped options when Governor is cleared', async () => {
    const user = userEvent.setup();
    mockListGovernors.mockResolvedValue([
      { id: 'gov-1', displayName: 'Governor One', areaId: 'area-1', serviceId: 'service-1' },
      { id: 'gov-2', displayName: 'Governor Two', areaId: 'area-1', serviceId: 'service-1' },
    ]);
    mockListBacentas.mockResolvedValue([
      { id: 'bac-1', name: 'Hope Bacenta', governorId: 'gov-1', governor: { id: 'gov-1', displayName: 'Governor One' } },
      { id: 'bac-2', name: 'Peace Bacenta', governorId: 'gov-2', governor: { id: 'gov-2', displayName: 'Governor Two' } },
    ]);
    render(<AdminPeopleDirectory />);
    await screen.findByText('A Member');
    const governor = screen.getByLabelText('Governor');
    const bacenta = screen.getByLabelText('Bacenta');

    await user.selectOptions(governor, 'gov-1');
    await waitFor(() => expect(mockAdminDirectory).toHaveBeenLastCalledWith('test-token', expect.objectContaining({ governorId: 'gov-1', bacentaId: undefined })));
    expect(within(bacenta).getByRole('option', { name: /Hope Bacenta/ })).toBeInTheDocument();
    expect(within(bacenta).queryByRole('option', { name: /Peace Bacenta/ })).not.toBeInTheDocument();

    await user.selectOptions(bacenta, 'bac-1');
    await waitFor(() => expect(mockAdminDirectory).toHaveBeenLastCalledWith('test-token', expect.objectContaining({ governorId: 'gov-1', bacentaId: 'bac-1' })));
    await user.selectOptions(governor, 'gov-2');

    expect(bacenta).toHaveValue('');
    expect(within(bacenta).getByRole('option', { name: /Peace Bacenta/ })).toBeInTheDocument();
    expect(within(bacenta).queryByRole('option', { name: /Hope Bacenta/ })).not.toBeInTheDocument();
    await waitFor(() => expect(mockAdminDirectory).toHaveBeenLastCalledWith('test-token', expect.objectContaining({ governorId: 'gov-2', bacentaId: undefined })));

    await user.selectOptions(governor, '');
    expect(within(bacenta).getByRole('option', { name: /Hope Bacenta/ })).toBeInTheDocument();
    expect(within(bacenta).getByRole('option', { name: /Peace Bacenta/ })).toBeInTheDocument();
    await waitFor(() => expect(mockAdminDirectory).toHaveBeenLastCalledWith('test-token', expect.objectContaining({ governorId: undefined, bacentaId: undefined })));
  });

  it('shows loading and hides prior members immediately while refreshing changed filters', async () => {
    const user = userEvent.setup();
    let resolveNext!: (value: ReturnType<typeof directory>) => void;
    mockListGovernors.mockResolvedValue([
      { id: 'gov-1', displayName: 'Governor One', areaId: 'area-1', serviceId: 'service-1' },
    ]);
    mockListBacentas.mockResolvedValue([{ id: 'bac-1', name: 'Hope Bacenta', governorId: 'gov-1' }]);
    mockAdminDirectory
      .mockResolvedValueOnce(directory())
      .mockImplementationOnce(() => new Promise((resolve) => { resolveNext = resolve; }));
    render(<AdminPeopleDirectory />);
    expect(await screen.findByText('A Member')).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Governor'), 'gov-1');

    expect(await screen.findByText('Loading members…')).toBeInTheDocument();
    expect(screen.queryByText('A Member')).not.toBeInTheDocument();
    resolveNext(directory([{ ...person, id: 'person-2', fullName: 'Filtered Member' }]));
    expect(await screen.findByText('Filtered Member')).toBeInTheDocument();
    expect(screen.queryByText('A Member')).not.toBeInTheDocument();
  });

  it('loads First Timer metrics and creates a follow-up with the selected eligible assignee', async () => {
    const user = userEvent.setup();
    mockFirstTimerSummary
      .mockResolvedValueOnce({ total: 4, registeredInRange: 2, withOutstandingFollowUps: 0, withCompletedFollowUps: 3 })
      .mockResolvedValueOnce({ total: 4, registeredInRange: 2, withOutstandingFollowUps: 1, withCompletedFollowUps: 3 });
    render(<AdminPeopleDirectory firstTimersOnly />);

    expect(await screen.findByText('A Member')).toBeInTheDocument();
    expect(screen.getByText('Total First Timers')).toBeInTheDocument();
    expect(screen.getByText('With outstanding follow-ups')).toBeInTheDocument();
    const outstandingMetric = screen.getByText('With outstanding follow-ups').parentElement;
    expect(within(outstandingMetric!).getByText('0')).toBeInTheDocument();
    expect(mockFirstTimerSummary).toHaveBeenCalledWith('test-token', expect.objectContaining({ dateFrom: expect.any(String), dateTo: expect.any(String) }));

    await user.click(screen.getByRole('button', { name: 'Follow up' }));
    await screen.findByRole('dialog');
    await user.selectOptions(screen.getByLabelText('Follow-up type'), 'WHATSAPP');
    await screen.findByRole('option', { name: /leader@example.local/ });
    await user.selectOptions(screen.getByLabelText('Assign to'), 'leader-1');
    await user.type(screen.getByLabelText('Note (optional)'), 'Welcome check-in');
    await user.click(screen.getByRole('button', { name: 'Create Follow-up' }));

    await waitFor(() => {
      expect(mockCreateFollowUp).toHaveBeenCalledWith('test-token', {
        personId: 'person-1', type: 'WHATSAPP', note: 'Welcome check-in', assignedToId: 'leader-1',
      });
    });
    expect(await screen.findByText(/Follow-up created for A Member/)).toBeInTheDocument();
    await waitFor(() => {
      expect(mockFirstTimerSummary).toHaveBeenCalledTimes(2);
      expect(within(outstandingMetric!).getByText('1')).toBeInTheDocument();
    });
  });
});
