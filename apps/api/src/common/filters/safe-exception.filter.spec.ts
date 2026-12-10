import { HttpException } from '@nestjs/common';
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

  it('preserves safe Nest HTTP exception responses', () => {
    new SafeExceptionFilter().catch(new HttpException('Invalid credentials.', 401), host);
    expect(response.status).toHaveBeenCalledWith(401);
    expect(response.json).toHaveBeenCalledWith('Invalid credentials.');
  });
});
