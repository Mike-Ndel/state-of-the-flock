import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus } from '@nestjs/common';
import { Request, Response } from 'express';

@Catch()
export class SafeExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();
    const isHttpException = exception instanceof HttpException;
    const status = isHttpException ? exception.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;

    if (status === HttpStatus.UNAUTHORIZED || status === HttpStatus.TOO_MANY_REQUESTS || status >= 500) {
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
