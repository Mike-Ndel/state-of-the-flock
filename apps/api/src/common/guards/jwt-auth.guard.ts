import { ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { ALLOW_FORCED_PASSWORD_CHANGE_KEY } from '../decorators/allow-forced-password-change.decorator';
import { AuthenticatedUser } from '../types/authenticated-user.type';

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  constructor(private readonly reflector: Reflector) {
    super();
  }

  handleRequest<TUser = AuthenticatedUser>(
    err: unknown,
    user: TUser | null | undefined,
    _info: unknown,
    context: ExecutionContext,
    _status?: unknown,
  ): TUser {
    if (err) throw err;
    if (!user) throw new UnauthorizedException();

    const mayChangePassword = this.reflector.getAllAndOverride<boolean>(ALLOW_FORCED_PASSWORD_CHANGE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (requiresForcedPasswordChange(user) && !mayChangePassword) {
      throw new ForbiddenException('Change your password before accessing this resource.');
    }

    return user;
  }
}

function requiresForcedPasswordChange(user: unknown): boolean {
  return typeof user === 'object' &&
    user !== null &&
    'mustChangePassword' in user &&
    user.mustChangePassword === true;
}
