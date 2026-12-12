# STF Phase 1 Release Candidate Inventory and Readiness Record

**Purpose:** document the intended contents and evidence required for a controlled, separate staging deployment. This record does not authorize production deployment, database migration, or historical data import.

## Repository baseline

- Branch: `restore/recovered-stf`
- HEAD at review start: `cee1caad6c7b96af2452be22754e1161058021b8`
- Upstream tracking refs at review start: 7 commits ahead, 0 behind (no fetch performed).
- At the baseline before Render preparation: 41 modified tracked files, 55 untracked files, no deleted files. The existing changes are preserved. This preparation adds `render.yaml` and `docs/staging-deployment.md` and updates this record.
- The release must be created from a reviewed tree containing the intended changes. Building the current `HEAD` alone will omit all uncommitted changes and untracked migrations.

## Intended staging release inventory

Include the reviewed source and configuration from these paths/components:

- Root npm workspace: `package.json`, `package-lock.json`, `.gitignore`, and relevant safe example configuration (`.env.example`).
- API service: `apps/api/package.json`, Nest configuration and TypeScript source under `apps/api/src/`, including authentication and authorization, people, organization, attendance, follow-up, audit, migration and health modules; API unit and PostgreSQL integration tests; and Prisma configuration.
- Database schema and migrations: `apps/api/prisma/schema.prisma`, `apps/api/prisma/migrations/migration_lock.toml`, and all four migration directories listed below.
- Web service: `apps/web/package.json`, Next configuration, application pages, components, styles, public logo, API client, auth context, and web tests under `apps/web/`.
- Workspace packages: `packages/migration-pipeline/` and `packages/shared/`, including their manifests, TypeScript configuration, source and tests.
- Operations and release evidence: `docs/production-deployment.md`, `docs/staging-deployment.md`, `docs/phase1-legacy-migration-audit.md`, `docs/phase1-acceptance-checklist.md`, this inventory, `render.yaml`, `scripts/audit/phase1_legacy_migration_audit.sql`, and `scripts/db/` backup/restore tooling and tests.

The root `build` script compiles the migration pipeline, API and web application. The API depends on the local workspace package `@stf/migration-pipeline`; preserve workspace links and install from the root lockfile. Prisma Client generation is a build prerequisite. The web app is a Next.js server application and should run with `next start`, not as a static export.

Exclude environment files (`.env`, `.env.local` and service-local equivalents), database volumes, test databases/containers, generated build output (`dist`, `.next`, coverage and generated Prisma artifacts), local backups (`*.dump`, `*.dump.enc`), temporary files, and the historical workbook. The workbook is not needed for normal runtime. Never package secret values or local database data.

The root `render.yaml` describes only the proposed staging services. No Render resource, external storage bucket or scheduled backup job has been provisioned. The local `docker-compose.yml` is development-only and must not be used as staging infrastructure.

## Prisma migration inventory

Apply only after the reviewed release contains the schema and migrations and the target is positively verified as a new, isolated staging database:

1. `20260819000000_init`
2. `20261209120000_add_migration_source_fingerprints`
3. `20261210120000_add_follow_up_assignment_and_completion_note`
4. `20261211200000_revoke_legacy_refresh_sessions`

The migration lock identifies PostgreSQL. The later migrations add nullable columns and associated follow-up assignment structures, plus legacy refresh-session revocation; source inspection shows the current Prisma schema contains the corresponding fields and relations. The migrations were applied to isolated synthetic PostgreSQL test databases during the preceding integration milestone, not to staging or production. Check migration status against the actual staging database before release. The latter migrations are untracked at review start and must be included in the reviewed release artifact.

Migration 4 revokes existing refresh sessions and requires affected users to authenticate again. It does not reset passwords or deactivate user accounts.

## Environment variables

Configure names and values in the appropriate service’s protected environment settings. This document contains names only.

**API runtime:** `NODE_ENV`, `DATABASE_URL`, `JWT_ACCESS_SECRET`, `WEB_ORIGIN`, `PORT`; optional `AUTH_COOKIE_SAME_SITE`, `TRUST_PROXY_HOPS`, and `MIGRATION_SOURCE_FILE_PATH`.

**One-time administrator seed only:** `BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_PASSWORD`. Generate unique staging credentials, inject them only for the deliberate seed operation, require the password change at first login, and remove them afterward. They are not routine API runtime settings.

**Frontend build:** `NEXT_PUBLIC_API_URL`, configured before the Next.js build and including `/api/v1`.

**Optional backup job:** `BACKUP_DIR`, `BACKUP_ENCRYPTION_KEY`, `BACKUP_RETENTION_DAYS`, `BACKUP_MAX_AGE_HOURS`, `BACKUP_ALERT_WEBHOOK_URL`, `BACKUP_S3_URI`, `BACKUP_S3_ENDPOINT`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_DEFAULT_REGION`, and optional `AWS_SESSION_TOKEN`; executable path overrides are documented in the deployment procedure. The backup job also needs compatible PostgreSQL client tools and, for object storage, AWS CLI v2.

## Build, start and migration commands

Use Node.js 20+ and npm from the repository root:

```sh
npm ci
npm run prisma:generate -w @stf/api
npm run build
```

For separate application services, the documented start commands are:

```sh
npm run start:prod -w @stf/api
npm run start -w @stf/web
```

Set `NEXT_PUBLIC_API_URL` before the web build. Keep `DATABASE_URL` private to the API and the separately controlled migration operator. The production-safe schema command is `npm run prisma:migrate:deploy`; check `npm run prisma:migrate:status` first and verify the database target before either command. `npm run prisma:migrate` is development-only. Do not seed routinely.

API health checks:

- `GET /api/v1/health/live` — process liveness.
- `GET /api/v1/health/ready` — database readiness; configure this as the staging traffic health check once the isolated database is available.

The API requires a private staging PostgreSQL connection. Configure `WEB_ORIGIN` to the exact HTTPS frontend origin. Browser refresh uses Secure HttpOnly cookies and CSRF protection; verify cookie behavior and CORS against the actual staging service domains. Restrict database ingress to the application/release path supported by the chosen provider.

## Security review notes

- `README.md` now directs local development to npm workspaces and no longer presents a predictable administrator account as an initial login. The local seed’s development-only fallback is not a staging credential. Production bootstrap validation requires explicit values and a sufficiently long password, rejecting known development defaults.
- A release operator must still create unique one-time staging credentials and avoid retaining them in the API’s routine environment or logs.
- Runtime CORS is exact-origin with credentials. Production origin validation requires HTTPS. The refresh cookie is secure in production; cross-origin behavior must be confirmed with the final domain topology.
- JWT production configuration requires an explicit strong secret. API error handling returns generic 500 responses; operational logs avoid tokens, request bodies, database URLs and stack traces. The bootstrap seed logs the administrator email on account creation, so retain seed logs accordingly.
- Rate limits are process-local. If staging or production has multiple API instances, configure an edge/provider rate limit as documented.
- `.gitignore` excludes environment files and local backup extensions. No tracked `.env` or `.env.local` file was found. This check did not inspect the contents of ignored environment files.
- Static scans did not identify a confirmed production application URL or credential in tracked configuration; test fixtures contain secret-like strings. These checks do not prove that every possible secret format is absent.
- No provider firewall, database public-access setting, Render service, persistent backup storage, scheduler, lifecycle rule or alert delivery has been provisioned or verified.

## Verification record

The results below combine the completed PostgreSQL integration milestone reported for this release candidate with build verification performed during the Render preparation task. No hosted Render resources were created and no production migration was run.

| Check | Result | Evidence / scope |
| --- | --- | --- |
| Attendance PostgreSQL integration | Passed: 6 tests | Real PostgreSQL, isolated synthetic test database. |
| Follow-up PostgreSQL integration | Passed: 9 tests | Includes concurrent reassignment vs follow-up create/update/complete authorization checks and transaction/audit behavior. |
| Migration PostgreSQL integration | Passed: 5 tests | Real PostgreSQL import concurrency, eligibility, duplicate and audit cases. |
| People PostgreSQL integration | Passed: 5 tests | Includes concurrent registration/code allocation, compare-and-swap updates and audit consistency. |
| Full API suite | Passed: 251 tests | Prior milestone result; not rerun in this Render preparation task. |
| Web suite | Passed: 163 tests | Prior milestone result; not rerun in this Render preparation task. |
| Migration-pipeline suite | Passed: 48 tests | Prior milestone result; not rerun in this Render preparation task. |
| Backup suite | Passed: 14 tests | Prior milestone result; not rerun in this Render preparation task. |
| API production build | Passed | `npm run prisma:generate -w @stf/api`, migration-pipeline build, and API build completed in a temporary source snapshot with a non-routable placeholder `DATABASE_URL`; no database was contacted. Existing `apps/api/dist` was not overwritten. |
| Web production build | Passed | Next production build completed in the temporary snapshot with a staging API URL supplied at build time. Existing `apps/web/.next` was not overwritten. Webpack printed cache snapshot warnings but completed successfully. |
| Render Blueprint validation | YAML parse and structural checks passed | Checked service/database inventory, regions, database privacy/version, generated secret, migration command, health path and build-time API URL. Render's own Blueprint validator was not called. |
| Database migration | Not run | No hosted or production database was contacted. |
| Historical workbook import | Not run | Historical records were not imported or inspected. |

## Current code review and release conditions

- Follow-up create/update/complete and person reassignment use a consistent Person-row lock order and revalidate persisted organizational assignment within transactions. The real PostgreSQL follow-up suite reported above covers reassignment races and audit consistency.
- Concurrent STF-code generation uses bounded retry for the relevant unique-code conflict. The real PostgreSQL people suite reported above verifies distinct registrations remain persisted.
- Restore requires an explicit approved destination identity, checks the connected database identity, requires an empty destination and confirmation, and blocks production mode. No restore was executed during this release work.
- Authentication uses validated production JWT configuration, exact HTTPS web origin, Secure/HttpOnly refresh cookies and CSRF controls. Bootstrap credentials remain a deliberate one-time seed operation, not routine deployment configuration.
- Four Prisma migrations are required and present in the current working tree: `20260819000000_init`, `20261209120000_add_migration_source_fingerprints`, `20261210120000_add_follow_up_assignment_and_completion_note`, and `20261211200000_revoke_legacy_refresh_sessions`. Migration 4 revokes existing refresh sessions and requires users to authenticate again; it does not reset passwords or deactivate accounts. The latter migrations are untracked at the current Git baseline and must be included in the reviewed release artifact.
- `render.yaml` and `docs/staging-deployment.md` describe a separate Frankfurt staging stack using Free services. The database is private by default. Because Free web services do not support pre-deploy commands, an operator must apply `prisma migrate deploy` locally through a temporary, narrowly allow-listed TLS connection; migrations never run at application startup.

## Remaining staging prerequisites

1. Review all current modified and untracked source, then produce a reviewed revision/artifact that includes the four migrations and the intended Phase 1 code. The current `HEAD` by itself does not contain those uncommitted changes.
2. Connect the repository to Render, review Blueprint resources and current costs, and approve staging-only provisioning. No Render account connection, resource creation, billing or deploy occurred during this task.
3. Confirm the API and web generated HTTPS URLs; make `WEB_ORIGIN` exactly match the actual web origin before browser auth testing. Confirm trusted proxy behavior and cookie attributes in staging.
4. Use an approved one-time operator procedure for bootstrap credentials; do not persist bootstrap values in routine service environment or run seed on each deploy.
5. Back up the new staging database before the controlled migration step, run `npm run prisma:migrate:deploy` locally only against the positively verified staging database over a temporary restricted TLS connection, then complete synthetic-data smoke tests and role-based acceptance.
6. Configure external encrypted backup storage, scheduling, retention and failure alerting; perform a restore exercise before relying on backups.
7. Complete historical migration reconciliation against an authorized restored snapshot and workbook evidence before considering real church data. This document does not claim that historical data has been audited or imported.

## Integrity at Render preparation completion

- Branch: `restore/recovered-stf`.
- HEAD: `cee1caad6c7b96af2452be22754e1161058021b8`.
- The worktree contained 41 modified tracked files and 55 untracked files before Render preparation; this task preserves those changes and adds the Render Blueprint and deployment guide while updating this release record. No files were staged, committed, pushed, reset, cleaned, or discarded.
- No production or staging database was accessed, no migrations were executed, and no Render resources were provisioned.

## Render TypeScript module-resolution correction

The migration pipeline had explicitly selected `moduleResolution: "node"`, which resolves to the legacy `node10` algorithm. The Render failure was reproduced with TypeScript 7.0.2 as TS5108. The package now pairs `module: "NodeNext"` with `moduleResolution: "NodeNext"`, explicitly includes the existing `node` and `jest` ambient types, and enables `isolatedModules` for ts-jest compatibility. The package has no `"type": "module"` declaration and its entry point remains `dist/index.js`; NodeNext therefore emits CommonJS for this package, preserving its runtime format.

The committed lockfile resolves TypeScript 5.9.3, while TS5108's removed-option diagnostic reproduces under TypeScript 7.0.2. The corrected configuration passes under both compilers. Check the deployed commit and compiler path in Render's next build log if it reports a compiler version different from the lockfile.

Verification was performed in a disposable source snapshot under the Blueprint's Node 24.22.1 runtime. The root-locked TypeScript version is 5.9.3 (`^5.5.4` requested by the package). TypeScript 7.0.2 reproduced TS5108 with the old config and compiled the corrected config successfully; outputs from both compilers loaded through `require()` as CommonJS. The migration-pipeline build and tests passed (48 tests); API build passed; web production build passed; API unit suite passed (226 tests, with 25 PostgreSQL integration tests skipped because this task used no database); web suite passed (163 tests). Prisma Client generation completed from the reviewed schema. The API and web production build outputs were confined to the temporary workspace; existing application build outputs were not overwritten.

**Clean-install limitation:** A normal `npm ci` was attempted in the temporary workspace but this Windows host's Prisma install hook invoked its external mise/go-task setup with the invalid version `lastest` and received HTTP 404. No repository toolchain file was changed. `npm ci --ignore-scripts` then installed the locked dependency tree, and the remaining tests/builds used matching locally available Prisma engine/client and bcrypt native artifacts in the temporary workspace; Prisma engine checksum lookup was also unavailable, so the local generation used Prisma's checksum-missing fallback with the matching installed engine version. This is not evidence that a normal clean install succeeds in this host environment. The reported Render compile error itself is fixed and was independently reproduced against TypeScript 7.0.2. No database was contacted; the build process used a non-routable placeholder URL and ran no migrations or seeds.
