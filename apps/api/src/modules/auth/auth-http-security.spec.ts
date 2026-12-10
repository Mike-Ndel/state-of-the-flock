import { ForbiddenException } from '@nestjs/common';
import { assertCsrf, getRequestCookie, isTrustedOrigin, REFRESH_COOKIE } from './auth-http-security';

describe('browser auth HTTP security', () => {
  const priorOrigin = process.env.WEB_ORIGIN;
  beforeEach(() => { process.env.WEB_ORIGIN = 'https://web.example.test'; });
  afterAll(() => {
    if (priorOrigin === undefined) delete process.env.WEB_ORIGIN;
    else process.env.WEB_ORIGIN = priorOrigin;
  });

  it('matches only one exact trusted origin', () => {
    expect(isTrustedOrigin({ headers: { origin: 'https://web.example.test' } } as any)).toBe(true);
    expect(() => isTrustedOrigin({ headers: { origin: 'https://web.example.test.attacker.invalid' } } as any)).toThrow(ForbiddenException);
    expect(() => isTrustedOrigin({ headers: {} } as any, true)).toThrow(ForbiddenException);
  });

  it('rejects missing, duplicate, or mismatched CSRF cookie/header pairs', () => {
    expect(getRequestCookie({ headers: { cookie: `${REFRESH_COOKIE}=one; ${REFRESH_COOKIE}=two` } } as any, REFRESH_COOKIE)).toBeNull();
    expect(() => assertCsrf({ headers: { origin: 'https://web.example.test', cookie: 'stf_csrf=one', 'x-csrf-token': 'two' } } as any)).toThrow(ForbiddenException);
    expect(() => assertCsrf({ headers: { origin: 'https://web.example.test', cookie: 'stf_csrf=one' } } as any)).toThrow(ForbiddenException);
  });
});
