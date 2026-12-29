import { render, screen, waitFor } from '@testing-library/react';

/* ------------------------------------------------------------------ */
/*  Mocks                                                              */
/* ------------------------------------------------------------------ */

const pushMock = jest.fn();
const replaceMock = jest.fn();
let mockPathname = '/admin';

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock, replace: replaceMock, back: jest.fn(), forward: jest.fn(), refresh: jest.fn(), prefetch: jest.fn() }),
  usePathname: () => mockPathname,
}));

jest.mock('next/image', () => ({
  __esModule: true,
  default: (props: Record<string, unknown>) => {
    const { priority, ...rest } = props;
    return <img {...rest} />;
  },
}));

/* Shared profile factories */
function makeProfile(roleName: string) {
  return {
    userId: 'u1',
    email: 'test@flc.org',
    phone: null,
    roleName,
    mustChangePassword: false,
    governor: null,
    area: null,
    bacenta: null,
  };
}

/* We need to control what useAuth returns per-test */
let mockAuthValue: Record<string, unknown> = {};

jest.mock('@/lib/auth-context', () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useAuth: () => mockAuthValue,
}));

/* Static imports — jest.mock() calls above are hoisted before these */
import AdminLayout from '../app/(admin)/layout';
import AdminLandingPage from '../app/(admin)/admin/page';
import MobileLayout from '../app/(mobile)/layout';
import { AdminShell } from '../components/admin/AdminShell';
import { BottomNav } from '../components/mobile/BottomNav';

/* ------------------------------------------------------------------ */
/*  Admin layout guard                                                 */
/* ------------------------------------------------------------------ */
describe('Admin layout — role guard', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPathname = '/admin';
  });

  it('renders children for SUPER_ADMIN', () => {
    mockAuthValue = { profile: makeProfile('SUPER_ADMIN'), loading: false, logout: jest.fn() };
    render(<AdminLayout><p>admin content</p></AdminLayout>);

    expect(screen.getByText('admin content')).toBeInTheDocument();
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it('redirects GOVERNOR to /dashboard', async () => {
    mockAuthValue = { profile: makeProfile('GOVERNOR'), loading: false, logout: jest.fn() };
    render(<AdminLayout><p>admin content</p></AdminLayout>);

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith('/dashboard');
    });
    expect(screen.queryByText('admin content')).not.toBeInTheDocument();
  });

  it('redirects LEADER to /dashboard', async () => {
    mockAuthValue = { profile: makeProfile('LEADER'), loading: false, logout: jest.fn() };
    render(<AdminLayout><p>admin content</p></AdminLayout>);

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith('/dashboard');
    });
  });

  it('redirects OVERSEER to /dashboard', async () => {
    mockAuthValue = { profile: makeProfile('OVERSEER'), loading: false, logout: jest.fn() };
    render(<AdminLayout><p>admin content</p></AdminLayout>);

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith('/dashboard');
    });
  });

  it('shows loading state while auth is resolving', () => {
    mockAuthValue = { profile: null, loading: true, logout: jest.fn() };
    render(<AdminLayout><p>admin content</p></AdminLayout>);

    expect(screen.getByText('Loading admin console…')).toBeInTheDocument();
    expect(screen.queryByText('admin content')).not.toBeInTheDocument();
  });
});

/* ------------------------------------------------------------------ */
/*  Admin landing page                                                 */
/* ------------------------------------------------------------------ */
describe('Admin landing page', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPathname = '/admin';
    mockAuthValue = { profile: makeProfile('SUPER_ADMIN'), loading: false, logout: jest.fn() };
  });

  it('displays the authenticated identity and Super Admin role in the current admin shell', () => {
    render(<AdminLayout><AdminLandingPage /></AdminLayout>);
    expect(screen.getByText('test@flc.org')).toBeInTheDocument();
    expect(screen.getByText('Super Admin')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Welcome back, test' })).toBeInTheDocument();
  });

  it('links to all four implemented Super Admin sections', () => {
    render(<AdminLandingPage />);

    expect(screen.getByRole('link', { name: /User Management/ })).toHaveAttribute('href', '/admin/users');
    expect(screen.getByRole('link', { name: /Organization Structure/ })).toHaveAttribute('href', '/admin/organization');
    expect(screen.getByRole('link', { name: /Audit Logs/ })).toHaveAttribute('href', '/admin/audit-logs');
    expect(screen.getByRole('link', { name: /Data Migration/ })).toHaveAttribute('href', '/admin/migration');
    expect(screen.queryByText('Coming soon')).not.toBeInTheDocument();
  });

  it('links to all three People pages from the admin shell', () => {
    render(<AdminShell><p>admin content</p></AdminShell>);

    expect(screen.getByRole('link', { name: /Members/ })).toHaveAttribute('href', '/admin/people');
    expect(screen.getByRole('link', { name: /First Timers/ })).toHaveAttribute('href', '/admin/first-timers');
    expect(screen.getByRole('link', { name: /Follow-Ups/ })).toHaveAttribute('href', '/admin/follow-ups');
    expect(screen.getByRole('link', { name: /Leaders/ })).toHaveAttribute('href', '/admin/leaders');
  });

  it('links to all Gatherings pages from the admin shell', () => {
    render(<AdminShell><p>admin content</p></AdminShell>);

    expect(screen.getByRole('link', { name: /^Attendance$/ })).toHaveAttribute('href', '/admin/attendance');
    expect(screen.getByRole('link', { name: /Attendance Sessions/ })).toHaveAttribute('href', '/admin/attendance-sessions');
    expect(screen.getByRole('link', { name: /^Areas$/ })).toHaveAttribute('href', '/admin/areas');
    expect(screen.getByRole('link', { name: /^Services$/ })).toHaveAttribute('href', '/admin/services');
    expect(screen.getByRole('link', { name: /^Bacentas$/ })).toHaveAttribute('href', '/admin/bacentas');
    expect(screen.getByRole('link', { name: /^Ministries$/ })).toHaveAttribute('href', '/admin/ministries');
  });

  it('keeps the implemented admin destinations behind the SUPER_ADMIN role restriction', async () => {
    mockAuthValue = { profile: makeProfile('GOVERNOR'), loading: false, logout: jest.fn() };
    render(<AdminLayout><AdminLandingPage /></AdminLayout>);
    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith('/dashboard'));
    expect(screen.queryByRole('link', { name: /Data Migration/ })).not.toBeInTheDocument();
  });
});

/* ------------------------------------------------------------------ */
/*  Mobile layout — SUPER_ADMIN redirect                               */
/* ------------------------------------------------------------------ */
describe('Mobile layout — SUPER_ADMIN guard', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPathname = '/admin';
  });

  it('redirects SUPER_ADMIN to /admin', async () => {
    mockAuthValue = { profile: makeProfile('SUPER_ADMIN'), loading: false, logout: jest.fn() };
    render(<MobileLayout><p>mobile content</p></MobileLayout>);

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith('/admin');
    });
    expect(screen.queryByText('mobile content')).not.toBeInTheDocument();
  });

  it('renders children for GOVERNOR', () => {
    mockAuthValue = { profile: makeProfile('GOVERNOR'), loading: false, logout: jest.fn() };
    render(<MobileLayout><p>mobile content</p></MobileLayout>);

    expect(screen.getByText('mobile content')).toBeInTheDocument();
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it('renders children for OVERSEER', () => {
    mockAuthValue = { profile: makeProfile('OVERSEER'), loading: false, logout: jest.fn() };
    render(<MobileLayout><p>mobile content</p></MobileLayout>);

    expect(screen.getByText('mobile content')).toBeInTheDocument();
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it('allows SUPER_ADMIN to use the existing follow-up manager without the mobile navigation', () => {
    mockPathname = '/follow-ups';
    mockAuthValue = { profile: makeProfile('SUPER_ADMIN'), loading: false, logout: jest.fn() };
    render(<MobileLayout><p>follow-up manager</p></MobileLayout>);

    expect(screen.getByText('follow-up manager')).toBeInTheDocument();
    expect(replaceMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  });
});

/* ------------------------------------------------------------------ */
/*  BottomNav — SUPER_ADMIN safety net                                 */
/* ------------------------------------------------------------------ */
describe('BottomNav — SUPER_ADMIN safety net', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPathname = '/admin';
  });

  it('renders no tabs for SUPER_ADMIN', () => {
    const { container } = render(<BottomNav roleName="SUPER_ADMIN" />);
    expect(container.innerHTML).toBe('');
  });

  it('renders 4 tabs for OVERSEER', () => {
    render(<BottomNav roleName="OVERSEER" />);

    expect(screen.getByText('Dashboard')).toBeInTheDocument();
    expect(screen.getByText('Reports')).toBeInTheDocument();
    expect(screen.getByText('Members')).toBeInTheDocument();
    expect(screen.getByText('More')).toBeInTheDocument();
  });

  it('renders 5 tabs for GOVERNOR', () => {
    render(<BottomNav roleName="GOVERNOR" />);

    expect(screen.getByText('Dashboard')).toBeInTheDocument();
    expect(screen.getByText('Members')).toBeInTheDocument();
    expect(screen.getByText('Attendance')).toBeInTheDocument();
    expect(screen.getByText('Follow-Ups')).toBeInTheDocument();
    expect(screen.getByText('More')).toBeInTheDocument();
  });
});
