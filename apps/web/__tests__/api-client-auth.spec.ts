import { ApiError, authApi, clearAuthTokens, dashboardApi, getAccessToken, peopleApi, setAccessToken } from '../lib/api-client';
import { waitFor } from '@testing-library/react';

const json = (body: unknown, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  statusText: status === 401 ? 'Unauthorized' : status === 403 ? 'Forbidden' : 'Error',
  json: async () => body,
} as Response);

describe('API client access-token renewal', () => {
  const fetchMock = jest.fn() as jest.MockedFunction<typeof fetch>;
  const expiredEvent = jest.fn();

  beforeEach(() => {
    jest.resetModules();
    sessionStorage.clear();
    clearAuthTokens();
    setAccessToken('expired-token');
    fetchMock.mockReset();
    global.fetch = fetchMock;
    window.addEventListener('stf:session-expired', expiredEvent);
  });

  afterEach(() => {
    window.removeEventListener('stf:session-expired', expiredEvent);
    expiredEvent.mockClear();
  });

  it('sends a normal authenticated request with its access token', async () => {
    fetchMock.mockResolvedValue(json({ ok: true }));
    await expect(dashboardApi.getSummary('expired-token')).resolves.toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1]?.headers).toMatchObject({ Authorization: 'Bearer expired-token' });
  });

  it('restores a session after reload using the HttpOnly refresh cookie', async () => {
    clearAuthTokens();
    fetchMock
      .mockResolvedValueOnce(json({ csrfToken: 'csrf-after-reload' }))
      .mockResolvedValueOnce(json({ accessToken: 'restored-access' }));
    await expect(authApi.restoreSession()).resolves.toBe('restored-access');
    expect(getAccessToken()).toBe('restored-access');
    expect(sessionStorage.length).toBe(0);
    expect(fetchMock.mock.calls.every(([, init]) => init?.credentials === 'include')).toBe(true);
  });

  it('keeps browser login tokens only in memory', async () => {
    fetchMock.mockResolvedValueOnce(json({ accessToken: 'login-access', csrfToken: 'login-csrf', mustChangePassword: false }));
    await expect(authApi.login('synthetic@example.test', 'synthetic-password')).resolves.toMatchObject({ accessToken: 'login-access', csrfToken: 'login-csrf' });
    expect(getAccessToken()).toBe('login-access');
    expect(sessionStorage.length).toBe(0);
  });

  it('renews through the HttpOnly-cookie CSRF flow and retries the original request', async () => {
    fetchMock
      .mockResolvedValueOnce(json({ message: 'Unauthorized' }, 401))
      .mockResolvedValueOnce(json({ csrfToken: 'csrf-token' }))
      .mockResolvedValueOnce(json({ accessToken: 'renewed-token' }))
      .mockResolvedValueOnce(json([{ id: 'person-1' }]));

    await expect(peopleApi.list('expired-token')).resolves.toEqual([{ id: 'person-1' }]);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(fetchMock.mock.calls[1][0]).toContain('/auth/csrf');
    expect(fetchMock.mock.calls[2][0]).toContain('/auth/refresh');
    expect(fetchMock.mock.calls[2][1]?.headers).toMatchObject({ 'x-csrf-token': 'csrf-token' });
    expect(fetchMock.mock.calls[2][1]?.credentials).toBe('include');
    expect(fetchMock.mock.calls[3][1]?.headers).toMatchObject({ Authorization: 'Bearer renewed-token' });
    expect(getAccessToken()).toBe('renewed-token');
    expect(sessionStorage.length).toBe(0);
  });

  it('shares a single refresh across concurrent expired-token requests', async () => {
    let finishRefresh!: (response: Response) => void;
    const refreshResponse = new Promise<Response>((resolve) => { finishRefresh = resolve; });
    fetchMock.mockImplementation((input, init) => {
      const url = String(input);
      if (url.includes('/auth/csrf')) return Promise.resolve(json({ csrfToken: 'csrf-token' }));
      if (url.includes('/auth/refresh')) return refreshResponse;
      if ((init?.headers as Record<string, string>)?.Authorization === 'Bearer renewed-token') return Promise.resolve(json({ ok: true }));
      return Promise.resolve(json({ message: 'Unauthorized' }, 401));
    });

    const requests = [dashboardApi.getSummary('expired-token'), peopleApi.list('expired-token')];
    await waitFor(() => expect(fetchMock.mock.calls.filter(([url]) => String(url).includes('/auth/refresh'))).toHaveLength(1));
    finishRefresh(json({ accessToken: 'renewed-token' }));
    await expect(Promise.all(requests)).resolves.toEqual([{ ok: true }, { ok: true }]);
    expect(fetchMock.mock.calls.filter(([url]) => String(url).includes('/auth/refresh'))).toHaveLength(1);
    expect(fetchMock.mock.calls.filter(([, init]) => (init?.headers as Record<string, string>)?.Authorization === 'Bearer renewed-token')).toHaveLength(2);
  });

  it('clears local auth and signals session expiry when refresh is rejected', async () => {
    fetchMock
      .mockResolvedValueOnce(json({ message: 'Unauthorized' }, 401))
      .mockResolvedValueOnce(json({ csrfToken: 'csrf-token' }))
      .mockResolvedValueOnce(json({ message: 'Invalid or expired' }, 401));
    await expect(peopleApi.list('expired-token')).rejects.toMatchObject({ status: 401 });
    expect(getAccessToken()).toBeNull();
    expect(expiredEvent).toHaveBeenCalledTimes(1);
  });

  it('does not renew for a 403 permission response', async () => {
    fetchMock.mockResolvedValue(json({ message: 'Forbidden' }, 403));
    await expect(peopleApi.list('expired-token')).rejects.toBeInstanceOf(ApiError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(expiredEvent).not.toHaveBeenCalled();
  });

  it('preserves the session on refresh network or server failure', async () => {
    fetchMock
      .mockResolvedValueOnce(json({ message: 'Unauthorized' }, 401))
      .mockResolvedValueOnce(json({ csrfToken: 'csrf-token' }))
      .mockResolvedValueOnce(json({ message: 'Unavailable' }, 503));
    await expect(peopleApi.list('expired-token')).rejects.toMatchObject({ status: 503 });
    expect(getAccessToken()).toBe('expired-token');
    expect(expiredEvent).not.toHaveBeenCalled();
  });

  it('preserves the session when the refresh request has a network failure', async () => {
    fetchMock
      .mockResolvedValueOnce(json({ message: 'Unauthorized' }, 401))
      .mockResolvedValueOnce(json({ csrfToken: 'csrf-token' }))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(peopleApi.list('expired-token')).rejects.toThrow('Failed to fetch');
    expect(getAccessToken()).toBe('expired-token');
    expect(expiredEvent).not.toHaveBeenCalled();
  });

  it('does not retry the original request more than once', async () => {
    fetchMock
      .mockResolvedValueOnce(json({ message: 'Unauthorized' }, 401))
      .mockResolvedValueOnce(json({ csrfToken: 'csrf-token' }))
      .mockResolvedValueOnce(json({ accessToken: 'renewed-token' }))
      .mockResolvedValueOnce(json({ message: 'Unauthorized' }, 401));
    await expect(peopleApi.list('expired-token')).rejects.toMatchObject({ status: 401 });
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(getAccessToken()).toBeNull();
    expect(expiredEvent).toHaveBeenCalledTimes(1);
  });

  it('logout sends the CSRF token and relies on the HttpOnly cookie for revocation', async () => {
    fetchMock
      .mockResolvedValueOnce(json({ csrfToken: 'csrf-token' }))
      .mockResolvedValueOnce(json({ success: true }));
    await expect(authApi.logout()).resolves.toEqual({ success: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[1][0])).toContain('/auth/logout');
    expect(fetchMock.mock.calls[1][1]?.headers).toMatchObject({ 'x-csrf-token': 'csrf-token' });
    expect(getAccessToken()).toBeNull();
  });
});
