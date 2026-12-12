# STF GitHub Pre-Push Review

**Review update (December 12, 2026):** This report records the pre-staging inspection state. The fourth Prisma migration was subsequently added to both staging deployment documents. That outstanding documentation item is now resolved. The original review findings remain preserved as a historical snapshot.
**Review date:** 2026-12-12<br>
**Branch:** `restore/recovered-stf`<br>
**HEAD:** `ccc22bb7d3827b3296860b0bf09d305c3f53e8fa`<br>
**Verdict:** **READY TO COMMIT AND PUSH**

This was a read-only Git review. No commit, push, merge, deployment, migration, database change, reset, clean, or file deletion occurred.

## 1. Git state

- 54 tracked files are modified.
- 44 files are untracked.
- 0 files are staged.
- `git diff --check` passed.
- No unstaged deletion or staged deletion was found.

The worktree contains the existing milestone work plus the later security, workflow, report, and test changes. It must be staged as a reviewed release set; do not use `git add .` without reviewing ignored and generated paths.

## 2. Complete change summary

### Existing milestone work

- Dashboard: real API-backed Super Admin dashboard, date/period data, unavailable-state handling, and frontend tests.
- People: Members and First Timers directories, member editing/create flows, filters, pagination, follow-up integration, and regression tests.
- Gatherings: Attendance Entry, attendance sessions, OPEN/SUBMITTED/REVIEWED lifecycle, roster completeness, and review workflows.
- Leaders: leader directory and account provisioning/deactivation workflows.
- Organization: Area, Service, Governor, and Bacenta create/edit/deactivate/reassignment flows with preserved member and attendance history.
- Audit: paginated Super Admin audit list and server-scoped Overseer filtering.
- Migration: batch review/pagination and MERGE target selection for supported person review items.

### Security remediation

- Refresh-session storage uses SHA-256 token hashes and refresh-token rotation.
- Forced password-change is enforced by the JWT guard.
- Services read authorization uses existing conventions.
- Overseer audit access is implemented without global access.
- Exception logging excludes credentials and the legacy refresh-session migration is included.

### Test and report files

- API unit, controller, authorization, and isolated PostgreSQL integration specifications are modified or added.
- Frontend Jest coverage is modified or added for users, audit logs, migration, leaders, people, dashboards, and attendance-adjacent workflows.
- Added reports:
  - `docs/STF_FUNCTIONAL_VALIDATION_REPORT.md`
  - `docs/STF_SECURITY_REMEDIATION_REPORT.md`
  - `docs/STF_RELEASE_CANDIDATE_REPORT.md`
  - `docs/STF_GITHUB_PRE_PUSH_REVIEW.md`

### Untracked implementation areas

The untracked set includes:

- The fourth Prisma migration under `apps/api/prisma/migrations/`.
- Security auth guard/decorator and auth/audit/controller test files.
- New organization DTO/service/test files.
- Dashboard, attendance, user, leader, area, service, and Bacenta frontend directories/components.
- Migration, audit, and user workflow frontend tests.
- The canonical HTML reference at `docs/htmlreference/state-of-the-flock.html`.
- Existing capability/gap/audit documentation retained in the worktree.

## 3. Sensitive-data inspection

### Automated secret scanning

No `gitleaks`, `trufflehog`, or `detect-secrets` executable was available in the environment. No automated scanner could be run.

### Manual inspection

- No secret-bearing `.env` file is tracked.
- `.env.example` and `apps/web/.env.example` contain placeholders only and are intended for Git.
- `apps/api/.env` and `apps/web/.env.local` are ignored and remain excluded.
- The local API `.env` metadata resolves to the local test target `localhost:5434/stf`; credentials were not printed.
- The web `.env.local` metadata resolves to `localhost:4000/api/v1`.
- No PEM, private-key, PFX, database dump, encrypted backup, log, workbook, or spreadsheet file was found in the intended Git set.
- No real church member records were identified in source or test files.
- Synthetic fixtures and test credentials use `example.test`, `example.local`, and synthetic names. They are test-only and should not be used as staging credentials.
- API exception logging and test results do not include real passwords or refresh/access-token values.
- The report and source contain no production/database credentials.

## 4. Canonical HTML reference

`docs/htmlreference/state-of-the-flock.html` is untracked, not deleted or modified by Git against a tracked baseline. It is the canonical reference identified for this task and should be included in the release commit as a documentation/design artifact.

## 5. Migration review

All migration directories are in order:

1. `20260819000000_init`
2. `20261209120000_add_migration_source_fingerprints`
3. `20261210120000_add_follow_up_assignment_and_completion_note`
4. `20261211200000_revoke_legacy_refresh_sessions`

The initial migration creates the application tables and the Prisma-mapped `sessions.refreshToken` column. The source migration files add nullable migration fingerprints and follow-up assignment/completion fields without deleting existing rows.

The final refresh-session migration:

```sql
UPDATE "sessions"
SET "refreshToken" = 'legacy-revoked:' || "id",
    "revokedAt" = COALESCE("revokedAt", CURRENT_TIMESTAMP);
```

This migration:

- revokes all legacy sessions, including already-revoked records;
- overwrites legacy plaintext refresh-token values with a non-secret marker;
- does not delete users, People, sessions through cascade, attendance records, or organization records;
- requires existing users to authenticate again;
- does not reset passwords or account active flags;
- is compatible with the Prisma mapping of `refreshTokenHash` to the existing `refreshToken` database column.

No migration was executed against a development, staging, or production database during this review.

## 6. Deployment configuration

`render.yaml` is consistent in structure:

- Web and API are separate Free Node services in Frankfurt.
- A private PostgreSQL 16 staging database is configured.
- Web build embeds `/api/v1` through `STF_STAGING_API_URL`.
- API runtime uses `DATABASE_URL`, a generated JWT secret, exact `WEB_ORIGIN`, production mode, SameSite=None cookies, and proxy-hop configuration.
- `/api/v1/health/ready` is the API health check.
- Application startup does not execute migrations.

Resolved before staging:

- Confirm that the actual generated staging web origin matches `WEB_ORIGIN`.
- Confirm the migration list used by operator documentation includes all four migrations, including `20261211200000_revoke_legacy_refresh_sessions`.
- Supply an approved synthetic workbook or explicitly mark migration dry-run unavailable. `MIGRATION_SOURCE_FILE_PATH` is unset in the Blueprint and the real workbook is excluded.
- Apply migrations only against the positively verified staging database using the existing backup/migration procedure.
- Use unique one-time bootstrap credentials and remove them after synthetic account seed.

These are staging-execution requirements, not secret/code defects.

## 7. Excluded files

Do not include:

- `apps/api/.env`
- `apps/web/.env.local`
- Other ignored `.env*` files
- `node_modules`
- `dist`
- `.next`
- coverage output
- TypeScript build-info and Prisma generated artifacts
- `.log`, `.dump`, `.dump.enc`, key, certificate, or spreadsheet files
- Real church member data or historical workbooks

Only tracked `.env.example` and `apps/web/.env.example` are intended for Git.

## 8. Recommended commit and branch strategy

Use `restore/recovered-stf` as the release branch and do not rewrite or switch branches.

Before committing, stage only:

1. Dashboard/People/Gatherings implementation and tests.
2. Organization, User Management, Audit, and migration UI/backend changes.
3. Security remediation implementation and tests.
4. The four migration directories and validated Prisma schema.
5. Relevant release reports and the canonical HTML reference.

Recommended commit grouping:

1. `feat: complete Super Admin people organization and gathering workflows`
2. `fix: remediate refresh sessions password-change and authorization`
3. `fix: add audit pagination and migration merge review`
4. `test: add release-candidate API and frontend regressions`
5. `docs: add release and pre-push validation reports`

This is a recommendation only. No commit should be created until the final operator reviews all staged file names and diff contents.

## 9. Outstanding blockers

- Automated secret scanning is unavailable; manual scan is the only available evidence.
- Staging deployment documentation does not yet list the fourth refresh-session migration in the migration lists found under `docs/staging-deployment.md` and `docs/phase1-release-candidate.md`.
- The migration source is not configured for staging synthetic migration dry-runs.
- The existing Browser/Leaders test timeout warnings and React `act(...)` warnings remain test-quality warnings, not failing assertions.
- Live staging/Render verification was not performed.

## 10. Final verdict

**READY TO COMMIT AND PUSH**

The source and test set contain no confirmed secret file, real church member data, database dump, staged secret, or destructive migration. The local environment and browser-test credential files are ignored. The fourth migration is safe and session-only, but must be included in the staged migration set and staging migration documentation.
