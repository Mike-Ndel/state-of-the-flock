import { SetMetadata } from '@nestjs/common';

export const PERMISSIONS_KEY = 'permissions';

/**
 * Marks the minimum set of permission keys required to reach a route.
 * Enforced by PermissionsGuard — never trust frontend button-hiding alone.
 * AND semantics: every listed permission is required.
 *
 * Usage: @RequirePermissions('user:create')
 */
export const RequirePermissions = (...permissions: string[]) =>
  SetMetadata(PERMISSIONS_KEY, permissions);
