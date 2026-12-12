import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const mockLeadershipDirectory = jest.fn();
const mockCreateUser = jest.fn();
const mockDeactivateUser = jest.fn();
const mockListAreas = jest.fn();
const mockListServices = jest.fn();
const mockListGovernors = jest.fn();
const mockListBacentas = jest.fn();

jest.mock('@/lib/auth-context', () => ({
  useAuth: () => ({
    accessToken: 'test-token',
    profile: { userId: 'admin-1', permissions: ['user:view:all', 'user:create', 'user:deactivate'], roleName: 'SUPER_ADMIN' },
  }),
}));

jest.mock('@/lib/api-client', () => ({
  ...jest.requireActual('@/lib/api-client'),
  usersApi: {
    leadershipDirectory: (...args: unknown[]) => mockLeadershipDirectory(...args),
    create: (...args: unknown[]) => mockCreateUser(...args),
    deactivate: (...args: unknown[]) => mockDeactivateUser(...args),
  },
  areasApi: { list: (...args: unknown[]) => mockListAreas(...args) },
  servicesApi: { list: (...args: unknown[]) => mockListServices(...args) },
  governorsApi: { list: (...args: unknown[]) => mockListGovernors(...args) },
  bacentasApi: { list: (...args: unknown[]) => mockListBacentas(...args) },
}));

import { AdminLeadersDirectory } from '@/components/admin/AdminLeadersDirectory';

const leader = {
  id: 'leader-1',
  email: 'leader@example.local',
  phone: null,
  isActive: true,
  mustChangePassword: false,
  createdAt: '2025-03-01T00:00:00.000Z',
  createdById: 'admin-1',
  role: { id: 'role-leader', name: 'LEADER' as const },
  area: null,
  governor: null,
  bacenta: {
    id: 'bac-1', name: 'Hope Bacenta', governorId: 'gov-1',
    governor: {
      id: 'gov-1', displayName: 'Governor One',
      area: { id: 'area-1', name: 'North Area' },
      service: { id: 'service-1', name: 'Sunday Service' },
    },
  },
};

beforeEach(() => {
  jest.clearAllMocks();
  mockLeadershipDirectory.mockResolvedValue({ items: [leader], total: 1, page: 1, pageSize: 20, totalPages: 1 });
  mockCreateUser.mockResolvedValue({
    user: { id: 'new-user', email: 'overseer@example.local', phone: null, role: 'OVERSEER' },
    temporaryPassword: 'one-time-password',
  });
  mockDeactivateUser.mockResolvedValue({ success: true });
  mockListAreas.mockResolvedValue([{ id: 'area-1', name: 'North Area' }]);
  mockListServices.mockResolvedValue([{ id: 'service-1', name: 'Sunday Service' }]);
  mockListGovernors.mockResolvedValue([{
    id: 'gov-1', displayName: 'Governor One', areaId: 'area-1', serviceId: 'service-1',
    area: { id: 'area-1', name: 'North Area' }, service: { id: 'service-1', name: 'Sunday Service' },
  }]);
  mockListBacentas.mockResolvedValue([leader.bacenta]);
});

jest.setTimeout(15000);

describe('Super Admin leaders page', () => {
  it('displays role and organizational assignment and provisions an Overseer with one-time credentials', async () => {
    const user = userEvent.setup();
    render(<AdminLeadersDirectory />);

    expect(await screen.findByText('leader@example.local')).toBeInTheDocument();
    expect(screen.getAllByText('Bacenta Leader').length).toBeGreaterThan(0);
    expect(screen.getAllByText('North Area').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Sunday Service').length).toBeGreaterThan(0);
    expect(mockLeadershipDirectory).toHaveBeenCalledWith('test-token', expect.objectContaining({ page: 1, pageSize: 20, sort: 'NEWEST' }));

    await user.click(screen.getByRole('button', { name: 'Add Leader' }));
    const form = within(screen.getByRole('dialog'));
    await user.selectOptions(form.getByLabelText('Role'), 'OVERSEER');
    await user.type(form.getByLabelText('Email (optional)'), 'overseer@example.local');
    await form.findByRole('option', { name: 'North Area' });
    await user.selectOptions(form.getByLabelText('Area assignment'), 'area-1');
    await user.click(form.getByRole('button', { name: 'Create Account' }));

    await waitFor(() => {
      expect(mockCreateUser).toHaveBeenCalledWith('test-token', {
        email: 'overseer@example.local', phone: undefined, roleName: 'OVERSEER', areaId: 'area-1',
      });
    });
    expect(await screen.findByText('one-time-password')).toBeInTheDocument();
    expect(screen.getByText(/shown only once/)).toBeInTheDocument();
  });

  it('deactivates an active leader only after confirmation', async () => {
    const user = userEvent.setup();
    const confirm = jest.spyOn(window, 'confirm').mockReturnValue(true);
    render(<AdminLeadersDirectory />);

    await user.click(await screen.findByRole('button', { name: 'Deactivate' }));
    await waitFor(() => expect(mockDeactivateUser).toHaveBeenCalledWith('test-token', 'leader-1'));
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('leader@example.local'));
    confirm.mockRestore();
  });

  it('creates Governor accounts against an existing Governor entity', async () => {
    const user = userEvent.setup();
    render(<AdminLeadersDirectory />);

    await user.click(await screen.findByRole('button', { name: 'Add Leader' }));
    const form = within(screen.getByRole('dialog'));
    await user.selectOptions(form.getByLabelText('Role'), 'GOVERNOR');
    await user.type(form.getByLabelText('Email (optional)'), 'governor@example.local');
    await user.selectOptions(form.getByLabelText('Governor organizational record'), 'gov-1');
    expect(await form.findByText(/Assigned to North Area · Sunday Service/)).toBeInTheDocument();
    await user.click(form.getByRole('button', { name: 'Create Account' }));

    await waitFor(() => {
      expect(mockCreateUser).toHaveBeenCalledWith('test-token', {
        email: 'governor@example.local', phone: undefined, roleName: 'GOVERNOR', governorId: 'gov-1',
      });
    });
  });

  it('creates Leader accounts against an existing Bacenta', async () => {
    const user = userEvent.setup();
    render(<AdminLeadersDirectory />);

    await user.click(await screen.findByRole('button', { name: 'Add Leader' }));
    const form = within(screen.getByRole('dialog'));
    await user.type(form.getByLabelText('Email (optional)'), 'bacenta-leader@example.local');
    await user.selectOptions(form.getByLabelText('Bacenta assignment'), 'bac-1');
    expect(await form.findByText(/Assigned to Governor One · North Area · Sunday Service/)).toBeInTheDocument();
    await user.click(form.getByRole('button', { name: 'Create Account' }));

    await waitFor(() => {
      expect(mockCreateUser).toHaveBeenCalledWith('test-token', {
        email: 'bacenta-leader@example.local', phone: undefined, roleName: 'LEADER', bacentaId: 'bac-1',
      });
    });
  });
});
