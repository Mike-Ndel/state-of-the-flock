import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const pushMock = jest.fn();
const mockPeopleList = jest.fn();
const mockAssignees = jest.fn();
const mockCreate = jest.fn();

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: pushMock }) }));
jest.mock('@/lib/auth-context', () => ({ useAuth: () => ({ accessToken: 'token', profile: { userId: 'actor-1' } }) }));
jest.mock('@/lib/api-client', () => ({
  ...jest.requireActual('@/lib/api-client'),
  peopleApi: { list: (...args: unknown[]) => mockPeopleList(...args) },
  followUpApi: { listAssignees: (...args: unknown[]) => mockAssignees(...args), create: (...args: unknown[]) => mockCreate(...args) },
}));

import NewFollowUpPage from '../app/(mobile)/follow-ups/new/page';

const person = { id: 'p1', stfCode: 'STF-00001', fullName: 'Member One', phone: null, isFirstTimer: false, bacentaId: 'b1' };

describe('NewFollowUpPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPeopleList.mockResolvedValue([person]);
    mockAssignees.mockResolvedValue([
      { id: 'actor-1', email: 'leader@example.test', phone: null, role: 'LEADER' },
      { id: 'governor-1', email: 'governor@example.test', phone: null, role: 'GOVERNOR' },
    ]);
    mockCreate.mockResolvedValue({ id: 'fu-1' });
  });

  it('selects an existing person, assigns an eligible user and creates the follow-up', async () => {
    render(<NewFollowUpPage />);
    fireEvent.change(screen.getByPlaceholderText('Search member…'), { target: { value: 'Member' } });
    await waitFor(() => expect(mockPeopleList).toHaveBeenCalledWith('token', 'Member'));
    fireEvent.click(await screen.findByRole('button', { name: /Member One/ }));
    const assignee = await screen.findByLabelText('Responsible person');
    expect(mockAssignees).toHaveBeenCalledWith('token', 'p1');
    expect((assignee as HTMLSelectElement).value).toBe('actor-1');
    fireEvent.change(assignee, { target: { value: 'governor-1' } });
    fireEvent.change(screen.getByLabelText('Notes'), { target: { value: 'Please check in this week.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Follow-Up' }));
    await waitFor(() => expect(mockCreate).toHaveBeenCalledWith('token', expect.objectContaining({ personId: 'p1', assignedToId: 'governor-1', note: 'Please check in this week.' })));
    expect(pushMock).toHaveBeenCalledWith('/follow-ups');
  });

  it('requires a person before submitting', async () => {
    render(<NewFollowUpPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Save Follow-Up' }));
    expect(await screen.findByText('Please select a member.')).toBeInTheDocument();
    expect(mockCreate).not.toHaveBeenCalled();
  });
});
