import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const mockList = jest.fn();
const mockListFiltered = jest.fn();
const mockAssignees = jest.fn();
const mockUpdate = jest.fn();
const mockComplete = jest.fn();
const mockAreas = jest.fn();
const mockGovernors = jest.fn();
const mockBacentas = jest.fn();
let currentProfile: any;
let currentPathname = '/follow-ups';

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }), usePathname: () => currentPathname }));
jest.mock('@/lib/auth-context', () => ({ useAuth: () => ({ accessToken: 'token', profile: currentProfile }) }));
jest.mock('@/lib/api-client', () => ({
  ...jest.requireActual('@/lib/api-client'),
  followUpApi: {
    list: (...args: unknown[]) => mockList(...args),
    listFiltered: (...args: unknown[]) => mockListFiltered(...args),
    listAssignees: (...args: unknown[]) => mockAssignees(...args),
    update: (...args: unknown[]) => mockUpdate(...args),
    complete: (...args: unknown[]) => mockComplete(...args),
  },
  areasApi: { ...jest.requireActual('@/lib/api-client').areasApi, adminDirectory: (...args: unknown[]) => mockAreas(...args) },
  governorsApi: { ...jest.requireActual('@/lib/api-client').governorsApi, list: (...args: unknown[]) => mockGovernors(...args) },
  bacentasApi: { ...jest.requireActual('@/lib/api-client').bacentasApi, adminDirectory: (...args: unknown[]) => mockBacentas(...args) },
}));

import FollowUpsPage from '../app/(mobile)/follow-ups/page';

const item = {
  id: 'fu-1', personId: 'p1', type: 'PHONE_CALL', note: 'Check on attendance', completionNote: null,
  assignedToId: 'u1', assignedTo: { id: 'u1', email: 'leader@example.test', phone: null, role: { name: 'LEADER' } },
  dueDate: '2026-12-10T00:00:00.000Z', completedAt: null, status: 'OPEN',
  person: { id: 'p1', stfCode: 'STF-00001', fullName: 'Member One', phone: null, isFirstTimer: false, bacentaId: 'b1' },
};
const assignedUsers = [
  { id: 'u1', email: 'leader@example.test', phone: null, role: 'LEADER' },
  { id: 'u2', email: 'governor@example.test', phone: null, role: 'GOVERNOR' },
];

function dueToday() {
  const date = new Date();
  date.setHours(12, 0, 0, 0);
  return date.toISOString();
}

describe('FollowUpsPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    currentPathname = '/follow-ups';
    currentProfile = { userId: 'u1', permissions: ['followup:manage:own_unit'] };
    mockListFiltered.mockResolvedValue([{ ...item, dueDate: dueToday() }]);
    mockList.mockImplementation((_token: string, status?: string) => Promise.resolve(status === 'OVERDUE' ? [] : [item]));
    mockAssignees.mockResolvedValue(assignedUsers);
    mockUpdate.mockResolvedValue({ ...item, note: 'Updated note' });
    mockComplete.mockResolvedValue({ ...item, status: 'DONE', completionNote: 'Visited' });
    mockAreas.mockResolvedValue([{ id: 'a1', name: 'North', isActive: true }]);
    mockGovernors.mockResolvedValue([{ id: 'g1', displayName: 'Governor One', areaId: 'a1' }]);
    mockBacentas.mockResolvedValue([{ id: 'b1', name: 'Bacenta One', governorId: 'g1', governor: { area: { id: 'a1' } } }]);
  });

  it('shows person, status, due date and responsible user', async () => {
    render(<FollowUpsPage />);
    expect(await screen.findByText('Member One')).toBeInTheDocument();
    expect(screen.getByText(/leader@example\.test · LEADER/)).toBeInTheDocument();
    expect(screen.getByText('Check on attendance')).toBeInTheDocument();
    expect(screen.getByText('Open')).toBeInTheDocument();
    expect(screen.getByText(/Due/)).toBeInTheDocument();
  });

  it('shows update controls only for authorized users', async () => {
    currentProfile = { userId: 'viewer', permissions: [] };
    render(<FollowUpsPage />);
    expect(await screen.findByText('Member One')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /New Follow-Up/ })).not.toBeInTheDocument();
  });

  it('loads eligible assignees and saves follow-up updates', async () => {
    render(<FollowUpsPage />);
    await screen.findByText('Member One');
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    const note = await screen.findByLabelText('Notes');
    expect(mockAssignees).toHaveBeenCalledWith('token', 'p1');
    fireEvent.change(note, { target: { value: 'Updated note' } });
    fireEvent.change(screen.getByLabelText('Responsible person'), { target: { value: 'u2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(mockUpdate).toHaveBeenCalledWith('token', 'fu-1', expect.objectContaining({ note: 'Updated note', assignedToId: 'u2' })));
    expect(await screen.findByRole('status')).toHaveTextContent('Follow-up details updated.');
  });

  it('captures and submits a completion outcome note', async () => {
    render(<FollowUpsPage />);
    await screen.findByText('Member One');
    fireEvent.click(screen.getByRole('button', { name: 'Mark Complete' }));
    fireEvent.change(screen.getByLabelText('Outcome note (optional)'), { target: { value: 'Visited and doing well' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm completion' }));
    await waitFor(() => expect(mockComplete).toHaveBeenCalledWith('token', 'fu-1', 'Visited and doing well'));
    expect(await screen.findByRole('status')).toHaveTextContent('Follow-up marked complete.');
  });

  it('shows empty and error states', async () => {
    mockListFiltered.mockResolvedValue([]);
    mockList.mockResolvedValue([]);
    const empty = render(<FollowUpsPage />);
    expect(await screen.findByText('Nothing due today.')).toBeInTheDocument();
    empty.unmount();

    mockListFiltered.mockRejectedValue(new Error('offline'));
    render(<FollowUpsPage />);
    expect(await screen.findByText('Something went wrong')).toBeInTheDocument();
    expect(screen.getByText('Could not load follow-ups.')).toBeInTheDocument();
  });

  it('offers organizational and due-date filters on the Super Admin view', async () => {
    currentProfile = { userId: 'admin', roleName: 'SUPER_ADMIN', permissions: ['followup:manage:own_unit'] };
    currentPathname = '/admin/follow-ups';
    render(<FollowUpsPage />);
    await screen.findByText('Member One');
    fireEvent.change(screen.getByLabelText('Follow-up Area filter'), { target: { value: 'a1' } });
    fireEvent.change(screen.getByLabelText('Follow-up Governor filter'), { target: { value: 'g1' } });
    fireEvent.change(screen.getByLabelText('Follow-up Bacenta filter'), { target: { value: 'b1' } });
    fireEvent.change(screen.getByLabelText('Follow-up due from'), { target: { value: '2026-12-01' } });
    fireEvent.change(screen.getByLabelText('Follow-up due through'), { target: { value: '2026-12-31' } });

    await waitFor(() => expect(mockListFiltered).toHaveBeenLastCalledWith('token', expect.objectContaining({
      areaId: 'a1', governorId: 'g1', bacentaId: 'b1',
      dueAfter: '2026-12-01T00:00:00.000Z', dueBefore: '2026-12-31T23:59:59.999Z',
    })));
  });

  it('keeps Today and Overdue tab counts accurate without fetching again when tabs change', async () => {
    currentProfile = { userId: 'admin', roleName: 'SUPER_ADMIN', permissions: ['followup:manage:own_unit'] };
    currentPathname = '/admin/follow-ups';
    const dueToday = new Date();
    dueToday.setHours(12, 0, 0, 0);
    mockListFiltered.mockResolvedValueOnce([
      { ...item, id: 'today-1', dueDate: dueToday.toISOString() },
      { ...item, id: 'overdue-1', status: 'OVERDUE', dueDate: '2026-01-01T00:00:00.000Z', person: { ...item.person, fullName: 'Overdue Member' } },
    ]);

    render(<FollowUpsPage />);
    expect(await screen.findByRole('button', { name: 'Today (1)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Overdue (1)' })).toBeInTheDocument();
    expect(mockListFiltered).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Overdue (1)' }));
    expect(await screen.findByText('Overdue Member')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Today (1)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Overdue (1)' })).toBeInTheDocument();
    expect(mockListFiltered).toHaveBeenCalledTimes(1);
  });
});
