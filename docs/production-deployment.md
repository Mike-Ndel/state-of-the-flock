# STF Production Deployment Procedure

This document describes a controlled release process for the existing npm-workspace application. It is provider-neutral: supply connection URLs, backup operations, health-check configuration, and secret values using the selected provider's verified controls. It does not authorize importing historical church data.

## Application endpoints

The API global prefix is `/api/v1`:

- `GET /api/v1/health/live` is a lightweight liveness check. It returns HTTP 200 and `{ "status": "ok" }` when the API process can answer requests. It does not query PostgreSQL.
- `GET /api/v1/health/ready` checks PostgreSQL using the application's existing Prisma connection. It returns HTTP 200 and `{ "status": "ok", "database": "ok" }` when ready, or HTTP 503 with a generic message if the database check fails. It never returns connection details or exception text.

Use liveness to determine whether the API process is responding and readiness to decide whether it should receive application traffic. Neither endpoint is an authentication check or a substitute for database backups.

## Environment variables

Configure values in the hosting provider's secret/environment settings. Do not commit `.env` files or put secret values in build logs, release notes, commands, or screenshots.

### API runtime

| Variable | Purpose |
| --- | --- |
| `NODE_ENV` | Set to `production`. |
| `DATABASE_URL` | PostgreSQL connection URL. Use the provider's private/internal address for the API service. Apply any TLS parameters required by that provider. Never use a developer or test database URL. |
| `JWT_ACCESS_SECRET` | Unique random production signing secret; the application requires at least 32 characters and rejects the development fallback in production. |
| `WEB_ORIGIN` | Required exact HTTPS origin of the deployed frontend, with no wildcard, path, or credentials. API startup fails if it is missing or malformed in production. |
| `AUTH_COOKIE_SAME_SITE` | Optional `strict`, `lax`, or `none`; defaults to `none` in production for separate frontend/API origins. `none` requires production HTTPS. Refresh cookies are Secure, HttpOnly, host-only, and scoped to `/api/v1/auth`; CSRF uses a separate non-HttpOnly cookie plus a matching request header. |
| `TRUST_PROXY_HOPS` | Optional integer from 0 to 10. Defaults to `0`, so forwarded client addresses are not trusted. Set only to the known number of trusted reverse-proxy hops immediately in front of the API. |
| `PORT` | Supplied by many hosting platforms; the API listens on this value and defaults to 4000 locally. |
| `MIGRATION_SOURCE_FILE_PATH` | Optional server-side workbook path for a separately approved migration operation. Leave unset for normal operation; do not put the historical workbook in the source repository or application image. |

`BOOTSTRAP_ADMIN_EMAIL` and `BOOTSTRAP_ADMIN_PASSWORD` are needed only for the deliberate initial seed step. Production seed validation requires explicit values and a password of at least 16 characters. Supply them only for that one-time operation, require the first-login password change, and remove the values from runtime settings afterward. Do not run the seed command on routine deploys.

### Frontend build

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_API_URL` | Public API base URL including `/api/v1`, for example `https://api.<church-domain>/api/v1`. Set it before the Next.js production build because Next.js embeds public variables into the client bundle. |

For a reviewed release artifact, build from the repository root with Node.js 20+ and npm workspaces:

```sh
npm ci
npm run prisma:generate -w @stf/api
npm run build
```

Set `NEXT_PUBLIC_API_URL` in the frontend build environment before `npm run build`. The root build compiles the migration pipeline, API, and web application. The runtime start commands are `npm run start:prod -w @stf/api` and `npm run start -w @stf/web`.

Configure CORS to allow only the exact frontend origin through `WEB_ORIGIN`, with credentials enabled. Browser access tokens exist only in JavaScript memory; refresh tokens use HttpOnly cookies. Browser refresh and logout requests use a CSRF token and are checked against the exact trusted `Origin`. Non-browser clients without an `Origin` retain the established refresh-token body/header contract. Do not store browser tokens in local or session storage. Login and refresh have lightweight per-process rate limits; when running multiple API instances, configure an edge/provider rate limit as well because these counters are not shared across instances or restarts.

The API and frontend set `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, and `Permissions-Policy`; production HTTPS responses also set HSTS. Unexpected API failures return a generic 500 response. Structured operational events include startup failure, authentication failure, throttling, and server errors, without request bodies, tokens, connection URLs, or stacks. Configure the hosting log drain to retain these events and alert on startup failure, repeated 401/429 events, persistent readiness failures, and API 5xx bursts. Do not copy raw logs containing request metadata into public issue trackers.

## Development and staging

### Development

Use a dedicated local `.env` and the local Compose PostgreSQL database only. Existing development commands are:

```sh
npm install
npm run db:up
npm run prisma:migrate
npm run prisma:seed
npm run dev:api
npm run dev:web
```

`npm run prisma:migrate` intentionally remains `prisma migrate dev`; use it only for local schema development. Never point it at staging or production.

### Staging

1. Create an isolated staging database and staging-only API/frontend environment variables. Verify the database name and host before running database commands.
2. Build from the reviewed release commit with the staging `NEXT_PUBLIC_API_URL` set:

   ```sh
   npm ci
   npm run prisma:generate -w @stf/api
   npm run build
   ```

3. Check pending migration status:

   ```sh
   npm run prisma:migrate:status
   ```

   This command connects to the database named by `DATABASE_URL`. Confirm it is the isolated staging database first.
4. Take a staging backup, then apply pending migrations using the production-safe command:

   ```sh
   npm run prisma:migrate:deploy
   ```

5. Start the API with `npm run start:prod -w @stf/api` and the frontend with `npm run start -w @stf/web`, or use the hosting platform's equivalent commands.
6. Verify both health endpoints, login with a staging-only account, and exercise representative read/write workflows using synthetic data. Do not use the historical workbook.
7. Rehearse restoring the backup into a separate staging database and verify that the application can use the restored copy.

## Production release

Production actions must be performed by the designated release operator using a reviewed release artifact and the production provider's secret settings. This document does not perform or authorize a production migration.

1. Confirm the release commit contains the intended Prisma schema and every migration SQL directory. Confirm the release is compatible with the current production schema using a representative restored snapshot; do not infer production state from a local database.
2. Schedule a maintenance window if the reviewed migration or application change requires one. Ensure a release operator and database recovery contact are available.
3. Build the reviewed release artifact, with `NEXT_PUBLIC_API_URL` set before the build. Take a provider snapshot/export and an independent encrypted logical backup before the migration. Configure the backup runtime variables described below and run the repository command from a controlled operator environment:

   ```sh
   npm run db:backup
   npm run db:backup:check
   ```

   For production, require a configured independent S3-compatible destination and verify that the backup command reports upload success. The script verifies the encrypted archive with `pg_restore --list` before upload; the freshness command checks for a recent encrypted object. Keep secrets in the release environment and never paste connection URLs into commands. Also confirm the provider snapshot completed. Do not proceed if either required backup fails.
4. Using the same release artifact and production secret environment, check the target before applying migrations:

   ```sh
   npm run prisma:migrate:status
   ```

   The command connects to `DATABASE_URL`; confirm the target name and provider before proceeding. Do not print or share the URL.
5. Apply the release migrations as a distinct, logged, authorized step:

   ```sh
   npm run prisma:migrate:deploy
   ```

   This runs `prisma migrate deploy --schema prisma/schema.prisma` from the API workspace. It applies committed pending migrations; it does not create migrations, reset the database, or seed application data.
6. Only after the migration step succeeds, deploy the compatible API and frontend builds from that same reviewed release artifact. Keep `DATABASE_URL` private to the API and controlled migration job. Keep `NEXT_PUBLIC_API_URL` configured at frontend build time.
7. Verify health, login, and the approved basic smoke tests below. Monitor API, database, and provider deployment logs; redact secrets and personal data when sharing errors.

For schema changes that cannot remain backward compatible, use a reviewed expand/contract sequence across multiple releases. Do not combine a destructive schema change with an application rollout that still needs the old schema.

## Basic verification and failure handling

After deployment, check:

```sh
curl -i https://api.<church-domain>/api/v1/health/live
curl -i https://api.<church-domain>/api/v1/health/ready
```

Expected success responses are HTTP 200 with the JSON bodies documented above. Readiness failure should return HTTP 503 with a generic message and no database details.

Then verify that the frontend loads over HTTPS, the login screen can reach the API, the browser receives a Secure HttpOnly refresh cookie, the access token is not persisted in browser storage, a page reload refreshes the session, and logout clears/revokes the session. Check browser network/storage panels without copying token values into evidence. Exercise an authorized test account and representative allowed workflow; confirm an unauthorized action remains denied. Do not include real church members or workbook data in smoke tests.

If a migration fails, stop the release. Preserve the migration output with secrets redacted, check the migration status and Prisma migration records with the database operator, and determine whether any statements were applied. Do not retry blindly, edit an already-applied migration, run `migrate dev`, `db push`, or reset commands, or use `prisma migrate resolve` without a reviewed recovery plan.

If migration succeeds but the application deploy fails, keep the database as-is and roll back application code only if that version is compatible with the expanded schema. For data or schema recovery, use the provider's documented restore process to recover into a separate instance/database, validate it, then plan a controlled connection cutover. Do not overwrite the original database as an improvised rollback.

Use [the Phase 1 role-based acceptance checklist](phase1-acceptance-checklist.md) during staging. Acceptance with church representatives and real user accounts is a separate required sign-off; synthetic automated tests do not replace it.

## PostgreSQL backup and restore

The repository includes a small operator-run backup tool. It streams PostgreSQL's native custom-format `pg_dump` output through authenticated AES-256-GCM encryption directly to a new local file. The plaintext archive is not written to disk. The encrypted file is then decrypted temporarily to verify its authentication and `pg_restore --list` readability. If an S3-compatible destination is configured, the AWS CLI uploads the encrypted object with a create-only `If-None-Match: *` condition. Cloudflare R2 supports conditional object writes; confirm that any other S3-compatible provider supports the same condition before enabling it. A failed upload leaves the encrypted local copy in place and returns a failure status. No provider credentials, bucket, endpoint, or account are hardcoded.

This is backup tooling, not an operational backup service. Production backups are not operational until the provider destination, scheduling, failure alerts, retention, access controls, and restoration exercise have all been configured and verified.

### Required tools and settings

Install Node.js 20 or later and PostgreSQL client tools compatible with the server (`pg_dump`, `pg_restore`; restore also requires `psql`). The optional S3 upload requires AWS CLI v2. The tools must be available on `PATH`, or their executable paths can be set using `PG_DUMP_PATH`, `PG_RESTORE_PATH`, `PSQL_PATH`, and `AWS_CLI_PATH` respectively. The backup can run as a later Render Cron job only after its runtime image/build includes these tools.

Required backup environment variables, supplied through a secret manager or process environment:

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL source URL for `pg_dump`. It is passed to the client as connection arguments and a child-process password variable; it is never printed. |
| `BACKUP_DIR` | Writable directory for encrypted local backup files. Ensure it is on protected storage with enough free space. |
| `BACKUP_ENCRYPTION_KEY` | 32 random bytes encoded as exactly 64 hexadecimal characters. Store this key separately from both the database and backup objects. Losing it makes the backups unrecoverable. Retain old keys while any backup encrypted with them remains. |
| `BACKUP_RETENTION_DAYS` | Local encrypted-file retention in whole days; defaults to 30. Only `stf-postgres-*.dump.enc` files are eligible for local pruning. |
| `BACKUP_MAX_AGE_HOURS` | Freshness-alert threshold; defaults to 26 hours. |
| `BACKUP_ALERT_WEBHOOK_URL` | Optional HTTPS failure-notification endpoint. The tool posts a generic event body and does not log the webhook URL or response body. Protect this URL as a secret. |

Optional S3-compatible upload settings (all required together when `BACKUP_S3_URI` is set):

| Variable | Purpose |
| --- | --- |
| `BACKUP_S3_URI` | Destination such as `s3://private-bucket/stf/postgres`; object names are generated by the tool. |
| `BACKUP_S3_ENDPOINT` | Provider's HTTPS S3 API endpoint without embedded credentials. |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | Dedicated least-privilege upload credentials. |
| `AWS_DEFAULT_REGION` | Region expected by the S3 API/provider. |
| `AWS_SESSION_TOKEN` | Optional temporary credential token. |

Configure a private bucket and grant the job only the permissions it needs to create objects. The tool uses conditional create-only uploads to avoid replacing an existing object. It currently uses a single `PutObject`, which is limited to 5 GiB; larger database backups require a separately reviewed multipart uploader before this tool is suitable for them. Without S3 settings, the encrypted output remains in `BACKUP_DIR`; that alone is not an independent backup.

### Creating and verifying a backup

From a controlled operator environment with the intended source `DATABASE_URL` injected securely, run:

```sh
npm run db:backup
```

The tool writes a timestamped, unique `.dump.enc` file, verifies its encryption and archive readability, applies configured local retention, and exits nonzero on any failure. It does not apply migrations or modify the database. A failure webhook is sent if configured. Review the printed destination and confirm that either the encrypted file reached the configured external object store or the local copy was transferred to approved independent storage.

For a scheduled job, run:

```sh
npm run db:backup:scheduled
```

This runs backup creation followed by freshness verification and returns nonzero if either fails. A scheduler should invoke it daily and alert on a nonzero result. Future Render Cron setup requires a dedicated job from the reviewed release, Node 20+, compatible `pg_dump`/`pg_restore`, AWS CLI v2, private database network access, writable temporary storage, injected secrets, a daily schedule/timezone, and failure notification. No Render resources or schedule are configured here.

To verify a downloaded encrypted archive without connecting to any database:

```sh
npm run db:backup:verify -- "/secure/path/to/stf-postgres-....dump.enc"
```

Verification checks the authentication tag and the archive listing with `pg_restore`. It does not prove that rows can be restored or that the application can use them; perform the separate monthly restoration exercise below.

### Restoring into a separate empty database

Restore requires an explicit `RESTORE_DATABASE_URL`, `RESTORE_TARGET_ENVIRONMENT` (`local`, `test`, `staging`, or explicitly approved `recovery`), the encryption key, all six `RESTORE_EXPECTED_*` identity fields, and `--confirm-restore`. Set `RESTORE_EXPECTED_HOST`, `RESTORE_EXPECTED_PORT`, `RESTORE_EXPECTED_DATABASE`, and `RESTORE_EXPECTED_USER` to the intended connection identity, and set `RESTORE_EXPECTED_SERVER_ADDRESS` plus `RESTORE_EXPECTED_SERVER_PORT` to the PostgreSQL server's actual values obtained from an independently verified operator/provider control plane. The script first compares the expected connection fields with the supplied URL, then queries PostgreSQL for `current_database()`, `current_user`, `inet_server_addr()` and `inet_server_port()` and requires an exact match before checking emptiness. It refuses `NODE_ENV=production`, production-looking names/hosts, and a destination matching `DATABASE_URL`. Recovery restores additionally require `RESTORE_RECOVERY_APPROVED=YES`. Production is never an allowed target environment. These checks make an accidental destination mismatch fail closed; the operator must still establish the expected identity independently and must never label a production identity as approved. The destination must already exist and contain no user relations, functions, custom types, non-default schemas, or non-default extensions. The tool never creates or drops a database and never uses `DATABASE_URL` as an implicit destination.

First verify the backup as above. Then inject the explicit destination settings securely and run:

```sh
npm run db:backup:restore -- "/secure/path/to/stf-postgres-....dump.enc" --confirm-restore
```

Before running, independently verify the destination host and database identity using the database provider's read-only connection details. The tool authenticates and lists the archive before querying the destination, checks that it is empty, then restores in one transaction with `pg_restore --exit-on-error --single-transaction`. If the restore fails, PostgreSQL rolls back that transaction; inspect the cause and use a new empty test database for another attempt. Never make an unverified backup the only recovery copy.

### Retention, alerts, and restore exercises

For production, schedule encrypted backups daily and retain at least 30 days, with longer retention if church policy or legal requirements call for it. Local retention defaults to 30 days; configure the object store lifecycle policy separately for remote expiration. Store backups outside the primary database provider/account where practical, restrict access, and monitor both job success and the age of the newest encrypted backup object. `npm run db:backup:check` checks local file age when only `BACKUP_DIR` is configured, or lists the configured S3-compatible prefix when `BACKUP_S3_URI` is set. It exits nonzero for missing/stale archives and sends the generic failure webhook if configured. The remote check confirms object presence and modification time; it does not download or re-authenticate the object. The daily backup job validates archive readability before upload. Alert the responsible operator on every job failure and if no successful backup is less than 26 hours old. Keep encryption key recovery separate and test access to it.

At least monthly, download a selected encrypted backup into a controlled environment, run the read-only archive verification, restore it into a newly created empty isolated test/staging database, and verify representative row counts, foreign-key relationships, and application-level reads. Record the backup timestamp, archive verification result, restore result, and recovery duration without recording credentials or member data in the report. Remove the temporary test database only through the database operator's established safe procedure after evidence is captured.

### Future provider setup

No Render Cron job, S3 bucket, R2 bucket, credentials, lifecycle policy, or alert integration is provisioned by this repository change. Before scheduling on Render, confirm the Cron runtime has compatible PostgreSQL client tools and AWS CLI, can reach the database over a private/TLS connection, has writable temporary storage with sufficient capacity, and receives all required secrets. Configure an independent private bucket, create-only permissions, provider endpoint and region, daily schedule, 30-day lifecycle rule, failure notification, and backup-age monitoring. Run and verify a complete restore drill before treating the deployment as protected. Provider-specific values must be taken from that provider's current configuration; do not guess them.

## Command reference

| Command | Intended use |
| --- | --- |
| `npm run prisma:migrate` | Development only: create/apply a development migration with `prisma migrate dev`. |
| `npm run prisma:migrate:status` | Check pending migration status for the database in `DATABASE_URL`; verify the target first. |
| `npm run prisma:migrate:deploy` | Controlled release operation: apply committed pending migrations with `prisma migrate deploy`. |
| `npm run prisma:seed` | Initial/bootstrap setup only when deliberately authorized; never a routine production deployment step. |
| `npm run db:backup` | Create, encrypt, and verify a PostgreSQL custom-format backup; optionally upload encrypted output to configured S3-compatible storage. |
| `npm run db:backup:scheduled` | Create a backup and run a freshness check; configure this as the later daily scheduler job. |
| `npm run db:backup:check` | Fail if no recent encrypted backup file/object is visible in the configured destination. |
| `npm run db:backup:verify -- <file>` | Verify encryption/authentication and archive readability without a database connection. |
| `npm run db:backup:restore -- <file> --confirm-restore` | Restore to an explicitly configured, empty nonproduction database. |
