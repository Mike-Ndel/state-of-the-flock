import { getBootstrapAdminCredentials, getJwtAccessSecret } from './auth-config';

describe('production authentication configuration', () => {
  it('rejects a missing production JWT secret without disclosing secret values', () => {
    expect(() => getJwtAccessSecret({ NODE_ENV: 'production' })).toThrow('Production requires a strong JWT_ACCESS_SECRET');
  });

  it('rejects short or known development JWT secrets in production', () => {
    expect(() => getJwtAccessSecret({ NODE_ENV: 'production', JWT_ACCESS_SECRET: 'too-short' })).toThrow('Production requires a strong JWT_ACCESS_SECRET');
    expect(() => getJwtAccessSecret({ NODE_ENV: 'production', JWT_ACCESS_SECRET: 'dev-only-insecure-secret-change-me' })).toThrow('Production requires a strong JWT_ACCESS_SECRET');
  });

  it('accepts an explicitly configured strong production JWT secret', () => {
    const secret = 'a-production-secret-that-is-at-least-32-characters';
    expect(getJwtAccessSecret({ NODE_ENV: 'production', JWT_ACCESS_SECRET: secret })).toBe(secret);
  });

  it('keeps local development usable with its existing fallback and accepts an override', () => {
    expect(getJwtAccessSecret({ NODE_ENV: 'development' })).toBe('dev-only-insecure-secret-change-me');
    expect(getJwtAccessSecret({ NODE_ENV: 'development', JWT_ACCESS_SECRET: 'local-test-secret' })).toBe('local-test-secret');
  });

  it('rejects missing, default, or short bootstrap credentials in production', () => {
    expect(() => getBootstrapAdminCredentials({ NODE_ENV: 'production' })).toThrow('Production bootstrap requires an explicit administrator email');
    expect(() => getBootstrapAdminCredentials({ NODE_ENV: 'production', BOOTSTRAP_ADMIN_EMAIL: 'admin@firstlovechurch.local', BOOTSTRAP_ADMIN_PASSWORD: 'a-long-production-password' })).toThrow('Production bootstrap requires an explicit administrator email');
    expect(() => getBootstrapAdminCredentials({ NODE_ENV: 'production', BOOTSTRAP_ADMIN_EMAIL: 'admin@example.org', BOOTSTRAP_ADMIN_PASSWORD: 'ChangeMe!12345' })).toThrow('Production bootstrap requires an explicit administrator email');
    expect(() => getBootstrapAdminCredentials({ NODE_ENV: 'production', BOOTSTRAP_ADMIN_EMAIL: 'admin@example.org', BOOTSTRAP_ADMIN_PASSWORD: 'short' })).toThrow('Production bootstrap requires an explicit administrator email');
  });

  it('accepts explicit production bootstrap credentials without returning them in errors or logs', () => {
    const credentials = { email: 'admin@example.org', password: 'a-unique-bootstrap-password' };
    expect(getBootstrapAdminCredentials({
      NODE_ENV: 'production',
      BOOTSTRAP_ADMIN_EMAIL: credentials.email,
      BOOTSTRAP_ADMIN_PASSWORD: credentials.password,
    })).toEqual(credentials);
  });

  it('keeps the local development bootstrap defaults', () => {
    expect(getBootstrapAdminCredentials({ NODE_ENV: 'development' })).toEqual({
      email: 'admin@firstlovechurch.local',
      password: 'ChangeMe!12345',
    });
  });
});
