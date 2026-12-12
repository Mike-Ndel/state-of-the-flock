import { ForbiddenException } from '@nestjs/common';
import { CookieOptions, Request, Response } from 'express';
import { randomBytes, timingSafeEqual } from 'crypto';
import { getTrustedWebOrigin } from '../../config/web-origin';

export const REFRESH_COOKIE = 'stf_refresh';
export const CSRF_COOKIE = 'stf_csrf';
const AUTH_COOKIE_PATH = '/api/v1/auth';
const REFRESH_COOKIE_MAX_AGE = 30 * 24 * 60 * 60 * 1000;

export function createCsrfToken(): string {
  return randomBytes(32).toString('hex');
}

export function isTrustedOrigin(request: Request, required = false): boolean {
  const origin = request.headers.origin;
  if (!origin) {
    if (required) throw new ForbiddenException('A trusted browser origin is required.');
    return false;
  }
  if (origin !== getTrustedWebOrigin()) throw new ForbiddenException('Untrusted request origin.');
  return true;
}

export function getRequestCookie(request: Request, name: string): string | null {
  const cookieHeader = request.headers.cookie;
  if (!cookieHeader) return null;
  const matches: string[] = [];
  for (const entry of cookieHeader.split(';')) {
    const separator = entry.indexOf('=');
    if (separator < 0 || entry.slice(0, separator).trim() !== name) continue;
    try {
      matches.push(decodeURIComponent(entry.slice(separator + 1).trim()));
    } catch {
      return null;
    }
  }
  return matches.length === 1 ? matches[0] : null;
}

export function assertCsrf(request: Request): void {
  isTrustedOrigin(request, true);
  const cookieToken = getRequestCookie(request, CSRF_COOKIE);
  const headerValue = request.headers['x-csrf-token'];
  const headerToken = Array.isArray(headerValue) ? null : headerValue;
  if (!cookieToken || !headerToken) throw new ForbiddenException('CSRF validation failed.');
  const cookieBytes = Buffer.from(cookieToken);
  const headerBytes = Buffer.from(headerToken);
  if (cookieBytes.length !== headerBytes.length || !timingSafeEqual(cookieBytes, headerBytes)) {
    throw new ForbiddenException('CSRF validation failed.');
  }
}

function cookieOptions(httpOnly: boolean, env: NodeJS.ProcessEnv = process.env): CookieOptions {
  const secure = env.NODE_ENV === 'production';
  const sameSite = env.AUTH_COOKIE_SAME_SITE?.toLowerCase() ?? (secure ? 'none' : 'lax');
  if (!['strict', 'lax', 'none'].includes(sameSite)) throw new Error('AUTH_COOKIE_SAME_SITE must be strict, lax, or none.');
  if (sameSite === 'none' && !secure) throw new Error('SameSite=None auth cookies require production HTTPS.');
  return { httpOnly, secure, sameSite: sameSite as CookieOptions['sameSite'], path: AUTH_COOKIE_PATH };
}

export function validateAuthCookieConfiguration(env: NodeJS.ProcessEnv = process.env): void {
  cookieOptions(true, env);
}

export function setCsrfCookie(response: Response, csrfToken: string): void {
  response.cookie(CSRF_COOKIE, csrfToken, {
    ...cookieOptions(false),
    maxAge: REFRESH_COOKIE_MAX_AGE,
  });
}

export function setAuthCookies(response: Response, refreshToken: string, csrfToken: string): void {
  setRefreshCookie(response, refreshToken);
  setCsrfCookie(response, csrfToken);
}

export function setRefreshCookie(response: Response, refreshToken: string): void {
  response.cookie(REFRESH_COOKIE, refreshToken, {
    ...cookieOptions(true),
    maxAge: REFRESH_COOKIE_MAX_AGE,
  });
}

export function clearAuthCookies(response: Response): void {
  response.clearCookie(REFRESH_COOKIE, cookieOptions(true));
  response.clearCookie(CSRF_COOKIE, cookieOptions(false));
}
