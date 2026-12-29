import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Request, Response } from 'express';

const SAFE_PRISMA_META_KEYS = new Set(['modelName', 'target', 'constraint']);
const SAFE_PRISMA_OPERATION_LABELS = new Set([
  'migration_batch_create',
  'person_review_items_create_many',
  'bacenta_pair_review_items_create_many',
  'migration_audit_log_create',
]);

function safePrismaMetadata(meta: unknown): Record<string, string | number | boolean | null> {
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return {};
  const safe: Record<string, string | number | boolean | null> = {};
  for (const key of SAFE_PRISMA_META_KEYS) {
    const value = (meta as Record<string, unknown>)[key];
    if (value === null || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value))) {
      safe[key] = value;
    } else if (typeof value === 'string' && value.length <= 120 && /^[A-Za-z0-9_.-]+$/.test(value)) {
      safe[key] = value;
    }
  }
  return safe;
}

function safeApplicationFrames(stack: unknown): string[] {
  if (typeof stack !== 'string') return [];
  return stack.split('\n').slice(1).flatMap((line) => {
    const match = line.match(/\bat (?:async )?([A-Za-z0-9_.<>]+) \((?:.*?[\\/])?apps[\\/]api[\\/]src[\\/]([A-Za-z0-9_./\\-]+\.ts):(\d+):(\d+)\)$/);
    return match ? [`${match[1]} (apps/api/src/${match[2].replace(/\\/g, '/')}:${match[3]}:${match[4]})`] : [];
  }).slice(0, 5);
}

@Catch()
export class SafeExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();
    const isHttpException = exception instanceof HttpException;
    const status = isHttpException ? exception.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;

    if (status === HttpStatus.UNAUTHORIZED || status === HttpStatus.TOO_MANY_REQUESTS || status >= 500) {
      const isPrismaKnownError = exception instanceof Prisma.PrismaClientKnownRequestError;
      const diagnosticOperation = isPrismaKnownError
        ? (exception as Prisma.PrismaClientKnownRequestError & { diagnosticOperation?: string }).diagnosticOperation
        : undefined;
      const log = {
        timestamp: new Date().toISOString(),
        level: status >= 500 ? 'error' : 'warn',
        event: status === HttpStatus.UNAUTHORIZED ? 'authentication_failed'
          : status === HttpStatus.TOO_MANY_REQUESTS ? 'authentication_rate_limited'
            : 'http_request_failed',
        statusCode: status,
        method: request.method,
        route: request.route?.path ?? 'unmatched_route',
        errorType: exception instanceof Error ? exception.name : 'UnknownError',
        ...(isPrismaKnownError ? {
          event: 'prisma_request_failed',
          prismaCode: exception.code,
          ...(diagnosticOperation && SAFE_PRISMA_OPERATION_LABELS.has(diagnosticOperation) ? { operation: diagnosticOperation } : {}),
          prismaMeta: safePrismaMetadata(exception.meta),
          applicationFrames: safeApplicationFrames(exception.stack),
        } : {}),
      };
      process.stderr.write(`${JSON.stringify(log)}\n`);
    }

    if (status >= 500) {
      response.status(status).json({ statusCode: status, message: 'Internal server error' });
      return;
    }

    const body = isHttpException ? exception.getResponse() : { statusCode: status, message: 'Request failed.' };
    response.status(status).json(body);
  }
}
