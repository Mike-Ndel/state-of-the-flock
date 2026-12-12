import { UnauthorizedException } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { CSRF_COOKIE, REFRESH_COOKIE } from './auth-http-security';

describe('AuthController browser and mobile sessions', () => {
  let auth: any;
  let controller: AuthController;
  let response: any;

  beforeEach(() => {
    auth = {
      login: jest.fn().mockResolvedValue({ accessToken: 'access', refreshToken: 'opaque-refresh', mustChangePassword: false }),
      refresh: jest.fn().mockResolvedValue({ accessToken: 'renewed', refreshToken: 'rotated-refresh' }),
      logout: jest.fn().mockResolvedValue(undefined),
    };
    controller = new AuthController(auth);
    response = { cookie: jest.fn(), clearCookie: jest.fn(), setHeader: jest.fn() };
  });

  it('issues a Secure HttpOnly refresh cookie and CSRF cookie to a trusted browser', async () => {
    const priorEnv = { NODE_ENV: process.env.NODE_ENV, WEB_ORIGIN: process.env.WEB_ORIGIN };
    process.env.NODE_ENV = 'production';
    process.env.WEB_ORIGIN = 'https://web.church.example';
    try {
      const result = await controller.login({ identifier: 'synthetic@example.test', password: 'synthetic-password' } as any, {
        ip: '192.0.2.10', headers: { origin: 'https://web.church.example', 'user-agent': 'browser-test' },
      } as any, response);
      expect(result).toMatchObject({ accessToken: 'access', mustChangePassword: false, csrfToken: expect.any(String) });
      expect(result).not.toHaveProperty('refreshToken');
      expect(response.cookie).toHaveBeenCalledWith(REFRESH_COOKIE, 'opaque-refresh', expect.objectContaining({ httpOnly: true, secure: true, sameSite: 'none', path: '/api/v1/auth' }));
      expect(response.cookie).toHaveBeenCalledWith(CSRF_COOKIE, (result as any).csrfToken, expect.objectContaining({ httpOnly: false, secure: true }));
    } finally {
      if (priorEnv.NODE_ENV === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = priorEnv.NODE_ENV;
      if (priorEnv.WEB_ORIGIN === undefined) delete process.env.WEB_ORIGIN; else process.env.WEB_ORIGIN = priorEnv.WEB_ORIGIN;
    }
  });

  it('preserves the header/body refresh token contract for non-browser clients', async () => {
    await expect(controller.login({ identifier: 'mobile-user', password: 'synthetic-password' } as any, {
      ip: '192.0.2.11', headers: { 'user-agent': 'mobile-test' },
    } as any, response)).resolves.toEqual({ accessToken: 'access', refreshToken: 'opaque-refresh', mustChangePassword: false });
    expect(response.cookie).not.toHaveBeenCalled();
    await expect(controller.refresh('mobile-refresh', { headers: {} } as any, response)).resolves.toEqual({
      accessToken: 'renewed',
      refreshToken: 'rotated-refresh',
    });
    expect(auth.refresh).toHaveBeenCalledWith('mobile-refresh');
    expect(response.cookie).not.toHaveBeenCalled();
  });

  it('requires a trusted origin and matching double-submit CSRF value for cookie refresh', async () => {
    const request = { headers: { origin: 'http://localhost:3000', cookie: `${REFRESH_COOKIE}=refresh; ${CSRF_COOKIE}=csrf`, 'x-csrf-token': 'wrong' } };
    await expect(controller.refresh('', request as any, response)).rejects.toMatchObject({ status: 403 });
    expect(auth.refresh).not.toHaveBeenCalled();

    request.headers['x-csrf-token'] = 'csrf';
    await expect(controller.refresh('', request as any, response)).resolves.toEqual({ accessToken: 'renewed' });
    expect(auth.refresh).toHaveBeenCalledWith('refresh');
    expect(response.cookie).toHaveBeenCalledWith(REFRESH_COOKIE, 'rotated-refresh', expect.objectContaining({ httpOnly: true }));
    expect(response.cookie).not.toHaveBeenCalledWith(CSRF_COOKIE, expect.anything(), expect.anything());
  });

  it('clears browser cookies when a refresh session has been revoked', async () => {
    auth.refresh.mockRejectedValueOnce(new UnauthorizedException('private token detail'));
    const request = { headers: { origin: 'http://localhost:3000', cookie: `${REFRESH_COOKIE}=revoked; ${CSRF_COOKIE}=csrf`, 'x-csrf-token': 'csrf' } };
    await expect(controller.refresh('', request as any, response)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(response.clearCookie).toHaveBeenCalledWith(REFRESH_COOKIE, expect.objectContaining({ httpOnly: true, path: '/api/v1/auth' }));
    expect(response.clearCookie).toHaveBeenCalledWith(CSRF_COOKIE, expect.objectContaining({ httpOnly: false, path: '/api/v1/auth' }));
  });

  it('revokes mobile sessions and clears cookies on logout', async () => {
    await expect(controller.logout('mobile-refresh', { headers: {} } as any, response)).resolves.toEqual({ success: true });
    expect(auth.logout).toHaveBeenCalledWith('mobile-refresh');
    expect(response.clearCookie).toHaveBeenCalledTimes(2);
  });

  it('rejects untrusted origins and rate limits repeated login attempts', async () => {
    await expect(controller.login({ identifier: 'u', password: 'p' } as any, {
      ip: '192.0.2.12', headers: { origin: 'https://attacker.example' },
    } as any, response)).rejects.toMatchObject({ status: 403 });

    const throttled = new AuthController({ ...auth, login: jest.fn().mockRejectedValue(new UnauthorizedException()) });
    const request = { ip: '192.0.2.13', headers: {} } as any;
    await Promise.all(Array.from({ length: 10 }, () => throttled.login({ identifier: 'same-account', password: 'wrong' } as any, request, response).catch(() => undefined)));
    await expect(throttled.login({ identifier: 'same-account', password: 'wrong' } as any, request, response)).rejects.toMatchObject({ status: 429 });
    expect(response.setHeader).toHaveBeenCalledWith('Retry-After', expect.any(String));
  });

  it('rate limits refresh requests by the trusted request IP', async () => {
    const limited = new AuthController(auth);
    const request = { ip: '192.0.2.14', headers: {} } as any;
    await Promise.all(Array.from({ length: 60 }, () => limited.refresh('', request, response).catch(() => undefined)));
    await expect(limited.refresh('', request, response)).rejects.toMatchObject({ status: 429 });
    expect(response.setHeader).toHaveBeenCalledWith('Retry-After', expect.any(String));
  });
});
