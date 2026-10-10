import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PERMISSIONS_KEY } from '../decorators/permissions.decorator';
import { ANY_PERMISSIONS_KEY } from '../decorators/require-any-permission.decorator';
import { AuthenticatedUser } from '../types/authenticated-user.type';

/**
 * This guard is the actual enforcement mechanism behind "no public
 * registration" / "Super Admin is the only one who creates accounts".
 * It runs on the backend for every request carrying @RequirePermissions(...)
 * or @RequireAnyPermission(...), regardless of what the frontend shows.
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredAll = this.reflector.getAllAndOverride<string[]>(PERMISSIONS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const requiredAny = this.reflector.getAllAndOverride<string[]>(ANY_PERMISSIONS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if ((!requiredAll || requiredAll.length === 0) && (!requiredAny || requiredAny.length === 0)) {
      return true;
    }

    const request = context.switchToHttp().getRequest();
    const user: AuthenticatedUser | undefined = request.user;

    if (!user) {
      throw new ForbiddenException('Not authenticated.');
    }

    if (requiredAll && requiredAll.length > 0) {
      const hasAll = requiredAll.every((perm) => user.permissions.includes(perm));
      if (!hasAll) {
        throw new ForbiddenException(`Missing required permission(s): ${requiredAll.join(', ')}`);
      }
    }

    if (requiredAny && requiredAny.length > 0) {
      const hasAny = requiredAny.some((perm) => user.permissions.includes(perm));
      if (!hasAny) {
        throw new ForbiddenException(
          `Missing at least one of the required permission(s): ${requiredAny.join(', ')}`,
        );
      }
    }

    return true;
  }
}
