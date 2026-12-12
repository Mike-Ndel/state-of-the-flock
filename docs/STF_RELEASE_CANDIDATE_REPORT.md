# STF Release Candidate Closure Report

**Audit date:** 2026-12-12<br>
**Branch:** `restore/recovered-stf`<br>
**HEAD:** `ccc22bb7d3827b3296860b0bf09d305c3f53e8fa`<br>
**Verdict:** **READY FOR GITHUB REVIEW AND STAGING**

No commit, push, merge, pull request, deployment, staging database write, production database write, or Render access occurred. Existing worktree changes were preserved. Remediation and validation used synthetic accounts and records only.

## 1. Release state

- Inspected the complete worktree, existing migrations, source changes, environment examples, build scripts, and the Render Blueprint.
- Confirmed the four Prisma migrations now present:
  - `20260819000000_init`
  - `20261209120000_add_migration_source_fingerprints`
  - `20261210120000_add_follow_up_assignment_and_completion_note`
  - `20261211200000_revoke_legacy_refresh_sessions`
- The legacy-session migration revokes all active pre-cutover sessions and replaces stored refresh-token plaintext values with unique non-secret markers. Deployment of this migration requires existing users to authenticate again.
- The normal development database was not migrated or written to. Every runtime integration database was fresh and isolated.

## 2. Essential workflow findings

### User Management and Leaders

**PASS**

- Super Admin user provisioning UI now exists for Super Admin, Overseer, Governor, and Leader.
- The role scope fields are constrained to the required organizational scope.
- Temporary passwords are returned once and displayed only to the Super Admin provisioning actor.
- Account deactivation UI exists and calls the existing backend session-revocation/deactivation operation.
- Existing Leaders directory provisioning/deactivation workflows remain connected and passed frontend tests.
- Unit/API tests cover role and scope boundaries.

### Organization

**PASS**

- Area, Service, Governor, and Bacenta create/list operations are API-backed.
- Area and Service rename/deactivation UI and backend operations exist.
- Bacenta rename and Governor reassignment UI and backend operations exist.
- Bacenta reassignment creates `GOVERNOR_CHANGE` organizational history and does not move Person records.
- Closing/deactivating a Bacenta, Area, or Service is guarded by active dependents and existing member/account constraints.
- Existing attendance and organization history remain available after reassignment or closure.

### Dashboard

**PASS**

- The Super Admin dashboard is backed by `dashboardApi.adminSummary`.
- KPI values come from database queries.
- Unsupported Member Growth is rendered as `—` and includes an explicit historical-snapshot limitation.
- Unsupported historical attendance expectations and member classification are labeled unavailable rather than fabricated.

### Audit Logs

**PASS**

- Super Admin global access is server-authorized.
- Overseer access is limited to the Overseer's own Area and current related entities.
- Governor and Leader audit access is denied.
- Client filters are ANDed with server-side Area scope.
- Audit list pagination was added with configurable page size and next/previous controls.
- Filter options are also scoped.

### Data Migration

**PASS**

- Existing dry-run, batch history, review-item pagination, approve/reject/keep-separate, and import confirmation remain implemented.
- The migration UI now exposes MERGE resolution and requires a canonical target record key.
- Backend merge target validation, transaction serialization, and import eligibility passed isolated PostgreSQL tests.
- An actual church-data workbook or historical import was not run.

## 3. Security remediation verification

| Finding | Classification | Verification |
|---|---|---|
| Refresh-token plaintext persistence | **PASS** | SHA-256 hashes are persisted, presented tokens are hashed before lookup, successful refresh rotates the session, logout revokes by hash, and the migration revokes and scrubs legacy sessions. |
| Forced password change | **PASS** | JWT principals include `mustChangePassword`; ordinary routes reject forced-change users; password change and profile operations remain permitted; successful change clears the flag and revokes sessions. |
| Service read authorization | **PASS** | Existing `GET /services` permission alternatives cover Super Admin and supported organization/attendance workflows; negative authenticated-user and role tests pass. |
| Overseer audit access | **PASS** | Super Admin global access and Overseer Area-scoped access are separately enforced. |
| Development credential logging | **PASS** | Exception logs contain no headers, bodies, cookies, tokens, passwords, URLs or stacks. The observed Fast Refresh token exposure was traced to React/Next live hook diagnostics, not API logging. |

The migration that revokes legacy refresh sessions is an operational session-invalidation step, not a password or account reset.

## 4. Role-based validation

### Browser validation

**PASS**

Using a fresh isolated synthetic database:

- Super Admin logged in, reached `/admin`, loaded real API-backed KPIs, and provisioned synthetic organization/user records.
- Overseer logged in through the temporary-password flow, changed the password, and reached `/dashboard`.
- Governor logged in through the temporary-password flow, changed the password, and reached `/dashboard`.
- Leader logged in through the temporary-password flow, changed the password, and reached `/dashboard`.
- Synthetic data and role accounts were removed with the exact browser-test database.

### Direct authorization

**PASS**

- Full API unit suite included permission guard, JWT, service authorization, audit authorization, and direct forced-password-change coverage.
- Attendance, People, Migration, and Authentication direct database integration suites passed.
- Follow-up integration rerun was not repeated during this closure because the suite's dedicated fixed database name already existed. The existing database was not assumed disposable and was not dropped or modified.

## 5. Test results

| Check | Result |
|---|---|
| Full API unit suite | **PASS** — 287 passed, 33 integration tests skipped by default. |
| Full frontend suite | **PASS** — 21 suites, 183 tests passed. |
| Frontend typecheck | **PASS** |
| API production build | **PASS** |
| Frontend production build | **PASS** |
| Prisma schema validation | **PASS** |
| `git diff --check` | **PASS** |
| Authentication PostgreSQL integration | **PASS** — 7 tests. |
| Attendance PostgreSQL integration | **PASS** — 7 tests. |
| People PostgreSQL integration | **PASS** — 5 tests. |
| Migration PostgreSQL integration | **PASS** — 5 tests. |
| Follow-up PostgreSQL integration | **BLOCKED** for fresh rerun — dedicated `stf_followup_it_20261210` database already existed; it was not assumed disposable. Previously recorded historical result remains 9 passing tests, but this milestone does not claim a fresh rerun. |

All isolated suites that ran used verified `127.0.0.1:60184` and newly created or positively identified test databases. Isolation databases and roles were removed after their suites.

## 6. Browser console and network

**PASS / limited**

- Super Admin and role login flows loaded real API data.
- Dashboard and login routes returned HTTP 200.
- Next.js displayed transient aborted prefetch/RSC requests during navigation, but no persistent application/API error blocked tested flows.
- Browser console verification was limited to available browser automation and direct route checks; no real staging browser environment was available.

## 7. Staging configuration review

### Required Render services

- `stf-staging-web` — Next.js web service.
- `stf-staging-api` — NestJS API service.
- `stf-staging-db` — private PostgreSQL database.

The checked-in `render.yaml` defines Frankfurt, Node 24.22.1, free plans, exact frontend CORS origin, API health readiness check, private database URL, generated JWT secret, Secure None cookie settings, and trusted proxy hops.

### Build commands

- Web: `npm ci && NEXT_PUBLIC_API_URL="${STF_STAGING_API_URL}/api/v1" npm run build -w @stf/web`
- API: `npm ci --include=dev && npm run build -w @stf/migration-pipeline && npm run prisma:generate -w @stf/api && npm run build -w @stf/api`
- Web start: `npm run start -w @stf/web`
- API start: `npm run start:prod -w @stf/api`

### Required environment

- API: `NODE_ENV=production`, `DATABASE_URL`, `JWT_ACCESS_SECRET`, `WEB_ORIGIN`, `AUTH_COOKIE_SAME_SITE`, `TRUST_PROXY_HOPS`.
- Frontend build: `NEXT_PUBLIC_API_URL`.
- One-time seed only: unique `BOOTSTRAP_ADMIN_EMAIL` and `BOOTSTRAP_ADMIN_PASSWORD`, removed after seeding.
- Optional migration: `MIGRATION_SOURCE_FILE_PATH` only when an approved synthetic workbook is deliberately mounted/configured.

### Database migration and rollback

- No migration runs at application startup.
- Use `npm run prisma:migrate:status` against the positively verified staging database.
- Take a staging backup.
- Apply `npm run prisma:migrate:deploy` from a controlled operator environment.
- The legacy-session migration will revoke existing refresh sessions.
- Application rollback must remain schema-compatible; database rollback must use the provider backup/restore workflow to a separate approved destination.

### Backups

The repository contains encrypted PostgreSQL backup and restore tooling. It is not operational until storage, scheduling, alerting, retention, access controls, and an actual restore exercise are configured.

## 8. Remaining blockers and deferred items

| Item | Classification | Reason |
|---|---|---|
| Live follow-up PostgreSQL rerun | **BLOCKED** | The suite's fixed database existed and was not assumed disposable. Historical prior result exists but is not a fresh current rerun. |
| Migration source workbook for staging dry-run | **DEFERRED** | No synthetic server file was configured; do not use historical church data. |
| Historical attendance roster snapshots | **DEFERRED** | Schema does not snapshot member eligibility and the UI states this limitation. |
| General reports/export | **NOT IMPLEMENTED** | No approved report/export workflow exists beyond dashboards and migration review. |
| Ministry CRUD and operational Ministry Leader | **NOT IMPLEMENTED** | Explicitly reserved/future scope. |
| Live Render deployment verification | **DEFERRED** | No Render resources or remote environment were accessed. |

## 9. Release recommendation

**READY FOR GITHUB REVIEW AND STAGING**

The essential operational workflows, security remediations, role enforcement, organization lifecycle, audit scoping and pagination, migration merge review, and release builds are implemented and verified locally. The remaining follow-up fresh rerun is blocked only by the pre-existing dedicated test database identity, not a known functional failure. Staging deployment still requires a separately controlled database verification, backup, migration, synthetic seed, and Render smoke test. No actual staging or production deployment is authorized by this report.
