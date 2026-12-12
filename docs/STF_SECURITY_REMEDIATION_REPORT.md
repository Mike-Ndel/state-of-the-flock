# STF Security Remediation Report

**Date:** 2026-12-11<br>
**Scope:** Local source and isolated synthetic PostgreSQL testing only<br>
**Verdict:** **ALL CRITICAL SECURITY FINDINGS RESOLVED**

No commit, push, merge, PR, deployment, Render access, or staging/production database access occurred. Existing worktree changes were preserved. All database migrations and writes in this remediation were performed against a newly created local test database, which was removed after testing.

## 1. Refresh-token storage — Critical

**Root cause:** `Session.refreshToken` stored the bearer credential directly, and refresh/logout queried by that raw value. A successful refresh did not rotate the credential.

**Fix:**

- `Session.refreshTokenHash` now maps to the existing database column, avoiding a schema column rename.
- New 48-byte random refresh tokens are stored as SHA-256 hashes.
- Refresh and logout hash the presented credential before lookup.
- Refresh atomically replaces the stored hash and returns the replacement token only through the intended token response. Browser refresh rotates the HttpOnly cookie and returns only the access token; non-browser clients receive the replacement token in the response body.
- The new migration revokes all pre-migration sessions and overwrites their plaintext token values with unique, non-secret markers. It does not modify user accounts, passwords, or audit history.

**Existing-session impact:** All sessions that exist when this migration is applied must authenticate again. Their stored plaintext refresh credentials are invalidated and scrubbed. User accounts and passwords are unchanged; users sign in with their existing credentials, and accounts still marked for a required password change will be prompted to change it.

**Regression coverage:** Refresh rotation, invalid/expired/revoked token rejection, old-token reuse, logout revocation, and absence of raw persisted token values are covered by unit and PostgreSQL integration tests.

## 2. Forced password change — Critical

**Root cause:** `mustChangePassword` was sent to clients but was not part of the backend JWT guard decision.

**Fix:** The JWT strategy now places the persisted flag on the authenticated principal. `JwtAuthGuard` rejects protected business routes for flagged accounts, except explicitly marked `auth/me` and `auth/change-password` operations. Password updates clear the flag, revoke sessions, and write the password-change audit event in one transaction. Login, CSRF, refresh, and logout remain available as authentication operations.

**Regression coverage:** Unit tests cover all four supported roles, allow/deny paths, and unauthenticated requests. Isolated PostgreSQL HTTP tests verify a flagged user is denied direct service API access, can change the password, sees the flag cleared, regains service access, and can authenticate with the new password. The existing frontend login redirect test also passes.

## 3. Services read authorization — High

**Root cause:** The audit described a missing permission. Inspection of the current worktree found `GET /services` already guarded by the existing permissions `service:manage`, `governor:view:own`, or `attendance:record`; these match the supported admin and service-selection workflows. No new permission was introduced and no authorization was weakened.

**Fix and tests:** Kept the existing route authorization and added positive tests for Super Admin, Overseer, Governor, and Leader permission paths, plus a negative authenticated-user case. The PostgreSQL HTTP test also confirms forced-change accounts cannot use the route until permitted.

## 4. Overseer audit access — High

**Root cause:** The route required only global audit permission, conflicting with the seeded `audit:view:own_area` permission.

**Fix:**

- The route accepts either global audit permission or the own-Area permission.
- Super Admin global access requires the Super Admin role, `ALL` scope, and `audit:view:all`.
- Overseer access requires the Overseer role, `AREA` scope, and `audit:view:own_area`.
- Server-side query conditions are derived only from the authenticated Area scope and its current Governors, Bacentas, People, sessions, follow-ups, and assigned users. Client filters are ANDed with this scope and cannot broaden it.
- Audit filter options are subject to the same Area restriction. The dashboard-wide activity feed remains Super Admin-only.

**Regression coverage:** Tests verify global Super Admin access, server-side own-Area query constraints, restrictive client filters, scoped filter options, and denial for Governor and Leader roles.

**Limitation:** Audit rows do not snapshot the Area at event time. Overseer visibility for person/unit events follows the entities’ current organizational assignments; historical Area membership is not reconstructable without a broader audit-schema/history change.

## 5. Development log exposure

**Root cause:** The observed token was printed in a React/Next.js Fast Refresh diagnostic while hook dependency-array lengths changed during live editing. The diagnostic included dependency values; it did not originate from API request logging or the application exception filter. Normal login/refresh operations do not log token or password values.

**Fix and tests:** The API exception filter logs only status, method, route template, and error type; it does not serialize request headers, cookies, bodies, exception messages, or stacks. A regression test asserts synthetic access tokens, refresh tokens, passwords, cookies, and authorization values are absent from its output. No broad console interception was added, to avoid hiding useful React diagnostics.

**Operational limitation:** During development, avoid changing hook dependency-array length while an authenticated page is kept alive under Fast Refresh. Restart/reload the local page when making such hook changes. The underlying framework diagnostic is not an application logger and is not suppressed.

## 6. Files changed

### Implementation and migration

- `apps/api/prisma/schema.prisma`
- `apps/api/prisma/migrations/20261211200000_revoke_legacy_refresh_sessions/migration.sql`
- `apps/api/src/modules/auth/auth.service.ts`
- `apps/api/src/modules/auth/auth.controller.ts`
- `apps/api/src/modules/auth/auth-http-security.ts`
- `apps/api/src/modules/auth/strategies/jwt.strategy.ts`
- `apps/api/src/common/decorators/allow-forced-password-change.decorator.ts`
- `apps/api/src/common/guards/jwt-auth.guard.ts`
- `apps/api/src/common/types/authenticated-user.type.ts`
- `apps/api/src/modules/audit/audit.controller.ts`
- `apps/api/src/modules/audit/audit.service.ts`

The existing `GET /services` permission decorator was inspected and retained; it did not need an implementation change.

### Regression tests

- `apps/api/src/modules/auth/auth.service.spec.ts`
- `apps/api/src/modules/auth/auth.controller.spec.ts`
- `apps/api/src/modules/auth/auth.postgres.integration.spec.ts`
- `apps/api/src/common/guards/jwt-auth.guard.spec.ts`
- `apps/api/src/common/filters/safe-exception.filter.spec.ts`
- `apps/api/src/modules/audit/audit.service.spec.ts`
- `apps/api/src/modules/audit/audit.controller.spec.ts`
- `apps/api/src/modules/church-services/church-services.controller.spec.ts`

## 7. Validation results

| Validation | Result |
|---|---|
| Full API unit suite | **PASS** — 287 tests passed; 33 integration tests skipped by default. |
| Focused security unit suite after final changes | **PASS** — 49 tests passed; 7 PostgreSQL tests skipped in this non-integration run. |
| Authentication PostgreSQL integration | **PASS** — 7 tests passed against an isolated database on local port 60184. |
| Prisma client generation | **PASS** |
| API production build after final changes | **PASS** |
| Frontend login redirect test | **PASS** — 5 tests passed. |
| Frontend service-selection workflows | **PASS** — 20 tests passed across Gathering, Leaders, and Organization pages. |
| Frontend typecheck | **PASS** |
| Frontend production build | **PASS** |
| `git diff --check` | **PASS** — no whitespace errors; existing LF/CRLF conversion warnings remain. |

The integration test verified the target database name, user, localhost address, and expected port before connecting. It applied migrations, ran only synthetic tests, then dropped that exact database and temporary role. The normal development database was not used for writes.

## 8. Remaining limitations

- Overseer audit history is scoped against current organizational assignments, not a historical Area snapshot.
- The existing Audit Logs screen remains in the Super Admin UI; this remediation enables and confines the Overseer API access but does not add an Overseer-facing page or navigation entry.
- The one-off React Fast Refresh dependency diagnostic can include runtime dependency values during hook-list edits; it is not produced by normal application logging. Broadly suppressing it would hide useful diagnostics.
- No production or staging rollout was performed. Deploying the migration will invalidate existing sessions and require users to sign in again.

No staging preparation or remote-environment work was performed.
