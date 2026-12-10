import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const pushMock = jest.fn();
const mockGetPerson = jest.fn();
const mockListBacentas = jest.fn();
const mockUpdatePerson = jest.fn();
const mockLogout = jest.fn();
let currentProfile: any;

jest.mock('next/navigation', () => ({ useParams: () => ({ id: 'person-1' }), useRouter: () => ({ push: pushMock }) }));
jest.mock('@/lib/auth-context', () => ({ useAuth: () => ({ accessToken: 'token', profile: currentProfile, logout: mockLogout }) }));
jest.mock('@/lib/api-client', () => ({
  ...jest.requireActual('@/lib/api-client'),
  peopleApi: { get: (...args: unknown[]) => mockGetPerson(...args), update: (...args: unknown[]) => mockUpdatePerson(...args) },
  bacentasApi: { list: (...args: unknown[]) => mockListBacentas(...args) },
}));

import EditPersonPage from '../app/(admin)/admin/people/[id]/edit/page';
import { ApiError } from '@/lib/api-client';

const record = { id: 'person-1', stfCode: 'STF-00001', fullName: 'A Person', phone: '600000000', isFirstTimer: false, bacentaId: 'bac-1', bacenta: { id: 'bac-1', name: 'Hope', governor: { id: 'gov-1', displayName: 'Governor One' } } };

describe('Super Admin people editing', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    currentProfile = { permissions: ['person:manage'] };
    mockGetPerson.mockResolvedValue(record);
    mockListBacentas.mockResolvedValue([{ id: 'bac-1', name: 'Hope', governorId: 'gov-1', governor: { id: 'gov-1', displayName: 'Governor One' } }]);
    mockUpdatePerson.mockResolvedValue({ ...record, fullName: 'Updated Person' });
  });

  it('loads existing values and submits the expected snapshot with edited values', async () => {
    render(<EditPersonPage />);
    expect(await screen.findByDisplayValue('A Person')).toBeInTheDocument();
    expect(screen.getByDisplayValue('600000000')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Full name'), { target: { value: 'Updated Person' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(mockUpdatePerson).toHaveBeenCalledWith('token', 'person-1', expect.objectContaining({
      expected: { fullName: 'A Person', phone: '600000000', isFirstTimer: false, bacentaId: 'bac-1' },
      fullName: 'Updated Person',
    })));
    expect(pushMock).toHaveBeenCalledWith('/admin/people');
  });

  it('shows validation feedback and does not submit a blank name', async () => {
    render(<EditPersonPage />);
    const name = await screen.findByLabelText('Full name');
    fireEvent.change(name, { target: { value: '  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Enter a name.')).toBeInTheDocument();
    expect(mockUpdatePerson).not.toHaveBeenCalled();
  });

  it('does not expose the edit form without person:manage', () => {
    currentProfile = { permissions: ['person:view:all'] };
    render(<EditPersonPage />);
    expect(screen.getByText('Access denied')).toBeInTheDocument();
    expect(mockGetPerson).not.toHaveBeenCalled();
  });

  it('communicates API errors and does not navigate away', async () => {
    mockUpdatePerson.mockRejectedValue(new ApiError(409, 'This person was changed by another user. Reload the record before saving again.'));
    render(<EditPersonPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('This person was changed by another user. Reload the record before saving again.')).toBeInTheDocument();
    expect(pushMock).not.toHaveBeenCalled();
  });
});
