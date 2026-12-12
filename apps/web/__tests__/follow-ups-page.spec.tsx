import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const mockList = jest.fn();
const mockListFiltered = jest.fn();
const mockAssignees = jest.fn();
const mockUpdate = jest.fn();
const mockComplete = jest.fn();
let currentProfile: any;

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }));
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

describe('FollowUpsPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    currentProfile = { userId: 'u1', permissions: ['followup:manage:own_unit'] };
    mockListFiltered.mockResolvedValue([item]);
    mockList.mockImplementation((_token: string, status?: string) => Promise.resolve(status === 'OVERDUE' ? [] : [item]));
    mockAssignees.mockResolvedValue(assignedUsers);
    mockUpdate.mockResolvedValue({ ...item, note: 'Updated note' });
    mockComplete.mockResolvedValue({ ...item, status: 'DONE', completionNote: 'Visited' });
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
});
