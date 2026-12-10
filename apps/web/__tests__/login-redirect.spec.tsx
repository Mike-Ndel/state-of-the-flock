import { render, screen, fireEvent, waitFor } from '@testing-library/react';

/* ------------------------------------------------------------------ */
/*  Mocks                                                              */
/* ------------------------------------------------------------------ */

const pushMock = jest.fn();

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock, replace: jest.fn(), back: jest.fn(), forward: jest.fn(), refresh: jest.fn(), prefetch: jest.fn() }),
}));

jest.mock('next/image', () => ({
  __esModule: true,
  default: (props: Record<string, unknown>) => {
    const { priority, ...rest } = props;
    return <img {...rest} />;
  },
}));

const loginMock = jest.fn();
const meMock = jest.fn();
const logoutMock = jest.fn();

jest.mock('@/lib/api-client', () => ({
  authApi: {
    login: (...args: unknown[]) => loginMock(...args),
    me: (...args: unknown[]) => meMock(...args),
    logout: (...args: unknown[]) => logoutMock(...args),
  },
  clearAuthTokens: jest.fn(),
  ApiError: class ApiError extends Error {
    status: number;
    constructor(status: number, message: string) {
      super(message);
      this.status = status;
    }
  },
}));

/* Static import — jest.mock() calls above are hoisted before this */
import LoginPage from '../app/(auth)/login/page';

/* sessionStorage mock */
const storeMock: Record<string, string> = {};
beforeAll(() => {
  Object.defineProperty(window, 'sessionStorage', {
    value: {
      getItem: (key: string) => storeMock[key] ?? null,
      setItem: (key: string, val: string) => { storeMock[key] = val; },
      removeItem: (key: string) => { delete storeMock[key]; },
    },
    writable: true,
  });
});

/* ------------------------------------------------------------------ */
/*  Tests                                                              */
/* ------------------------------------------------------------------ */
describe('Login page — role-based redirect', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    logoutMock.mockResolvedValue({ success: true });
    Object.keys(storeMock).forEach((k) => delete storeMock[k]);
  });

  it('redirects SUPER_ADMIN to /admin after login', async () => {
    loginMock.mockResolvedValue({ accessToken: 'tok', csrfToken: 'csrf', mustChangePassword: false });
    meMock.mockResolvedValue({ userId: 'u1', roleName: 'SUPER_ADMIN', email: 'admin@flc.org', phone: null, mustChangePassword: false, governor: null, area: null, bacenta: null });

    render(<LoginPage />);

    fireEvent.change(screen.getByLabelText(/email or phone/i), { target: { value: 'admin@flc.org' } });
    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: 'pass123' } });
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith('/admin');
    });

    expect(meMock).toHaveBeenCalledWith('tok');
  });

  it('redirects GOVERNOR to /dashboard after login', async () => {
    loginMock.mockResolvedValue({ accessToken: 'tok', csrfToken: 'csrf', mustChangePassword: false });
    meMock.mockResolvedValue({ userId: 'u2', roleName: 'GOVERNOR', email: 'gov@flc.org', phone: null, mustChangePassword: false, governor: { id: 'g1', displayName: 'Gov', area: { name: 'A' }, service: { name: 'S' }, bacentas: [] }, area: null, bacenta: null });

    render(<LoginPage />);

    fireEvent.change(screen.getByLabelText(/email or phone/i), { target: { value: 'gov@flc.org' } });
    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: 'pass123' } });
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith('/dashboard');
    });
  });

  it('redirects OVERSEER to /dashboard after login', async () => {
    loginMock.mockResolvedValue({ accessToken: 'tok', csrfToken: 'csrf', mustChangePassword: false });
    meMock.mockResolvedValue({ userId: 'u3', roleName: 'OVERSEER', email: 'overseer@flc.org', phone: null, mustChangePassword: false, governor: null, area: { id: 'a1', name: 'Area' }, bacenta: null });

    render(<LoginPage />);

    fireEvent.change(screen.getByLabelText(/email or phone/i), { target: { value: 'overseer@flc.org' } });
    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: 'pass123' } });
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith('/dashboard');
    });
  });

  it('redirects to /change-password without fetching profile when mustChangePassword', async () => {
    loginMock.mockResolvedValue({ accessToken: 'tok', csrfToken: 'csrf', mustChangePassword: true });

    render(<LoginPage />);

    fireEvent.change(screen.getByLabelText(/email or phone/i), { target: { value: 'new@flc.org' } });
    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: 'temp' } });
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith('/change-password');
    });

    // Should NOT have called me() since mustChangePassword short-circuits
    expect(meMock).not.toHaveBeenCalled();
  });

  it('revokes the browser session without persisting tokens when profile fetch fails after login', async () => {
    loginMock.mockResolvedValue({ accessToken: 'tok', csrfToken: 'csrf', mustChangePassword: false });
    meMock.mockRejectedValue(new Error('Network error'));

    render(<LoginPage />);

    fireEvent.change(screen.getByLabelText(/email or phone/i), { target: { value: 'user@flc.org' } });
    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: 'pass123' } });
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Unable to load your profile');
    });

    // Tokens must be cleaned up — no half-authenticated state
    expect(storeMock['stf_access_token']).toBeUndefined();
    expect(storeMock['stf_refresh_token']).toBeUndefined();
    expect(logoutMock).toHaveBeenCalledWith(undefined);

    // Should not have navigated anywhere
    expect(pushMock).not.toHaveBeenCalled();
  });
});
