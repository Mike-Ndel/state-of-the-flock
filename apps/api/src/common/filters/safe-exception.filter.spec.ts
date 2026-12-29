import { HttpException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { SafeExceptionFilter } from './safe-exception.filter';

describe('SafeExceptionFilter', () => {
  const response = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  const request = { method: 'GET', path: '/api/v1/example', route: { path: '/example' } };
  const host: any = { switchToHttp: () => ({ getRequest: () => request, getResponse: () => response }) };

  beforeEach(() => { jest.clearAllMocks(); });

  it('does not expose unexpected error messages or stacks', () => {
    const priorWrite = process.stderr.write;
    const logged: string[] = [];
    process.stderr.write = ((chunk: string | Uint8Array) => { logged.push(String(chunk)); return true; }) as any;
    try {
      new SafeExceptionFilter().catch(new Error('postgres password=secret'), host);
      expect(response.status).toHaveBeenCalledWith(500);
      expect(response.json).toHaveBeenCalledWith({ statusCode: 500, message: 'Internal server error' });
      expect(logged.join('')).not.toContain('postgres password=secret');
      expect(logged.join('')).not.toContain('stack');
      expect(JSON.parse(logged[0])).toMatchObject({ event: 'http_request_failed', route: '/example', statusCode: 500 });
    } finally {
      process.stderr.write = priorWrite;
    }
  });

  it('does not log auth headers, cookies, passwords, or token-like error details', () => {
    const priorWrite = process.stderr.write;
    const logged: string[] = [];
    process.stderr.write = ((chunk: string | Uint8Array) => { logged.push(String(chunk)); return true; }) as any;
    const requestWithCredentials = {
      ...request,
      headers: {
        authorization: 'Bearer synthetic-access-token',
        cookie: 'stf_refresh=synthetic-refresh-token',
        'x-refresh-token': 'synthetic-header-refresh-token',
      },
      body: { password: 'synthetic-password' },
    };
    const credentialHost: any = {
      switchToHttp: () => ({ getRequest: () => requestWithCredentials, getResponse: () => response }),
    };
    try {
      new SafeExceptionFilter().catch(
        new Error('authorization=synthetic-access-token password=synthetic-password'),
        credentialHost,
      );
      const logOutput = logged.join('');
      expect(logOutput).not.toContain('synthetic-access-token');
      expect(logOutput).not.toContain('synthetic-refresh-token');
      expect(logOutput).not.toContain('synthetic-header-refresh-token');
      expect(logOutput).not.toContain('synthetic-password');
    } finally {
      process.stderr.write = priorWrite;
    }
  });

  it('preserves safe Nest HTTP exception responses', () => {
    new SafeExceptionFilter().catch(new HttpException('Invalid credentials.', 401), host);
    expect(response.status).toHaveBeenCalledWith(401);
    expect(response.json).toHaveBeenCalledWith('Invalid credentials.');
  });

  it('logs only allowlisted Prisma diagnostics and sanitized application frames', () => {
    const priorWrite = process.stderr.write;
    const logged: string[] = [];
    process.stderr.write = ((chunk: string | Uint8Array) => { logged.push(String(chunk)); return true; }) as any;
    try {
      const error = new Prisma.PrismaClientKnownRequestError('secret personal data and database url', {
        code: 'P2002', clientVersion: 'test',
        meta: { modelName: 'MigrationBatch', target: 'sourceFingerprint', constraint: ['sensitive', 'array'], databaseUrl: 'postgres://secret', personalData: 'private' },
      }) as Prisma.PrismaClientKnownRequestError & { diagnosticOperation: string };
      error.diagnosticOperation = 'migration_batch_create';
      error.stack = 'PrismaClientKnownRequestError: secret personal data\n    at persistDryRun (C:\\repo\\apps\\api\\src\\modules\\migration\\migration.service.ts:140:22)\n    at hidden (C:\\repo\\apps\\api\\src\\modules\\migration\\migration.service.ts:1:1)';
      new SafeExceptionFilter().catch(error, host);
      const output = logged.join('');
      const event = JSON.parse(logged[0]);
      expect(event).toMatchObject({ event: 'prisma_request_failed', prismaCode: 'P2002', operation: 'migration_batch_create', prismaMeta: { modelName: 'MigrationBatch', target: 'sourceFingerprint' } });
      expect(event.applicationFrames).toEqual([
        'persistDryRun (apps/api/src/modules/migration/migration.service.ts:140:22)',
        'hidden (apps/api/src/modules/migration/migration.service.ts:1:1)',
      ]);
      expect(output).not.toContain('secret personal data');
      expect(output).not.toContain('postgres://secret');
      expect(output).not.toContain('private');
      expect(output).not.toContain('databaseUrl');
      expect(output).not.toContain('sensitive');
      expect(response.status).toHaveBeenCalledWith(500);
      expect(response.json).toHaveBeenCalledWith({ statusCode: 500, message: 'Internal server error' });
    } finally {
      process.stderr.write = priorWrite;
    }
  });
});
