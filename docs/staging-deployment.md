# STF Phase 1 — Zero-budget Render staging

This runbook prepares a **synthetic-data-only staging environment** on Render's Free plans. It is not suitable for production or real church records. Never place real church member records, exports, or historical workbook data in this environment.

The target infrastructure spend is $0/month: two Free web services and one Free PostgreSQL instance in Frankfurt, with no custom domains, paid jobs, workers, disks, or paid plans. Render's free usage quotas still apply. Some usage beyond included bandwidth/build amounts can be billed if the workspace has a payment method; without one, Render documents service suspension or disabled builds instead. Do not add a payment method or enable paid resources. Before any Blueprint sync, inspect workspace billing/payment settings and included usage in the dashboard; if a $0 cap cannot be established, do not sync. Monitor usage and stop staging activity before reaching paid overage thresholds.

## 1. Blueprint and project setup

The root [`render.yaml`](../render.yaml) defines project **State of the Flock**, environment **Staging**, and:

| Resource | Render type | Plan | Region | Purpose |
| --- | --- | --- | --- | --- |
| `stf-staging-web` | Node web service | Free | Frankfurt | Next.js server-rendered frontend |
| `stf-staging-api` | Node web service | Free | Frankfurt | NestJS API |
| `stf-staging-db` | PostgreSQL 16 | Free | Frankfurt | Synthetic staging data |

Before syncing, connect the Git repository and select a reviewed published revision that contains the full release and all four migrations. In Render's Blueprint preview, verify that these exact resources will be created or assigned to the intended **State of the Flock / Staging** environment. A Render Project with that name is reported to have been created already, but its current workspace state cannot be verified from this repository. If the preview proposes a duplicate Project/environment, unexpected resource suffixes, or changes to any unrelated resource, stop and resolve the target in the dashboard before applying. Do not approve any paid plan or resource. No infrastructure is created by this document.

The Blueprint sets the database IP allow-list to empty, so it accepts private-network connections only by default. The API and database share Frankfurt; the API uses Render's internal database connection reference. The Free API is publicly reachable as a web service and can send private traffic to same-region data stores; it cannot receive private network traffic. The web and API endpoints are public `onrender.com` URLs protected by the application's authentication and HTTPS configuration.

## 2. Free-plan limits and data handling

Render Free services are for evaluation, not production. Free web services spin down after 15 minutes without inbound traffic and typically take about a minute to start on the next request. They can restart at any time, have ephemeral filesystems, and have no SSH/shell, persistent disks, one-off jobs, or private inbound traffic. The two web services share workspace usage quotas (including the monthly free instance-hours and build/bandwidth limits).

Free Render Postgres is limited to one active Free database per workspace, 1 GB storage, and 30 days from creation. It has **no managed backups**. After expiration it becomes inaccessible; Render documents a 14-day upgrade grace period before deletion. Check the dashboard for exact expiry and usage. Do not rely on this database as the sole copy of any data.

Only synthetic records may be entered. Do not import the historical Excel workbook or any real membership/attendance/follow-up information. Before the 30-day expiry—and regularly during testing—export and preserve only synthetic staging data outside Render. Use the repository's encrypted backup tooling from a controlled operator computer; store the encrypted archive and its separately managed key securely, verify it with the backup verification command, and ensure access to both before the database expires. The backup tool does not create external storage or scheduling automatically.

To export, temporarily permit only the operator computer's current public IP as a single `/32` entry in the staging database's external IP allow-list, obtain the external connection URL through the Render dashboard, and use it only in a protected local process environment. Require TLS (`sslmode=require`). From the reviewed repository root, provide `DATABASE_URL`, `BACKUP_DIR`, and a new `BACKUP_ENCRYPTION_KEY` (32 random bytes encoded as 64 hex characters), then run:

```powershell
npm run db:backup
npm run db:backup:verify -- "<path-to-encrypted-archive>"
```

Do not put the URL or encryption key in source, command text, logs, or this document. Confirm the archive is readable, protect the archive and key separately, then immediately remove the temporary `/32` allow-list entry and verify the list is empty again. Never back up real church data into this free staging environment.

## 3. Environment and security configuration

The Blueprint provides the following settings:

| Variable | Service | Source/usage |
| --- | --- | --- |
| `NODE_VERSION` | Web and API | Pinned Node runtime `24.22.1`. |
| `NODE_ENV` | API | `production` application mode. |
| `DATABASE_URL` | API | Render private/internal connection string from `stf-staging-db`. Never expose it to the web service. |
| `JWT_ACCESS_SECRET` | API | Generated by Render; keep it private. |
| `WEB_ORIGIN` | API | Exact expected HTTPS web origin; verify the actual generated URL after creation. |
| `AUTH_COOKIE_SAME_SITE` | API | `none` for the cross-origin HTTPS web/API session flow. Production auth enforces secure cookies. |
| `TRUST_PROXY_HOPS` | API | `2`; validate forwarded client and HTTPS metadata in staging before relying on IP-sensitive controls. |
| `STF_STAGING_API_URL` | Web build | Render-generated external API URL, used to set `NEXT_PUBLIC_API_URL` with `/api/v1` at build time. |

Do not add bootstrap credentials to the Blueprint or normal runtime environment. Keep generated secrets in Render's protected settings. Use the actual service URLs from the dashboard; if the web URL differs from the expected `https://stf-staging-web.onrender.com`, set `WEB_ORIGIN` to the exact HTTPS origin and redeploy the API. Preserve exact-origin CORS, CSRF protections, secure/HttpOnly cookies, and API `/api/v1` base path.

## 4. Controlled staging migrations (operator-run; not application startup)

Free web services do not support `preDeployCommand` or one-off jobs. Therefore the API Blueprint intentionally has no migration command, and the API startup command never runs migrations. An authorized operator must run Prisma locally against the positively identified **staging** database as a release gate.

The reviewed release must contain these migrations in order:

1. `20260819000000_init`
2. `20261209120000_add_migration_source_fingerprints`
3. `20261210120000_add_follow_up_assignment_and_completion_note`
4. `20261211200000_revoke_legacy_refresh_sessions`
5. `20261230120000_add_attendance_session_cancellation`

Migration 4 revokes existing refresh sessions. After it is applied, users must authenticate again. It does not reset passwords or deactivate user accounts.

Migration 5 is additive: it adds the `CANCELLED` session enum value, nullable cancellation actor/time/reason columns, and the `attendance:cancel` permission (granted to `SUPER_ADMIN`). It preserves existing session rows and attendance marks. Deploy the schema migration, then the API, then the web app from the same reviewed revision. Keep the release window controlled until both application services are healthy. The older API can read the expanded schema while no session has been cancelled; after the first cancellation, rolling back to an API build whose Prisma client does not know `CANCELLED` may fail when it reads that session. Do not attempt an enum/column downgrade or delete cancellation history. If an application rollback is needed after cancellations, use only a build that understands `CANCELLED`; schema recovery requires a separately reviewed restore into a verified destination.

Procedure:

1. Confirm in the Render dashboard that the target is `stf-staging-db`, PostgreSQL 16, Frankfurt, in **State of the Flock / Staging**. Confirm it is synthetic-only and record the database identity without recording credentials.
2. The database is private by default. For local operator access only, temporarily add the operator's current public IP as one `/32` entry to the database's external IP allow-list. Do not use `0.0.0.0/0` or a broad CIDR. Obtain the external connection URL from the dashboard and set it as a secret in the current shell as `DATABASE_URL`, with TLS required (`sslmode=require`). Never print the URL or store it in the repository. If an exact, restricted connection cannot be established, stop.
3. From the reviewed release root, run `npm ci`, then `npm run prisma:migrate:status`. Inspect the output and independently reconfirm the target identity before proceeding. If the database already has unexpected migration history or data, stop; do not reset or baseline it automatically.
4. Back up before applying migrations. The Free database has no managed backups: use the encrypted backup process in section 2, confirm verification succeeds, and retain the backup/key safely.
5. In a controlled release window, run `npm run prisma:migrate:deploy`. This invokes the existing `prisma migrate deploy` script and applies checked-in migrations only. Do not use `migrate dev`, `db push`, reset, or seeding as a substitute. Do not migrate production from this procedure.
6. Run `npm run prisma:migrate:status` again and verify the expected migration history. Remove the temporary IP allow-list entry immediately and verify the database is private again.
7. Deploy the reviewed web and API builds from the same revision. If migration fails, stop deployment, preserve non-secret logs and the verified backup, and investigate with a reviewed recovery plan. Do not edit `_prisma_migrations` or attempt an ad hoc downgrade.

For the one-time synthetic Super Admin bootstrap, Free Render provides no one-off job. After migrations, an authorized operator may run the repository's `npm run prisma:seed` locally with the positively verified staging `DATABASE_URL`, `NODE_ENV=production`, and unique `BOOTSTRAP_ADMIN_EMAIL` / `BOOTSTRAP_ADMIN_PASSWORD` supplied only to that process. Temporarily allow only the operator `/32` as above and remove it immediately afterwards. The production seed requires an explicit password of at least 16 characters and the account must change its password at first login. Do not set bootstrap credentials as routine API environment variables. The seed prints the bootstrap email, so keep its output private and out of shared logs. Verify first login requires a password change. If account bootstrap cannot be carried out securely, stop rather than weaken production checks.

## 5. Build, startup, health, and smoke verification

Blueprint build/start commands use the repository root and npm workspaces:

| Service | Build | Start |
| --- | --- | --- |
| Web | `npm ci && NEXT_PUBLIC_API_URL="${STF_STAGING_API_URL}/api/v1" npm run build -w @stf/web` | `npm run start -w @stf/web` |
| API | `npm ci && npm run build -w @stf/migration-pipeline && npm run prisma:generate -w @stf/api && npm run build -w @stf/api` | `npm run start:prod -w @stf/api` |

The web is not configured for static export: its current Next.js architecture uses server routes/rendering and `next start`. Render supports a Node Next.js Free web service, so no static conversion is assumed. API health check: `GET /api/v1/health/ready`. Liveness: `GET /api/v1/health/live`.

After deployment, verify both generated HTTPS origins, health checks, browser CORS behavior, exact `WEB_ORIGIN`, secure cookie attributes without copying cookie values, CSRF rejection, login/refresh/logout, forced password change, and role-restricted access. Exercise attendance, follow-up, audit, people and migration workflows with synthetic records only. Check logs for startup failures and ensure no secret or real personal data appears.

## 6. Failure, expiry, and recovery

- For an application-only failure, stop testing and roll back to a previous compatible deployment if available. Free-plan rollback history is limited; confirm the available previous deploys in the dashboard. A service rollback does not reverse a database migration.
- For a database or migration concern, stop writes, retain the encrypted export and key separately, and seek a reviewed recovery procedure. Verify any recovery destination identity and emptiness before restore. Never restore over production.
- Keep a calendar reminder for database expiry and export synthetic data well before day 30; do not rely on Render's grace period. A new Free database can be created only if the workspace's Free Postgres quota permits it.
- If the Free service-hours, build, or bandwidth quota is exhausted, accept suspension/build unavailability or stop the staging exercise. Do not add paid resources, domains, or billing to bypass limits.

## Manual dashboard checks still required

- Confirm the existing Project and environment can be matched by Blueprint preview without creating a duplicate or affecting unrelated resources. This account state is not available from the repository.
- Confirm Free plans, Frankfurt region, Free Postgres availability/quota, exact resource targets, and zero-cost sync plan before any apply action.
- Confirm actual generated web/API URLs and exact `WEB_ORIGIN`.
- Perform temporary operator IP allow-list changes only for a controlled migration, seed, or export, then restore an empty list.
- Monitor Free quotas and the database expiry date; export synthetic data before expiry.

## References

- [Render Projects and Environments](https://render.com/docs/projects)
- [Render Blueprint YAML reference](https://render.com/docs/blueprint-spec)
- [Render Free instances and Postgres limits](https://render.com/docs/free)
- [Render Postgres connectivity](https://render.com/docs/postgresql-creating-connecting)
- [Render Next.js hosting](https://render.com/hosting/nextjs)
- [Repository production deployment and encrypted backup guide](production-deployment.md)
