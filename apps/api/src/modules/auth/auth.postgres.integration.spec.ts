import { createHash, randomBytes, randomUUID } from 'crypto';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import * as bcrypt from 'bcrypt';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { AuthService } from './auth.service';
import { PrismaService } from '../prisma/prisma.service';

const integrationEnabled = process.env.STF_AUTH_INTEGRATION === '1';
const describePostgres = integrationEnabled ? describe : describe.skip;

function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

describePostgres('Authentication PostgreSQL integration', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let authService: AuthService;
  let jwt: JwtService;
  let userId: string;
  let email: string;
  let baseUrl: string;
  let originalDatabaseUrl: string | undefined;
  let originalJwtSecret: string | undefined;
  const initialPassword = 'Synthetic-Initial-Password-2026!';

  beforeAll(async () => {
    const databaseUrl = process.env.STF_AUTH_INTEGRATION_DATABASE_URL;
    const expectedDatabase = process.env.STF_AUTH_INTEGRATION_DB_NAME;
    const expectedUser = process.env.STF_AUTH_INTEGRATION_DB_USER;
    const expectedPort = process.env.STF_AUTH_INTEGRATION_PORT;
    if (!databaseUrl || !expectedDatabase || !expectedUser || !expectedPort) {
      throw new Error('Authentication PostgreSQL integration requires explicit isolated database variables.');
    }

    const target = new URL(databaseUrl);
    if (
      target.hostname !== '127.0.0.1' ||
      target.port !== expectedPort ||
      target.pathname.slice(1) !== expectedDatabase ||
      target.username !== expectedUser ||
      !expectedDatabase.startsWith('stf_auth_it_')
    ) {
      throw new Error('Refusing authentication integration because the target is not the isolated local test database.');
    }

    originalDatabaseUrl = process.env.DATABASE_URL;
    originalJwtSecret = process.env.JWT_ACCESS_SECRET;
    process.env.DATABASE_URL = databaseUrl;
    process.env.JWT_ACCESS_SECRET = randomBytes(48).toString('hex');

    const [{ Test }, { AppModule }] = await Promise.all([
      import('@nestjs/testing'),
      import('../../app.module'),
    ]);
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.listen(0, '127.0.0.1');

    prisma = app.get(PrismaService);
    authService = app.get(AuthService);
    jwt = app.get(JwtService);
    const address = app.getHttpServer().address();
    if (!address || typeof address === 'string') throw new Error('Could not determine the isolated API test port.');
    baseUrl = `http://127.0.0.1:${address.port}/api/v1`;

    const [identity] = await prisma.$queryRaw<Array<{ db_name: string; db_user: string }>>`
      SELECT current_database() AS db_name, current_user AS db_user
    `;
    if (identity?.db_name !== expectedDatabase || identity?.db_user !== expectedUser) {
      throw new Error('Connected PostgreSQL identity does not match the isolated authentication test target.');
    }

    const role = await prisma.role.upsert({
      where: { name: 'SUPER_ADMIN' },
      update: {},
      create: { name: 'SUPER_ADMIN' },
    });
    const permission = await prisma.permission.upsert({
      where: { key: 'service:manage' },
      update: {},
      create: { key: 'service:manage' },
    });
    await prisma.rolePermission.upsert({
      where: { roleId_permissionId: { roleId: role.id, permissionId: permission.id } },
      update: {},
      create: { roleId: role.id, permissionId: permission.id },
    });

    const suffix = randomUUID().replace(/-/g, '');
    email = `auth-it-${suffix}@example.test`;
    const user = await prisma.user.create({
      data: {
        email,
        passwordHash: await bcrypt.hash(initialPassword, 4),
        roleId: role.id,
        isActive: true,
        mustChangePassword: true,
        createdById: 'auth-postgres-integration',
      },
    });
    userId = user.id;
  }, 30000);

  afterAll(async () => {
    if (prisma && userId) {
      await prisma.session.deleteMany({ where: { userId } });
      await prisma.auditLog.deleteMany({ where: { userId } });
      await prisma.user.deleteMany({ where: { id: userId } });
    }
    if (app) await app.close();
    if (originalDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = originalDatabaseUrl;
    if (originalJwtSecret === undefined) delete process.env.JWT_ACCESS_SECRET;
    else process.env.JWT_ACCESS_SECRET = originalJwtSecret;
  });

  async function get(path: string, accessToken?: string): Promise<Response> {
    return fetch(`${baseUrl}${path}`, {
      headers: accessToken ? { authorization: `Bearer ${accessToken}` } : {},
    });
  }

  async function post(path: string, body: unknown, accessToken?: string): Promise<Response> {
    return fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
      },
      body: JSON.stringify(body),
    });
  }

  it('stores no raw refresh token and rotates a valid token exactly once', async () => {
    const issued = await authService.login(email, initialPassword, 'auth-integration-test', '127.0.0.1');
    const stored = await prisma.session.findUnique({
      where: { refreshTokenHash: hashToken(issued.refreshToken) },
    });
    expect(stored).not.toBeNull();
    expect(stored?.refreshTokenHash).not.toBe(issued.refreshToken);
    expect(await prisma.session.findFirst({ where: { refreshTokenHash: issued.refreshToken } })).toBeNull();

    const rotated = await authService.refresh(issued.refreshToken);
    expect(rotated.refreshToken).not.toBe(issued.refreshToken);
    expect(await prisma.session.findUnique({
      where: { refreshTokenHash: hashToken(rotated.refreshToken) },
    })).not.toBeNull();
    expect(await prisma.session.findUnique({
      where: { refreshTokenHash: hashToken(issued.refreshToken) },
    })).toBeNull();
    await expect(authService.refresh(issued.refreshToken)).rejects.toThrow();
  });

  it('rejects an invalid refresh token', async () => {
    await expect(authService.refresh(randomBytes(48).toString('hex'))).rejects.toThrow();
  });

  it('rejects an expired refresh session', async () => {
    const token = randomBytes(48).toString('hex');
    await prisma.session.create({
      data: {
        userId,
        refreshTokenHash: hashToken(token),
        expiresAt: new Date(Date.now() - 1000),
      },
    });

    await expect(authService.refresh(token)).rejects.toThrow();
  });

  it('rejects a revoked refresh session', async () => {
    const token = randomBytes(48).toString('hex');
    await prisma.session.create({
      data: {
        userId,
        refreshTokenHash: hashToken(token),
        expiresAt: new Date(Date.now() + 60_000),
        revokedAt: new Date(),
      },
    });

    await expect(authService.refresh(token)).rejects.toThrow();
  });

  it('revokes a session on logout and rejects its token afterwards', async () => {
    const token = randomBytes(48).toString('hex');
    const session = await prisma.session.create({
      data: {
        userId,
        refreshTokenHash: hashToken(token),
        expiresAt: new Date(Date.now() + 60_000),
      },
    });

    await authService.logout(token);
    expect((await prisma.session.findUniqueOrThrow({ where: { id: session.id } })).revokedAt).not.toBeNull();
    await expect(authService.refresh(token)).rejects.toThrow();
  });

  it('blocks direct business API access until the authenticated user changes their password', async () => {
    const accessToken = jwt.sign({ sub: userId });
    const blocked = await get('/services', accessToken);
    expect(blocked.status).toBe(403);

    const profileBefore = await get('/auth/me', accessToken);
    expect(profileBefore.status).toBe(200);
    expect((await profileBefore.json() as { mustChangePassword: boolean }).mustChangePassword).toBe(true);

    const newPassword = 'Synthetic-Replacement-Password-2026!';
    const changed = await post('/auth/change-password', {
      currentPassword: initialPassword,
      newPassword,
    }, accessToken);
    expect(changed.status).toBe(201);
    expect(await changed.json()).toEqual({ success: true });

    const profileAfter = await get('/auth/me', accessToken);
    expect((await profileAfter.json() as { mustChangePassword: boolean }).mustChangePassword).toBe(false);
    const restored = await get('/services', accessToken);
    expect(restored.status).toBe(200);
    await expect(authService.login(email, newPassword)).resolves.toMatchObject({ mustChangePassword: false });
  });

  it('uses the migration to revoke pre-hash active sessions', async () => {
    const legacyToken = randomBytes(48).toString('hex');
    const legacy = await prisma.session.create({
      data: {
        userId,
        refreshTokenHash: legacyToken,
        expiresAt: new Date(Date.now() + 60_000),
      },
    });
    const migration = readFileSync(
      resolve(__dirname, '../../../prisma/migrations/20261211200000_revoke_legacy_refresh_sessions/migration.sql'),
      'utf8',
    );

    await prisma.$executeRawUnsafe(migration);

    const invalidated = await prisma.session.findUniqueOrThrow({ where: { id: legacy.id } });
    expect(invalidated.revokedAt).not.toBeNull();
    expect(invalidated.refreshTokenHash).toBe(`legacy-revoked:${legacy.id}`);
    expect(invalidated.refreshTokenHash).not.toContain(legacyToken);
    await expect(authService.refresh(legacyToken)).rejects.toThrow();
  });
});
