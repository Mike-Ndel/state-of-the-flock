import { SetMetadata } from '@nestjs/common';

export const ANY_PERMISSIONS_KEY = 'anyPermissions';

/**
 * OR semantics, as opposed to @RequirePermissions' AND semantics.
 * Use this when a route is reachable by multiple role tiers that each hold
 * a *different* permission for "the same" action at different scope
 * granularity — e.g. SUPER_ADMIN holds `area:view:all`, OVERSEER holds
 * `area:view:own`, and either is sufficient to reach the endpoint (the
 * actual row-level filtering then happens via scope.util, not here).
 */
export const RequireAnyPermission = (...permissions: string[]) =>
  SetMetadata(ANY_PERMISSIONS_KEY, permissions);
