import { Body, Controller, Get, Headers, HttpException, HttpStatus, Post, Req, Res, UnauthorizedException, UseGuards } from '@nestjs/common';
import { Request, Response } from 'express';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AllowForcedPasswordChange } from '../../common/decorators/allow-forced-password-change.decorator';
import { AuthenticatedUser } from '../../common/types/authenticated-user.type';
import { assertCsrf, clearAuthCookies, createCsrfToken, getRequestCookie, isTrustedOrigin, REFRESH_COOKIE, setAuthCookies, setCsrfCookie, setRefreshCookie } from './auth-http-security';
import { AuthRateLimiter } from './auth-rate-limiter';

@Controller('auth')
export class AuthController {
  private readonly rateLimiter = new AuthRateLimiter();

  constructor(private readonly authService: AuthService) {}

  @Post('login')
  async login(@Body() dto: LoginDto, @Req() req: Request, @Res({ passthrough: true }) response: Response) {
    const browserOrigin = isTrustedOrigin(req);
    this.consumeLimit(response, 'login-ip', req.ip ?? 'unknown', 30, 15 * 60 * 1000);
    this.consumeLimit(response, 'login-identifier', `${req.ip ?? 'unknown'}\0${dto.identifier.trim().toLowerCase()}`, 10, 15 * 60 * 1000);
    const result = await this.authService.login(dto.identifier, dto.password, req.headers['user-agent'], req.ip);
    if (!browserOrigin) return result; // Preserve the explicit token-body contract for mobile/non-browser clients.

    const csrfToken = createCsrfToken();
    setAuthCookies(response, result.refreshToken, csrfToken);
    return { accessToken: result.accessToken, mustChangePassword: result.mustChangePassword, csrfToken };
  }

  @Get('csrf')
  csrf(@Req() req: Request, @Res({ passthrough: true }) response: Response) {
    isTrustedOrigin(req, true);
    const csrfToken = createCsrfToken();
    setCsrfCookie(response, csrfToken);
    return { csrfToken };
  }

  @Post('refresh')
  async refresh(@Headers('x-refresh-token') headerToken: string, @Req() req: Request, @Res({ passthrough: true }) response: Response) {
    this.consumeLimit(response, 'refresh-ip', req.ip ?? 'unknown', 60, 60 * 1000);
    const cookieToken = getRequestCookie(req, REFRESH_COOKIE);
    if (cookieToken !== null) assertCsrf(req);
    else if (req.headers.origin) isTrustedOrigin(req);
    const refreshToken = cookieToken ?? headerToken;
    if (!refreshToken) throw new UnauthorizedException('Refresh session is invalid or expired.');

    try {
      const result = await this.authService.refresh(refreshToken);
      if (cookieToken !== null) {
        setRefreshCookie(response, result.refreshToken);
        return { accessToken: result.accessToken };
      }
      return result;
    } catch (error) {
      if (error instanceof UnauthorizedException) clearAuthCookies(response);
      throw error;
    }
  }

  @Post('logout')
  async logout(@Headers('x-refresh-token') headerToken: string, @Req() req: Request, @Res({ passthrough: true }) response: Response) {
    const cookieToken = getRequestCookie(req, REFRESH_COOKIE);
    if (cookieToken !== null) assertCsrf(req);
    else if (req.headers.origin) isTrustedOrigin(req);
    const refreshToken = cookieToken ?? headerToken;
    if (refreshToken) await this.authService.logout(refreshToken);
    clearAuthCookies(response);
    return { success: true };
  }

  @UseGuards(JwtAuthGuard)
  @AllowForcedPasswordChange()
  @Post('change-password')
  async changePassword(@CurrentUser() user: AuthenticatedUser, @Body() dto: ChangePasswordDto) {
    await this.authService.changePassword(user.userId, dto.currentPassword, dto.newPassword);
    return { success: true };
  }

  @UseGuards(JwtAuthGuard)
  @AllowForcedPasswordChange()
  @Get('me')
  async me(@CurrentUser() user: AuthenticatedUser) {
    return this.authService.getProfile(user.userId);
  }

  private consumeLimit(response: Response, scope: string, key: string, limit: number, windowMs: number): void {
    const result = this.rateLimiter.consume(scope, key, limit, windowMs);
    if (!result.allowed) {
      response.setHeader('Retry-After', String(result.retryAfterSeconds));
      throw new HttpException('Too many authentication attempts. Please try again later.', HttpStatus.TOO_MANY_REQUESTS);
    }
  }
}
