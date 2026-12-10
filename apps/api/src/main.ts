import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { AppModule } from './app.module';
import { getTrustedProxyHops } from './config/web-origin';
import { getTrustedWebOrigin } from './config/web-origin';
import { SafeExceptionFilter } from './common/filters/safe-exception.filter';
import { validateAuthCookieConfiguration } from './modules/auth/auth-http-security';
import { NextFunction, Request, Response } from 'express';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { logger: false });

  const trustedWebOrigin = getTrustedWebOrigin();
  validateAuthCookieConfiguration();
  app.enableCors({
    origin: trustedWebOrigin,
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Token', 'X-Refresh-Token'],
  });

  const proxyHops = getTrustedProxyHops();
  if (proxyHops > 0) {
    const expressApp = app.getHttpAdapter().getInstance() as { set: (name: string, value: number) => void };
    expressApp.set('trust proxy', proxyHops);
  }

  app.use((_request: Request, response: Response, next: NextFunction) => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('X-Frame-Options', 'DENY');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (process.env.NODE_ENV === 'production') response.setHeader('Strict-Transport-Security', 'max-age=31536000');
    next();
  });

  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  app.useGlobalFilters(new SafeExceptionFilter());

  const port = process.env.PORT ?? 4000;
  await app.listen(port);
  process.stdout.write(`${JSON.stringify({ timestamp: new Date().toISOString(), level: 'info', event: 'api_listening', port: Number(port) })}\n`);
}

bootstrap().catch((error: unknown) => {
  process.stderr.write(`${JSON.stringify({ timestamp: new Date().toISOString(), level: 'error', event: 'api_startup_failed', errorType: error instanceof Error ? error.name : 'UnknownError' })}\n`);
  process.exitCode = 1;
});
