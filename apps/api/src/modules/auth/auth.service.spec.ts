import { createHash } from 'crypto';
import { UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { AuthService } from './auth.service';

function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

describe('AuthService refresh and logout', () => {
  const now = new Date('2026-12-10T12:00:00.000Z');
  let prisma: any;
  let jwt: any;
  let service: AuthService;

  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(now);
    prisma = {
      session: {
        findUnique: jest.fn(),
        create: jest.fn().mockResolvedValue({}),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      user: { findFirst: jest.fn() },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
    };
    prisma.$transaction = jest.fn(async (callback: (tx: any) => unknown) => callback(prisma));
    jwt = { sign: jest.fn().mockReturnValue('new-access-token') };
    service = new AuthService(prisma, jwt);
  });

  afterEach(() => jest.useRealTimers());

  it('stores only a SHA-256 hash when issuing a refresh token', async () => {
    const passwordHash = await bcrypt.hash('synthetic-password', 4);
    prisma.user.findFirst.mockResolvedValue({
      id: 'user-1',
      passwordHash,
      mustChangePassword: false,
    });

    const result = await service.login('synthetic@example.test', 'synthetic-password');
    const storedHash = prisma.session.create.mock.calls[0][0].data.refreshTokenHash;

    expect(storedHash).toBe(hashToken(result.refreshToken));
    expect(storedHash).not.toBe(result.refreshToken);
    expect(storedHash).toMatch(/^[a-f0-9]{64}$/);
  });

  it('rotates a valid refresh token and persists only the replacement hash', async () => {
    prisma.session.findUnique.mockResolvedValue({
      id: 'session-1',
      userId: 'user-1',
      refreshTokenHash: hashToken('opaque-refresh'),
      revokedAt: null,
      expiresAt: new Date('2027-01-01T00:00:00.000Z'),
    });

    const result = await service.refresh('opaque-refresh');
    const update = prisma.session.updateMany.mock.calls[0][0];

    expect(result).toMatchObject({ accessToken: 'new-access-token' });
    expect(result.refreshToken).not.toBe('opaque-refresh');
    expect(prisma.session.findUnique).toHaveBeenCalledWith({
      where: { refreshTokenHash: hashToken('opaque-refresh') },
    });
    expect(update.where).toMatchObject({
      id: 'session-1',
      refreshTokenHash: hashToken('opaque-refresh'),
      revokedAt: null,
    });
    expect(update.data.refreshTokenHash).toBe(hashToken(result.refreshToken));
    expect(jwt.sign).toHaveBeenCalledWith({ sub: 'user-1' }, { expiresIn: '15m' });
  });

  it('returns a verifiable JWT with the configured short access-token lifetime', async () => {
    const signing = new JwtService({ secret: 'unit-test-only-signing-secret' });
    service = new AuthService(prisma, signing);
    prisma.session.findUnique.mockResolvedValue({
      id: 'session-1',
      userId: 'user-1',
      revokedAt: null,
      expiresAt: new Date('2027-01-01T00:00:00.000Z'),
    });

    const { accessToken } = await service.refresh('rt');
    const claims = signing.verify<{ sub: string; iat: number; exp: number }>(accessToken);
    expect(claims.sub).toBe('user-1');
    expect(claims.exp - claims.iat).toBe(15 * 60);
  });

  it.each([
    ['unknown', null],
    ['expired', {
      id: 'session-1', userId: 'user-1', refreshTokenHash: hashToken('rt'),
      revokedAt: null, expiresAt: new Date('2026-12-10T11:59:59.000Z'),
    }],
    ['revoked', {
      id: 'session-1', userId: 'user-1', refreshTokenHash: hashToken('rt'),
      revokedAt: now, expiresAt: new Date('2027-01-01T00:00:00.000Z'),
    }],
  ])('rejects a %s refresh session', async (_label, session) => {
    prisma.session.findUnique.mockResolvedValue(session);
    await expect(service.refresh('rt')).rejects.toBeInstanceOf(UnauthorizedException);
    expect(jwt.sign).not.toHaveBeenCalled();
    expect(prisma.session.updateMany).not.toHaveBeenCalled();
  });

  it('rejects reuse of the previous token after rotation', async () => {
    prisma.session.findUnique
      .mockResolvedValueOnce({
        id: 'session-1',
        userId: 'user-1',
        refreshTokenHash: hashToken('old-token'),
        revokedAt: null,
        expiresAt: new Date('2027-01-01T00:00:00.000Z'),
      })
      .mockResolvedValueOnce(null);

    const rotated = await service.refresh('old-token');
    await expect(service.refresh('old-token')).rejects.toBeInstanceOf(UnauthorizedException);
    expect(prisma.session.updateMany.mock.calls[0][0].data.refreshTokenHash).toBe(hashToken(rotated.refreshToken));
  });

  it('revokes a session by hashing the presented token', async () => {
    await service.logout('opaque-refresh');
    expect(prisma.session.updateMany).toHaveBeenCalledWith({
      where: { refreshTokenHash: hashToken('opaque-refresh'), revokedAt: null },
      data: { revokedAt: now },
    });
  });
});
