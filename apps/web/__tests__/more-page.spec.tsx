import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { UserProfile } from '@/lib/api-client';

const mockPush = jest.fn();
const mockLogout = jest.fn().mockResolvedValue(undefined);

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush, back: jest.fn() }),
  usePathname: () => '/more',
}));

jest.mock('next/image', () => ({
  __esModule: true,
  default: (props: Record<string, unknown>) => {
    const { fill, priority, ...rest } = props as Record<string, unknown>;
    return <img {...(rest as React.ImgHTMLAttributes<HTMLImageElement>)} />;
  },
}));

const mockGovernorProfile: UserProfile = {
  userId: 'u1',
  email: 'gov@test.com',
  phone: '+237600000000',
  roleName: 'GOVERNOR',
  mustChangePassword: false,
  governor: {
    id: 'g1',
    displayName: 'Jean Dupont',
    area: { name: 'Yaoundé Central' },
    service: { name: 'Sunday Service' },
    bacentas: [{ id: 'b1', name: 'Alpha Bacenta' }],
  },
  area: null,
  bacenta: null,
};

const mockLeaderProfile: UserProfile = {
  userId: 'u2',
  email: null,
  phone: '+237600111111',
  roleName: 'LEADER',
  mustChangePassword: false,
  governor: null,
  area: null,
  bacenta: { id: 'b2', name: 'Beta Bacenta', governor: { id: 'g2', displayName: 'Marie Ngassa' } },
};

let currentProfile: UserProfile = mockGovernorProfile;

jest.mock('@/lib/auth-context', () => ({
  useAuth: () => ({
    accessToken: 'test-token',
    refreshToken: 'test-refresh',
    profile: currentProfile,
    loading: false,
    error: null,
    logout: mockLogout,
  }),
}));

import MorePage from '../app/(mobile)/more/page';

describe('More page', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    currentProfile = mockGovernorProfile;
  });

  it('renders governor profile summary', () => {
    render(<MorePage />);
    expect(screen.getByText('Jean Dupont')).toBeInTheDocument();
    expect(screen.getByText('Governor')).toBeInTheDocument();
    expect(screen.getByText('Yaoundé Central')).toBeInTheDocument();
    expect(screen.getByText('gov@test.com')).toBeInTheDocument();
  });

  it('renders leader profile with bacenta info', () => {
    currentProfile = mockLeaderProfile;
    render(<MorePage />);
    // Leader has no governor, so displayName falls back to phone
    expect(screen.getAllByText('+237600111111')).toHaveLength(2); // name heading + phone line
    expect(screen.getByText('Leader')).toBeInTheDocument();
    expect(screen.getByText('Beta Bacenta')).toBeInTheDocument();
  });

  it('shows Change Password and Sign Out actions', () => {
    render(<MorePage />);
    expect(screen.getByText('Change Password')).toBeInTheDocument();
    expect(screen.getByText('Sign Out')).toBeInTheDocument();
  });

  it('navigates to /change-password when Change Password is clicked', () => {
    render(<MorePage />);
    fireEvent.click(screen.getByText('Change Password'));
    expect(mockPush).toHaveBeenCalledWith('/change-password');
  });

  it('calls logout when Sign Out is clicked', async () => {
    render(<MorePage />);
    fireEvent.click(screen.getByText('Sign Out'));
    await waitFor(() => expect(mockLogout).toHaveBeenCalled());
  });

  it('shows app branding footer', () => {
    render(<MorePage />);
    expect(screen.getByText('State of the Flock · First Love Church')).toBeInTheDocument();
  });
});
