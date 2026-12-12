import { render, screen } from '@testing-library/react';

const pushMock = jest.fn();
const mockGetPerson = jest.fn();
const mockListFollowUps = jest.fn();
let currentProfile: any;

jest.mock('next/navigation', () => ({ useParams: () => ({ id: 'person-1' }), useRouter: () => ({ push: pushMock }) }));
jest.mock('@/lib/auth-context', () => ({ useAuth: () => ({ accessToken: 'token', profile: currentProfile, logout: jest.fn() }) }));
jest.mock('@/lib/api-client', () => ({
  ...jest.requireActual('@/lib/api-client'),
  peopleApi: { get: (...args: unknown[]) => mockGetPerson(...args) },
  followUpApi: { ...jest.requireActual('@/lib/api-client').followUpApi, listFiltered: (...args: unknown[]) => mockListFollowUps(...args) },
}));

import AdminPersonDetailsPage from '../app/(admin)/admin/people/[id]/page';

describe('Admin person details', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetPerson.mockResolvedValue({ id: 'person-1', stfCode: 'STF-00001', fullName: 'A Person', phone: null, isFirstTimer: false, bacentaId: 'bac-1', bacenta: { id: 'bac-1', name: 'Hope', governor: { id: 'gov-1', displayName: 'Governor One' } } });
    mockListFollowUps.mockResolvedValue([]);
  });

  it('shows Edit record to users with person:manage', async () => {
    currentProfile = { permissions: ['person:manage'] };
    render(<AdminPersonDetailsPage />);
    expect(await screen.findByRole('button', { name: 'Edit record' })).toBeInTheDocument();
  });

  it('hides Edit record without person:manage', async () => {
    currentProfile = { permissions: ['person:view:all'] };
    render(<AdminPersonDetailsPage />);
    expect(await screen.findByText('A Person')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit record' })).not.toBeInTheDocument();
  });

  it('shows actual follow-up status for First Timer profiles when the user has permission', async () => {
    currentProfile = { permissions: ['person:view:all', 'followup:manage:own_unit'] };
    mockGetPerson.mockResolvedValue({ id: 'person-1', stfCode: 'STF-00001', fullName: 'A Person', phone: null, isFirstTimer: true, bacentaId: 'bac-1', bacenta: { id: 'bac-1', name: 'Hope', governor: { id: 'gov-1', displayName: 'Governor One' } } });
    mockListFollowUps.mockResolvedValue([{
      id: 'follow-up-1',
      type: 'PHONE_CALL',
      status: 'OVERDUE',
      dueDate: '2025-01-01T00:00:00.000Z',
    }]);

    render(<AdminPersonDetailsPage />);
    expect(await screen.findByText('Follow-up history')).toBeInTheDocument();
    expect(await screen.findByText('OVERDUE')).toBeInTheDocument();
    expect(mockListFollowUps).toHaveBeenCalledWith('token', { personId: 'person-1' });
  });
});
