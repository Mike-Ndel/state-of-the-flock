import { UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { AuthService } from './auth.service';

describe('AuthService refresh and logout', () => {
  const now = new Date('2026-12-10T12:00:00.000Z');
  let prisma: any;
  let jwt: any;
  let service: AuthService;

  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(now);
    prisma = { session: { findUnique: jest.fn(), updateMany: jest.fn().mockResolvedValue({ count: 1 }) } };
    jwt = { sign: jest.fn().mockReturnValue('new-access-token') };
    service = new AuthService(prisma, jwt);
  });

  afterEach(() => jest.useRealTimers());

  it('issues a new short-lived access token for a valid session without changing its refresh token', async () => {
    prisma.session.findUnique.mockResolvedValue({
      id: 'session-1', userId: 'user-1', refreshToken: 'opaque-refresh', revokedAt: null,
      expiresAt: new Date('2027-01-01T00:00:00.000Z'),
    });

    await expect(service.refresh('opaque-refresh')).resolves.toEqual({ accessToken: 'new-access-token' });
    expect(prisma.session.findUnique).toHaveBeenCalledWith({ where: { refreshToken: 'opaque-refresh' } });
    expect(jwt.sign).toHaveBeenCalledWith({ sub: 'user-1' }, { expiresIn: '15m' });
    expect(prisma.session).not.toHaveProperty('update');
  });

  it('returns a verifiable JWT with the configured short access-token lifetime', async () => {
    const signing = new JwtService({ secret: 'unit-test-only-signing-secret' });
    service = new AuthService(prisma, signing);
    prisma.session.findUnique.mockResolvedValue({
      userId: 'user-1', revokedAt: null, expiresAt: new Date('2027-01-01T00:00:00.000Z'),
    });

    const { accessToken } = await service.refresh('rt');
    const claims = signing.verify<{ sub: string; iat: number; exp: number }>(accessToken);
    expect(claims.sub).toBe('user-1');
    expect(claims.exp - claims.iat).toBe(15 * 60);
  });

  it.each([
    ['unknown', null],
    ['expired', { userId: 'user-1', refreshToken: 'rt', revokedAt: null, expiresAt: new Date('2026-12-10T11:59:59.000Z') }],
    ['revoked', { userId: 'user-1', refreshToken: 'rt', revokedAt: now, expiresAt: new Date('2027-01-01T00:00:00.000Z') }],
  ])('rejects a %s refresh session', async (_label, session) => {
    prisma.session.findUnique.mockResolvedValue(session);
    await expect(service.refresh('rt')).rejects.toBeInstanceOf(UnauthorizedException);
    expect(jwt.sign).not.toHaveBeenCalled();
  });

  it('revokes a session on logout, preventing a later refresh', async () => {
    prisma.session.findUnique.mockResolvedValue({
      userId: 'user-1', revokedAt: now, expiresAt: new Date('2027-01-01T00:00:00.000Z'),
    });

    await service.logout('rt');
    expect(prisma.session.updateMany).toHaveBeenCalledWith({
      where: { refreshToken: 'rt', revokedAt: null }, data: { revokedAt: now },
    });
    await expect(service.refresh('rt')).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
