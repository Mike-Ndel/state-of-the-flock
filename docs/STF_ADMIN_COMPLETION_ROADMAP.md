# State of the Flock — Administrative Completion Roadmap

**Purpose:** evidence-based plan for completing the Super Admin dashboard and administration workflows. This document plans work only; it does not authorize feature implementation, production activity, or historical-data import.

**Baseline reviewed:** repository branch `restore/recovered-stf`; checkout reports clean relative to its upstream branch before this roadmap change, with the prior root-level roadmap untracked. The roadmap is now maintained at this `docs/` path. Do not infer deployed revision from branch state.

## 1. Project overview and deployment state

STF is a Node.js/npm-workspace application with a Next.js 14 App Router web client, NestJS 10 API, PostgreSQL/Prisma data layer, reusable workbook migration pipeline, and Jest suites.

The requester reports that staging migrations were applied and verified current, `/health/ready` returned `{"status":"ok","database":"ok"}`, and the frontend was deployed. These are recorded as **operator-reported, not independently verified in this checkout**. `render.yaml` describes intended services, but checked-in `docs/phase1-release-candidate.md` and `docs/STF_END_TO_END_FUNCTIONAL_GAP_ANALYSIS.md` still describe no hosted Render resources/deployment revision and say live behavior is unavailable. No endpoint, deployment SHA, or credential was supplied for a live check. Do not repeat deployment or migration work solely because older docs are stale; first obtain and record current non-secret evidence (service URLs, deployed SHAs, migration status, readiness response). Never expose credentials.

No production database or historical workbook was accessed for this roadmap audit. Staging state must not be confused with production readiness. Historical workbook import and historical attendance remain blocked pending explicit human approval.

## 2. Confirmed architecture

- **Web:** Next.js admin routes under `apps/web/app/(admin)/admin`; shared admin components under `apps/web/components/admin`; API/auth clients under `apps/web/lib`.
- **API:** NestJS modules under `apps/api/src/modules`; JWT and permission guards; permission decorators; scoped service queries; Prisma transactions; audit events for supported actions.
- **Data:** `apps/api/prisma/schema.prisma` and four checked-in migrations: `20260819000000_init`, `20261209120000_add_migration_source_fingerprints`, `20261210120000_add_follow_up_assignment_and_completion_note`, `20261211200000_revoke_legacy_refresh_sessions`.
- **Migration:** `packages/migration-pipeline` stages workbook ingestion, normalization, validation, duplicate detection/classification and reporting. API review/import uses `MigrationBatch`, `MigrationReviewItem`, and source references.
- **Tests:** migration pipeline, API unit and opt-in PostgreSQL integration suites, web Jest/Testing Library suites, workspace typecheck/build scripts. An opt-in integration test is not evidence of live staging acceptance.

Relevant schema relationships include Area→Governor and Overseer scope; Service→Governor; Governor→Bacenta and scoped users; Bacenta→Person, attendance sessions and leaders; attendance records and follow-ups tied to people/organization. `OrgEvent` and `BacentaOrgEvent` preserve organization history. These references prohibit unsafe cascading deletion.

## 3. Inspection method and evidence rules

Inspected the current roadmap, repository state, admin route/module inventory, selected controllers/services/pages/tests, Prisma schema, migration pipeline and deployment/readiness documentation. Findings below distinguish source presence from tested workflow and live deployment evidence. No app code, schema, environment, deployment, or database was changed. No tests were run for this documentation task.

Evidence levels:

1. **Present:** model, route, page, or component exists.
2. **Implemented:** service and UI/API path appear connected.
3. **Tested:** focused unit/integration/frontend test exists; test execution must be separately reported.
4. **Accepted:** scoped browser/API workflow was exercised against an identified synthetic environment.
5. **Live verified:** current environment identity and observed result are recorded without secrets.

Do not label a task complete from a route, mock, compile, or stale report alone.

## 4. Existing administrative functionality inventory

| Capability | Current evidence and status |
|---|---|
| Authentication and forced password change | Implemented auth, refresh/session, CSRF/cookie and password-change paths with tests. Cross-role staging behavior still needs current acceptance evidence. |
| Super Admin dashboard | Admin summary API aggregates real Person, attendance, follow-up and audit data; `/admin` consumes the API with period controls and explicit unavailable/empty/error states. Synthetic database/browser acceptance is still pending. |
| Users | Super Admin can create, list/search/filter/get and deactivate accounts. Provisioning assigns a fixed role and required org scope. UI exposes a one-time temporary password and forced change. No supported edit, reset, reactivate, or role/scope-change lifecycle was found. |
| Areas | Create/list/rename/deactivate and admin directory exist. There is no safe delete, archive/reactivate lifecycle, impact explanation, or complete dependency-aware admin workflow. |
| Services | Create/list/update/deactivate paths and tests exist. Verify the full admin lifecycle, historical references and browser states before completion. |
| Governors | Create/list and relationships exist. No update/deactivate contract was found in the controller; lifecycle is incomplete. |
| Bacentas and organization | Create/list/detail/update/deactivate and predecessor/event history are present. End-to-end reassignment, historical attendance immutability and all affected user/member behavior still need acceptance. |
| People and first timers | Admin directory/detail/edit/filter/export and first-timer routes exist. No general duplicate resolution outside migration was established. |
| Attendance | API and admin routes support sessions, recording and review. Separate the Super Admin administrative experience from mobile role workflows; verify admin actions, filtering, state transitions and error/empty states. |
| Follow-up | Create/update/assign/complete, due state and notes exist in API/mobile/admin paths. Admin-side acceptance and report scope need verification. |
| Migration | Server-path dry-run, preview/review, duplicate decisions, explicit approval, transaction handling, retry/history are partly implemented. Browser upload is absent; Bacenta-pair resolution is explicitly unsupported in the UI; no real workbook reconciliation is approved. |
| Audit | Guarded API and paginated/filterable admin page exist. Cross-role scope, sensitive metadata and history behavior need acceptance. |
| Reporting | Dashboard summaries exist; a general admin report/export module was not found. Extend existing summaries where appropriate; do not duplicate them. |
| Roles/permissions | Fixed role/permission model and seeded matrix enforce API authorization. No permission-assignment administration UI/API was found; unrestricted custom roles are not justified. |
| Ministry | Prisma placeholder and unavailable page only. Business relationships and permissions are undefined. |
| System configuration | No persisted admin settings contract/model was found. Requirements are undefined. |

## 5. Corrected feature status matrix

Status applies to the administrative capability described, not every related mobile or API capability.

| ID | Capability | Corrected status | Reason |
|---|---|---|---|
| STF-AUTH-001 | Login, session security, password change | Implemented; acceptance pending | Source/tests exist; current staging browser matrix is not evidenced here. |
| STF-ADM-DASH-001 | Super Admin dashboard | Implemented locally; synthetic database/browser acceptance pending | Admin dashboard consumes source-backed summary data; API/UI tests pass, including retry, empty and global-scope denial. Growth and member classification remain explicitly unavailable because source definitions/snapshots are absent. |
| STF-ADM-USER-001 | Account lifecycle | Partially complete | Create/list/filter/deactivate exist; edit/reset/reactivate/role and scope changes absent. |
| STF-ADM-AREA-001 | Area lifecycle | Implemented locally; database acceptance pending | Create/list/rename/deactivate and guarded safe delete are present; focused API/UI tests and web typecheck pass. Isolated PostgreSQL lifecycle verification remains outstanding. |
| STF-ADM-SERVICE-001 | Service lifecycle | Implemented locally; database acceptance pending | Create/list/rename/deactivate paths and UI are covered by focused tests; API create-name validation is aligned to the UI/rename limit. No PostgreSQL acceptance was run. |
| STF-ADM-GOV-001 | Governor lifecycle | Implemented locally; database acceptance pending | Update/reassignment and guarded deactivation are implemented with focused API/UI checks; isolated PostgreSQL acceptance remains outstanding. |
| STF-ADM-BAC-001 | Bacenta lifecycle/reassignment | Implemented locally; database acceptance pending | Reassignment now uses a locked row and expected-current snapshot, records history, and preserves member/attendance links; focused tests pass. Isolated PostgreSQL acceptance remains outstanding. |
| STF-ADM-PEOPLE-001 | Member and first-timer administration | Implemented in core paths; safeguards need acceptance | Admin paths exist; general duplicate/reassignment safeguards and role acceptance incomplete. |
| STF-OPS-ADMIN-001 | Admin attendance | Implementation strengthened; acceptance pending | Atomic session retry, duplicate request rejection and focused admin filters verified; authenticated database readback remains. |
| STF-OPS-ADMIN-002 | Admin follow-up | Implemented locally; acceptance pending | Super Admin navigation and organizational/date filtering are exposed over existing scoped follow-up APIs; workflow/filter tests pass. Authenticated database readback remains. |
| STF-MIG-001…005 | Workbook migration | STF-MIG-001 implemented locally; remaining acceptance incomplete | Browser upload and synthetic upload-to-import tests exist; workbook mapping, Bacenta-pair resolution and authorized staging/database acceptance remain open. |
| STF-OVS-AUDIT-001 | Audit browsing | Partially complete | UI/API present; scope, privacy and history acceptance pending. |
| STF-OVS-REPORT-001 | Administrative reports | Not implemented as a general module | Existing dashboard summaries must be reused; report requirements need product agreement. |
| STF-ADM-ROLE-001 | Role/permission administration | Fixed matrix implemented; admin management absent | No evidence supports unrestricted custom role creation. |
| STF-OVS-MIN-001 | Ministry | Deferred | Placeholder only; business rules undefined. |
| STF-OVS-CONFIG-001 | System configuration | Deferred | No approved settings contract. |
| STF-QA-STAGE-001 | Staging/deployment acceptance | Reported complete in part; unverified here | Requester reports migration/readiness/frontend deployed; checked-in docs conflict and no live evidence is available. |

## 6. Priorities and execution phases

| Priority | Work |
|---|---|
| P0 | Browser workbook upload; safe preview/review/import and retry; explicit historical reconciliation gate; Area lifecycle data integrity. |
| P1 | User lifecycle and privilege safety; Governor/Service/Bacenta lifecycle and reassignment; admin attendance/follow-up acceptance; dashboard completion. |
| P2 | Audit acceptance; justified reporting/export; role visibility and fixed-role assignment administration; final cross-role acceptance. |
| Deferred | Ministry and system configuration until a product owner approves explicit requirements. Staging deployment itself is not to be repeated without evidence of a current blocker. |

### Phase A — Migration intake, preview and import

#### STF-MIG-001 — Browser workbook upload and secure intake

- **Priority/status:** P0 / Implemented locally; staging/browser acceptance pending.
- **Evidence:** `migration.controller.ts` now has a guarded multipart upload route; `migration.service.ts` validates and safely stages uploaded bytes, runs the existing pipeline, stores a safe basename/fingerprint and deletes temporary files. The admin page and API client now select/upload `.xlsx` files. Existing duplicate review, explicit import approval and transaction flow were reused.
- **Original blocker:** the API accepted only a JSON `sourceFilePath` or server `MIGRATION_SOURCE_FILE_PATH`; the browser page had no file input and the deployment artifact intentionally contained no workbook.
- **Remaining acceptance:** current authenticated browser session against the intended staging service and an approved isolated test database is not available in this checkout. This does not block the local implementation, but the task must not be marked fully accepted until that flow is observed.
- **Expected:** authorized Super Admin selects `.xlsx`, uploads to isolated temporary storage, and starts a dry-run without writing organization/member records.
- **Frontend:** selection, allowed type/size, progress/cancel/error, basename/fingerprint, retain batch history, loading/empty states.
- **Backend:** authenticated `migration:manage` endpoint; stream/size cap; extension plus content validation; generated storage name; path containment; cleanup on success/failure/expiry; never trust client path or MIME alone.
- **Database:** no schema change if upload is temporary; persist safe source label/fingerprint only.
- **Permissions:** Super Admin and `migration:manage` for upload and dry-run.
- **Errors:** empty, oversized, wrong type, malformed/unreadable, storage failure and unauthorized requests must fail before batch creation.
- **Tests:** focused API tests cover real multipart routing and the 10 MiB response, service validation/fingerprint/basename/cleanup and a synthetic XLSX upload through the actual parser, review resolution and import using fake Prisma; frontend tests cover selection, invalid extension/size, byte-progress/cancel client behavior and batch/report handoff.
- **Acceptance:** automated multipart route accepts the file and the synthetic upload→existing parser→review→import service flow succeeds with no pre-approval person writes. Manual authenticated staging browser/database readback remains pending. No historical workbook or attendance was used.
- **Verification results:** API migration service/controller: 45 tests passed; web admin migration and upload client: 24 passed; migration pipeline: 48 passed; API build passed; web production build passed; workspace typecheck passed when run after the Next build. One earlier concurrent typecheck/build attempt failed with transient `TS6053` missing generated `.next/types` files; the sequential rerun passed.
- **DoD:** code and focused local automated checks pass. Full feature acceptance remains pending until authorized isolated staging browser/API/database readback; no deployment was performed.
- **Dependencies/risks:** untrusted workbook parsing, disk exhaustion and temporary-file disclosure. Batch creation, both review-row sets and audit logging now run in one Prisma transaction; the focused failure-injection test verifies rollback when audit persistence fails. Do not add storage infrastructure/dependency without need and review.

#### STF-MIG-001 — Staging acceptance preparation

**State:** prepared; not executed. No staging host or database was contacted and no credentials were read or changed.

**Required configuration:**

| Setting | Service | Staging requirement |
|---|---|---|
| `NODE_ENV` | API | `production`; startup validates production auth configuration. |
| `DATABASE_URL` | API only | Existing private connection to the positively identified staging database. Never expose to browser/web build/logs. |
| `JWT_ACCESS_SECRET` | API | Existing host-generated strong secret, at least 32 characters. Do not rotate/create it as part of acceptance. |
| `WEB_ORIGIN` | API | Exact actual HTTPS origin of the staging web app, no path/trailing route. Blueprint has an expected static URL; verify actual host URL matches. |
| `AUTH_COOKIE_SAME_SITE` | API | `none` for cross-origin HTTPS web/API refresh cookies; production makes cookies Secure and refresh cookie HttpOnly. |
| `TRUST_PROXY_HOPS` | API | Blueprint says `2`; confirm against the actual host proxy chain. |
| `STF_STAGING_API_URL` | Web build | Host-provided API external URL used at build time to set `NEXT_PUBLIC_API_URL` with `/api/v1`. Confirm deployed web build points at the intended API. |
| `PORT` | API | Host-provided when applicable; app defaults to 4000. |

`MIGRATION_SOURCE_FILE_PATH` is **not required** for browser upload and is not set in `render.yaml`. Do not put a workbook in the deployment artifact or configure a server file path for this acceptance. `BOOTSTRAP_ADMIN_EMAIL` and `BOOTSTRAP_ADMIN_PASSWORD` are one-time seed inputs only; they are not runtime settings and must not be created/changed for this task. No migration, seed, backup, or deployment command is part of browser acceptance. The API must allow HTTPS CORS requests from the exact `WEB_ORIGIN`, including `Authorization` and browser-generated multipart `Content-Type` headers.

**Authentication and authorization:**

- Sign in through the staging web origin using an already provisioned synthetic Super Admin account. If its first-login password change is still required, complete that existing flow before upload. Do not create/reset credentials for this task.
- `JwtAuthGuard` requires a valid bearer access token and resolves an active account from the database on each request. `PermissionsGuard` protects all routes in `MigrationController`; class-level `migration:manage` applies to upload, batch history, review and import. The seeded `SUPER_ADMIN` role has that permission and global scope; other seeded roles do not.
- The browser upload sends `Authorization: Bearer …` and credentials over HTTPS. The bearer token must not be copied into screenshots, logs, notes, local/session storage or this roadmap. Cookie/CSRF testing applies to refresh/logout; upload authorization is the bearer JWT plus permission guard.
- A 401 means reauthenticate/refresh; 403 means verify deployed revision and existing role/permission assignment through the authorized admin path. Do not change grants to make acceptance pass.

**Safe test workbook:**

- Create a new synthetic `.xlsx` from the current template shape. Use only fictitious names/phones and unique labels such as `STF ACCEPTANCE <run-id>` for Area, Service, Governor and Bacenta. Do not copy or open the historical workbook.
- Include the required `START HERE` mapping and one Governor worksheet with valid headers. Include at least two unique valid STF codes confirmed absent from staging by read-only preflight. Include one exact duplicate candidate pair (same normalized name, Governor and Bacenta, different source rows/codes) so the UI demonstrates a duplicate warning; the reviewer must explicitly choose a supported disposition. A clean unique row is useful to prove a separately importable record. Include a malformed workbook separately for negative upload/structure checks.
- Keep a private operator record only of synthetic codes, generated batch ID, file byte size and SHA-256 fingerprint. Do not record sheet contents or real personal data. Query beforehand to ensure the synthetic codes and prefixed org names do not already exist. If they do, generate new values; do not edit or reuse existing records.
- The app will create new Area/Service/Governor/Bacenta/Person rows during approved import. `upsert` organization calls use empty update objects and existing-person checks do not overwrite. Leave resulting synthetic rows intact; this procedure must never delete or modify pre-existing rows.

**Exact staging acceptance procedure:**

1. **Identify the target first.** An authorized operator records the intended staging project/database name, current API and web deployed revision identifiers, and migration status from the host dashboard. Confirm it is staging, synthetic-only, and the API and web revisions contain the same reviewed STF-MIG-001 code. Confirm readiness at `/api/v1/health/ready` returns database-ready and liveness at `/api/v1/health/live` is healthy. Stop on identity/revision mismatch. Do not deploy or migrate as part of this procedure.
2. **Confirm auth and origin.** Open the exact staging HTTPS web URL, sign in with the existing synthetic Super Admin, finish any required first-password change, then confirm admin Data Migration loads. Confirm the API's `WEB_ORIGIN` and web `NEXT_PUBLIC_API_URL` target these exact services. Do not inspect/copy token or cookie values.
3. **Reject invalid files.** Try a zero-byte file, `.xls`, a text file renamed `.xlsx`, a malformed/truncated `.xlsx`, and an over-10-MiB upload. Wrong/empty/malformed files must show a safe actionable error and create no migration batch. Oversized requests must return 413 or equivalent clear UI feedback and must not reach parsing. Do not use a real workbook for this check.
4. **Upload synthetic workbook.** Select the synthetic `.xlsx`, verify its displayed filename/size, start upload, observe byte progress and validation completion. Cancel one disposable synthetic upload during transfer; see cleanup notes below. On successful dry-run, confirm a batch appears and report/preview counts and source worksheet/row references are visible. Before approval, confirm person count in DB is unchanged from preflight.
5. **Review candidate outcomes.** Inspect the exact duplicate pair and its source rows. Confirm both remain visible and neither was silently discarded. Exercise one explicit resolution supported by the product (for a merge, select an unambiguous canonical person in the same batch; for keep-separate, make explicit decisions on the relevant items). Verify reviewer, time, resolution and notes are persisted in batch view/audit. The current backend does not expose a Bacenta-pair resolver; do not treat pair rows as resolved/importable people.
6. **Approve once.** Read the confirmation with the exact eligible count. Approve only the synthetic batch. Check the result summary (`created`, `already existed`, `rejected`, `merged`, `invalid`, `unresolved`) and batch status. If any unexpected record or mismatch appears, stop; do not retry blindly.
7. **Read back and reconcile.** Use the read-only queries below with batch ID/fingerprint from the synthetic batch. Reconcile review item totals and outcomes to created source refs and the API result. Confirm only expected synthetic codes/org rows exist and existing preflight counts are unchanged.
8. **Retry test.** Reload the completed batch, attempt import again and verify the service rejects an already `IMPORTED` batch without adding rows. For a separate synthetic partial batch, explicitly approve one item, leave another unresolved, retry after resolving it, and verify the first source row is recognized as existing only by matching fingerprint/source row/person/org identity; no duplicate Person is created. Do not manufacture a collision with an existing non-synthetic record.
9. Record build revisions, role label (not credentials), synthetic batch ID, result counts, query outcomes, test date and issues. Keep workbook bytes and credentials out of shared reports. Leave synthetic rows in staging; do not clean/delete them as part of this task.

**Read-only database verification:**

First use the existing approved read-only operator path and positively identify the target. Do not create credentials or paste any connection URL. If no approved read-only path exists, stop at application results and record DB readback as blocked; do not broaden access. Query with bound parameters (`$1` etc.) in a read-only session. Obtain `batch_id` and `source_fingerprint` from the synthetic batch UI, not from a pasted workbook.

```sql
-- Confirm connected DB identity with the operator and host dashboard.
SELECT current_database() AS database_name, current_user AS database_role,
       inet_server_addr() AS server_address;

-- Batch status and source identity (bind $1 to the synthetic batch ID).
SELECT id, "sourceFile", "sourceFingerprint", status, "startedAt", "completedAt"
FROM migration_batches WHERE id = $1;

-- Candidate/disposition reconciliation for that batch.
SELECT "recordType", status, resolution, COUNT(*) AS item_count
FROM migration_review_items WHERE "batchId" = $1
GROUP BY "recordType", status, resolution
ORDER BY "recordType", status, resolution;

-- Imported persons must have source refs matching the batch fingerprint.
-- Bind $1 to the fingerprint returned by the batch query.
SELECT p."stfCode", p."fullName", a.name AS area_name, s.name AS service_name,
       g."displayName" AS governor_name, b.name AS bacenta_name,
       r.worksheet, r."rowNumber", r."sourceFingerprint"
FROM migration_source_refs r
JOIN people p ON p.id = r."personId"
JOIN bacentas b ON b.id = p."bacentaId"
JOIN governors g ON g.id = b."governorId"
JOIN areas a ON a.id = g."areaId"
JOIN services s ON s.id = g."serviceId"
WHERE r."sourceFingerprint" = $1
ORDER BY r.worksheet, r."rowNumber";

-- Import audit outcome for the batch (bind $1 to the synthetic batch ID).
SELECT action, "entityType", "entityId", metadata, "createdAt"
FROM audit_logs
WHERE "entityType" = 'MigrationBatch' AND "entityId" = $1
  AND action IN ('MIGRATION_DRY_RUN_STARTED', 'MIGRATION_ITEM_RESOLVED',
                 'MIGRATION_IMPORT_COMPLETED', 'MIGRATION_IMPORT_PARTIAL', 'MIGRATION_IMPORT_FAILED')
ORDER BY "createdAt";
```

Compare the returned People rows to the source row decisions: created rows have one `migration_source_refs` row with the batch fingerprint; merged/rejected rows do not become separate People; unresolved/invalid rows must remain unimported. The batch summary must be `IMPORTED` only when every person item has a final disposition. Organization names in the query must all carry the synthetic run prefix. These SELECT statements do not modify data.

**Temporary file and cancellation behavior:**

- Multer uses bounded in-memory storage (one file, 10 MiB maximum). No user-provided filename/path is used for storage; the service creates a private temp directory and fixed `source.xlsx` path under the OS temp directory.
- After normal success, parse failure, or a persistence exception, the service's `finally` removes the temporary directory recursively. Invalid extension/empty/non-ZIP-like files fail before creating the directory. Malformed workbook parsing fails before batch creation.
- If the browser cancels before multipart upload completes, the server does not call the service and no disk temp file has been created. If cancellation/network loss occurs after the server accepted the complete body and began parsing/persisting, the browser cannot cancel synchronous parsing/DB work: the server may finish creating a dry-run batch, then `finally` removes bytes. UI correctly tells the operator to refresh history to determine outcome.
- A hard process crash/host kill cannot run JavaScript `finally`. Free staging filesystem is ephemeral, but immediate cleanup after process termination is not proven and no startup sweeper exists. Normal success/error/cancel paths are covered; hard-crash cleanup remains a documented operational limitation, not a reason to mount persistent storage.

**Retry/idempotency evidence and check:**

- Import locks the batch row, serializing review and import. A completed `IMPORTED` batch is rejected on replay. Integration tests in `migration.postgres.integration.spec.ts` cover partial retry, duplicate prevention and rollback when run against the explicitly named local isolated test DB.
- Existing STF codes are skipped only when source fingerprint, worksheet, row, person details and organizational identity all match. A non-matching or unverified existing code is reported as an identity conflict and is not overwritten or silently skipped.
- Retry the same already completed batch once during staging and verify 409/no row-count change. For partial retry, compare per-source-row DB readback before/after and verify each synthetic source row has at most one Person. Starting a new batch for the same workbook is not equivalent to replaying a batch; inspect source fingerprint and collision outcomes and never assume the second batch is safe to import.

**Outstanding blockers:** current service URLs/deployment SHAs and the actual `WEB_ORIGIN`/build URL cannot be checked from this checkout; the checked-in deployment notes conflict with the requester-reported staging state. These application changes are local and have not been deployed (per instruction). No existing read-only staging DB path or permission to access it is present. Therefore this section is a procedure only; no authenticated staging acceptance or imported-record readback is claimed.

**Recommended next action:** an authorized staging operator should first publish/review the local STF-MIG-001 changes through the normal release path (deployment approval remains separate), then provide the non-secret staging web/API origins and deployed revision IDs and arrange an existing read-only database verification path. Run this checklist with the synthetic workbook only. If no suitable read-only DB access exists, record that limitation and stop before importing.

#### STF-MIG-002 — Workbook structure validation and preview

- **Priority/status:** P0 / Partially complete.
- **Evidence:** migration pipeline ingest/normalize/validate/detect/classify/report stages; browser upload is implemented under STF-MIG-001 and feeds the existing dry-run pipeline. The migration page presents report, counts, source rows and paginated review items.
- **Missing:** clearly surfaced required sheet/header failures, verified mapping of Area, Service, Governor, Bacenta and member records, and accurate UI preview coverage.
- **Expected:** preview identifies supported organization/member records, source worksheet/row, validation issues and counts without writes. Historical attendance stays out unless approved separately.
- **Frontend:** structural errors, mapping/required-column summary, record-type counts, source references, filters and pagination.
- **Backend:** reuse existing stages; return stable actionable structure errors; do not silently skip declared sheets/records.
- **Database:** review JSON/source refs remain traceable; add schema only for a demonstrated traceability gap.
- **Permissions:** `migration:manage`.
- **Errors:** distinguish invalid workbook structure (no batch where possible) from row-level review exceptions.
- **Tests:** synthetic valid/missing-sheet/header/column/empty/malformed workbooks; API and preview component tests.
- **Acceptance:** all supported source record types are accounted for; no silent omissions; summary totals reconcile with preview rows.
- **DoD:** synthetic workbook matrix passes and preview is accepted in browser.
- **Dependencies/risks:** STF-MIG-001; actual authorized workbook mapping remains unknown and cannot be inferred from synthetic examples.

#### STF-MIG-003 — Duplicate review and explicit resolutions

- **Priority/status:** P0 / Partially complete.
- **Evidence:** migration service and resolution DTO; UI supports person APPROVE, KEEP_SEPARATE, REJECT and MERGE; merge safety tests exist.
- **Missing:** clear comparison/history UX and a Bacenta-pair-specific resolution contract. UI currently states that pair candidates have no resolver. No duplicate is to be automatically deleted.
- **Expected:** human-reviewed source candidates and canonical targets; explicit decision and notes; retain traceability.
- **Frontend:** side-by-side identity comparison, unambiguous target selection, decision history/notes, clear separate person/pair workflows.
- **Backend:** validate target belongs to batch, prevent cycles/rejected targets/reimport of merge source; audit every resolution. Do not infer identity from name/phone alone.
- **Database:** retain source refs, decisions, reviewer and audit history; migration only for demonstrated missing decision history.
- **Permissions:** `migration:manage`.
- **Errors:** reject ambiguous, invalid, cross-batch, circular or stale decisions with actionable conflict response.
- **Tests:** merge/reject/separate/approve, concurrent/stale resolution, pair contract, audit and UI state.
- **Acceptance:** no auto-deletion; source cannot import separately after merge; target cannot be invalidated while referenced; every decision is auditable.
- **DoD:** synthetic duplicate scenarios pass API and browser acceptance.
- **Dependencies/risks:** STF-MIG-002; false identity matches and partial resolution.

#### STF-MIG-004 — Approval, transactional import and retry protection

- **Priority/status:** P0 / Implemented in part; verification required.
- **Evidence:** migration service eligibility checks, transaction logic, batch status/history and API integration suite; UI has separate confirmed “Approve import” and unclear-outcome reload behavior.
- **Missing:** complete browser acceptance for all organization/member types, count reconciliation, and confirmed idempotent retry behavior after partial failure/lost response.
- **Expected:** explicit final approval imports only eligible/resolved data atomically per documented batch semantics; retry cannot duplicate records; historical attendance excluded.
- **Frontend:** final count/disposition confirmation, clear success/partial/failure report, reload batch before uncertain retry.
- **Backend:** transaction boundaries, unique/source fingerprint checks, locking/concurrency and deterministic retry; audit approval/import results.
- **Database:** source identity and batch status consistent; no destructive overwrite; migration only if tests expose a real requirement.
- **Permissions:** `migration:manage`; approval stays explicit.
- **Errors:** preserve review state on rollback; report created/existing/merged/rejected/invalid/unresolved counts without claiming success on partial import.
- **Tests:** isolated PostgreSQL concurrency, forced rollback, replay, duplicate source and lost-response reload; frontend outcomes.
- **Acceptance:** one batch cannot double-import; failures leave explainable retryable state; reported counts match persisted records.
- **DoD:** all focused database tests and synthetic browser workflow pass against a positively identified isolated DB.
- **Dependencies/risks:** STF-MIG-003; real imports are irreversible from this UI and must remain human-approved.

#### STF-MIG-005 — Import history and historical reconciliation gate

- **Priority/status:** P0 / History exists; historical reconciliation blocked.
- **Evidence:** migration batches/source fingerprints and UI batch history; no authorized historical workbook inspected/imported in this audit.
- **Missing:** reconciliation report tying approved source counts, decisions and persisted results; documented human sign-off for the actual workbook.
- **Expected:** synthetic history is replayable/auditable; real historical import is a separately approved operator event. Attendance is excluded without separate approval.
- **Frontend:** immutable batch summary, source basename/fingerprint, dispositions, counts, failures and timestamp/actor.
- **Backend:** verify reconciliation from persisted batch/source identity; prevent a different file from being represented as the reviewed source.
- **Database:** preserve durable source fingerprint and audit links; avoid storing workbook content unnecessarily.
- **Permissions:** `migration:manage`; explicit human approval before real-data import.
- **Errors:** mismatched fingerprint or unreconciled counts blocks sign-off.
- **Tests:** source mismatch, batch reload, reconciliation counts, permission/audit; never use production data as fixtures.
- **Acceptance:** signed decision distinguishes synthetic from real data; actual workbook remains untouched until explicit approval; attendance remains separate.
- **DoD:** reconciliation evidence and approval are recorded by authorized human; otherwise task stays blocked.
- **Dependencies/risks:** STF-MIG-004; requires source owner and authorized workbook/retention decision.

### Phase B — Organizational administration and account lifecycle

#### STF-ADM-AREA-001 — Complete Area management lifecycle

- **Priority/status:** P0 / Implemented locally; isolated PostgreSQL and synthetic end-to-end acceptance pending.
- **Evidence:** `areas.controller.ts` now exposes delete under `area:manage`; `areas.service.ts` locks and checks all Governor and scoped User links (including inactive), refuses linked deletion with a clear conflict, deletes only an unlinked Area, audits the deletion, and maps restrictive FK races to a safe conflict. The Prisma Area relations to Governors and scoped Users have no cascade delete action; indirect organizational/history records remain protected through those parent links. `AdminOrgUnitsDirectory.tsx` shows active/inactive status, linked counts/restrictions, and requires explicit confirmation for an eligible delete. Existing create/list/rename/deactivation behavior remains in place.
- **Missing:** no Area-specific schema change is needed. Isolated PostgreSQL integration and synthetic full lifecycle acceptance have not been run; the master checklist remains open until that evidence exists.
- **Expected:** create/view/edit; delete only where no direct or historical dependency exists; otherwise deactivate/archive without cascading; show exactly which dependency prevents deletion.
- **Frontend:** Existing lifecycle/status and directory states remain; deletion now shows dependency counts/restrictions and an Area-specific confirmation panel. Server conflicts are displayed in the confirmation flow.
- **Backend:** Super Admin permission-guarded delete; transactionally check all direct Governor/User links and return clear conflict details; delete only the Area row, never cascade to org, person, attendance, follow-up or history records. A delete audit event is retained.
- **Database:** inspect all direct and indirect FK/event references first. Use restrictive deletion and existing history. Only add `archivedAt`/state if deactivation is insufficient and semantics are approved; no cascade migration.
- **Permissions:** `area:create`, `area:manage`, `area:view:all`; Super Admin `ALL` scope for admin directory/lifecycle.
- **Errors:** 404 missing, conflict with named dependency categories, duplicate/invalid name, forbidden; preserve all related records.
- **Tests/evidence:** `npm.cmd test -- --runInBand src/modules/areas/areas.service.spec.ts src/modules/areas/areas.controller.spec.ts` — 2 suites, 11 tests passed. `npm.cmd test -- --runInBand __tests__/admin-gatherings.spec.tsx` — 1 suite, 6 tests passed. `npm.cmd run typecheck` in `apps/web` passed. Tests cover safe-delete audit, inactive/direct dependency blocking, FK-race conflict, missing Area, `area:manage` enforcement, UI confirmation, restrictions and inactive status. No database integration test or real database was run.
- **Acceptance:** implementation behavior is covered by focused unit/UI tests; production/staging data was not accessed. Full task acceptance remains pending isolated PostgreSQL proof that FK restrictions preserve dependencies and synthetic create/list/rename/deactivate/delete lifecycle verification.
- **DoD:** not yet met; run focused API/frontend/database checks and synthetic end-to-end lifecycle in an explicitly isolated test environment before marking complete.
- **Dependencies/risks:** none; inspect schema and real dependency counts in identified test data. Any cascade semantics or inability to distinguish historical references requires human decision.

#### STF-ADM-USER-001 — Complete user account lifecycle

- **Priority/status:** P1 / Partially complete.
- **Evidence:** `users.controller.ts/service.ts`, user page and tests implement create/list/search/filter/get/deactivate; safe response select omits secrets; deactivation revokes sessions; creation uses fixed roles/org assignments and requires password change.
- **Missing:** supported account edit, credential reset, reactivate, role/scope change, session revocation policy and durable audit coverage for these actions.
- **Expected:** authorized Super Admin can view/edit approved contact data, reset credentials, force change, deactivate/reactivate, and change fixed role/scope with validation and audit.
- **Frontend:** detail/edit and explicit confirmation, one-time credential display, status/scope context, loading/error states.
- **Backend:** narrow DTOs and explicit routes; revoke sessions for reset/deactivation/privilege changes as policy dictates; prevent self-lockout/last-admin lockout; validate exactly one compatible org scope.
- **Database:** reuse User, Role, Session and AuditLog; schema changes only if approved lifecycle history is not represented.
- **Permissions:** existing user permissions; Super Admin only for role/scope and reset operations; no caller-controlled privilege bypass.
- **Errors:** reject invalid assignment, duplicate identity, stale update, last-admin lockout and unauthorized role escalation.
- **Tests:** API/service/UI lifecycle, session invalidation, forced-change, scope and audit; isolated database where needed.
- **Acceptance:** inactive accounts cannot authenticate; reset forces change; role/scope changes update access predictably and revoke relevant sessions; audit contains action but no secret.
- **DoD:** all supported transitions and denial cases pass focused tests and synthetic browser acceptance.
- **Dependencies/risks:** fixed role/scope policy confirmation; no password or token in logs/audit/UI after one-time display.

#### STF-ADM-SERVICE-001 — Verify Service lifecycle and history

- **Priority/status:** P1 / Implemented locally; isolated PostgreSQL and synthetic end-to-end acceptance pending.
- **Existing functionality:** `church-services.controller.ts/service.ts` support create, active-only list, Super Admin admin-directory, rename and audited soft-deactivation. All management routes require `service:manage`; the directory additionally checks Super Admin + `ALL` scope. Deactivation locks the Service row, refuses active Governor links, and only updates `isActive`; it does not delete Governor or downstream history. `AdminOrgUnitsDirectory.tsx` already provides create, rename, deactivation confirmation, active-Governor counts/restriction text and active/inactive status.
- **Implemented gap:** `CreateServiceDto` now enforces the same 100-character limit already used by rename and the UI. Duplicate create errors display the normalized name. No delete or archival route was added: deactivation is the history-preserving lifecycle action, and Service→Governor is a restrictive required relation.
- **Tests/evidence:** `npm.cmd test -- --runInBand src/modules/church-services` — 3 suites, 20 tests passed. Coverage includes create/duplicate/blank names, rename/missing/duplicate, deactivation with active Governor protection and inactive-history preservation, list visibility, management-route authorization, and DTO name length. `npm.cmd test -- --runInBand __tests__/admin-gatherings.spec.tsx` — 1 suite, 9 tests passed, including Service create/rename, confirmed deactivation/status, and blocked-state explanation. `npm.cmd run typecheck` in `apps/web` and `npm.cmd run build` in `apps/api` passed.
- **Database/acceptance gap:** no isolated PostgreSQL relationship-preservation test or synthetic end-to-end workflow was run; no staging/production database was accessed. The master checklist remains open until that evidence is recorded.
- **Acceptance:** local implementation criteria pass; full roadmap DoD is pending database and synthetic workflow evidence.
- **Dependencies/risks:** Area and Governor lifecycle semantics.

#### STF-ADM-GOV-001 — Complete Governor lifecycle

- **Priority/status:** P1 / Implemented locally; isolated PostgreSQL and synthetic end-to-end acceptance pending.
- **Existing functionality:** Governor create/list/detail and organization-page creation existed. Creation already required active Area/Service assignments; Bacenta and Governor account provisioning already reject inactive organizational targets.
- **Implemented:** `PATCH /governors/:id` supports rename and Area/Service reassignment under `governor:manage`, locks the Governor row, validates changed targets as active, writes an audit entry, and records reassignment in `OrgEvent`. `POST /governors/:id/deactivate` uses the same permission, blocks active Bacenta and Governor-account links with counts and next steps, and otherwise soft-deactivates only the Governor while preserving inactive relationships/history. The admin list shows active dependency counts, impact text, editable name/Area/Service, status, clear blocked state and explicit deactivation confirmation. Create/update names are trimmed and capped at 100 characters.
- **Dependency policy:** active Bacentas must be reassigned or closed and active Governor accounts must be deactivated or reassigned before Governor deactivation. This follows existing Bacenta close and inactive-assignment rules. Inactive relationships remain linked and are not cascaded or deleted.
- **Tests/evidence:** `npm.cmd test -- --runInBand src/modules/governors` — 4 suites, 15 tests passed. Tests cover create validation, active target checks, rename/reassignment audit and OrgEvent, missing/inactive target handling, active dependency protection, soft deactivation, scope listing, and route permissions. `npm.cmd test -- --runInBand __tests__/admin-organization.spec.tsx` — 1 suite, 15 tests passed, including Governor edit/reassignment, dependency messaging, and confirmed deactivation. Web typecheck and API build passed.
- **Database/acceptance gap:** no isolated PostgreSQL relationship test or synthetic end-to-end workflow was run; no staging/production database was accessed. The master checklist remains open pending that evidence.
- **Acceptance:** local implementation criteria pass. Full roadmap DoD remains pending isolated database and browser acceptance evidence.
- **Dependencies/risks:** deactivation intentionally requires operators to close/reassign active Bacentas and active Governor accounts first; no schema migration or hard-delete path was introduced.

#### STF-ADM-BAC-001 — Verify Bacenta lifecycle and reassignment history

- **Priority/status:** P1 / Implemented locally; isolated PostgreSQL and synthetic end-to-end acceptance pending.
- **Existing functionality:** create/list/detail/update/deactivate, admin directory impact counts, Governor reassignment OrgEvents and BacentaOrgEvent links, and safe close guards were already present.
- **Implemented:** update now locks the Bacenta row, rereads current state and requires the expected name/Governor snapshot. Stale edits return a conflict before mutation. A changed Governor is locked and revalidated as active with active Area/Service inside the transaction. The existing Bacenta id is updated once; member assignments, AttendanceSessions and AttendanceRecords are not rewritten. Existing OrgEvent/BacentaOrgEvent and audit records continue to record rename/reassignment. Create validation now matches the UI’s 100-character name limit. The UI explicitly says members and attendance stay attached, and the API sends the current snapshot for stale-write protection.
- **Permissions/errors:** existing `bacenta:create`, `bacenta:manage`, and scoped `bacenta:view:own` patterns remain; added focused route-guard coverage. Stale state and inactive Governor targets return clear conflicts; no cascade or delete route was added.
- **Tests/evidence:** `npm.cmd test -- --runInBand src/modules/bacentas` — 3 suites, 14 tests passed. Coverage includes route permissions, same-id reassignment, OrgEvent/audit writes, no person/attendance rewrite, stale snapshot rejection, and close protection. `npm.cmd test -- --runInBand __tests__/admin-gatherings.spec.tsx --testNamePattern="Bacenta"` — 1 suite, 2 Bacenta tests passed (8 unrelated tests skipped), including close blocker messaging and reassignment UI/API snapshot. Web typecheck and API build passed.
- **Database/acceptance gap:** no isolated PostgreSQL reassignment/concurrency/history test, attendance snapshot readback, or synthetic end-to-end workflow was run; no staging/production database was accessed. The master checklist remains open until that evidence is recorded.
- **Acceptance:** local implementation criteria pass; full roadmap DoD remains pending isolated database and browser acceptance.
- **Dependencies/risks:** reassignment keeps member and attendance record Bacenta IDs stable while the Bacenta’s current Governor context changes; historical reassignment is visible in organizational events.

#### STF-ADM-PEOPLE-001 — Member duplicate and reassignment safeguards

- **Priority/status:** P1 / Partially complete.
- **Evidence:** People CRUD, admin directory and migration source identity; unit and opt-in PostgreSQL tests.
- **Missing:** general admin duplicate decision path and verified reassignment history behavior beyond migration.
- **Expected:** conflicts are surfaced; no silent merge/overwrite; reassignment retains attendance/follow-up records.
- **Frontend:** show conflict context and current assignment; require explicit supported action.
- **Backend:** reuse transaction/scope and unique STF-code protections; do not infer identity automatically.
- **Database:** preserve stable IDs and history; do not rewrite attendance/follow-up ownership.
- **Permissions:** existing person permissions and scoped access.
- **Errors:** duplicate code, stale update, invalid target and out-of-scope action are explicit.
- **Tests:** unit, isolated PostgreSQL race/history and frontend conflict cases.
- **Acceptance:** no silent merge; code conflicts reported; prior activity remains queryable after reassignment.
- **DoD:** tests and synthetic role workflow pass.
- **Dependencies/risks:** STF-MIG-003 and STF-ADM-BAC-001; any merge contract requires human identity policy.

### Phase C — Administrative dashboard and workflows

#### STF-ADM-DASH-001 — Complete Super Admin dashboard statistics and states

- **Priority/status:** P1 / Implemented locally; synthetic database/browser acceptance pending.
- **Existing API and data definitions:** `/dashboard/admin-summary` already uses bounded date ranges, aggregate SQL and parallel Prisma counts. It returns all stored Person records (the model has no active-member flag); selected-week present and explicit-absent attendance records; first-time People created in the selected week; recorded OPEN+SUBMITTED sessions as pending reports (sessions that were never opened are not inferred); eight weekly/monthly attendance periods; six monthly registrations; Area/Service breakdowns of present marks; session statuses/details; recent audit activity; and open/overdue follow-up workload with type/date filters. The API rejects callers without both SUPER_ADMIN role and ALL scope. These definitions are labelled in the response and UI.
- **Unavailable data:** growth percentage needs historical membership/deactivation snapshots; member classification has no implemented classification rules/results; expected attendance needs historical roster snapshots. These remain explicit unavailable states and do not display fabricated values.
- **Frontend change:** `/admin` already consumed the real summary and provided selected-week/trend controls, loading and section-level empty states. Added a retry action for failed API loads. Errors remain errors and do not become zero-valued summaries.
- **Tests/evidence:** `npm.cmd test -- --runInBand src/modules/dashboard/dashboard.service.spec.ts` — 1 suite, 10 tests passed, including aggregate/date behavior and rejection of non-global Super Admin scope before queries. `npm.cmd test -- --runInBand __tests__/admin-dashboard.spec.tsx` — 1 suite, 5 tests passed, including live summary rendering, date/trend requests, loading, empty sections, error and retry. No API aggregation/schema change was needed because the required summary queries already existed.
- **Database/acceptance gap:** no isolated PostgreSQL comparison or authenticated browser workflow was run. No staging/production database was accessed. The master checklist remains open pending synthetic data readback/browser acceptance.
- **Acceptance:** local data-backed API/UI implementation criteria pass. Unsupported growth/classification values are honestly unavailable, not placeholder numbers. Full roadmap DoD remains pending synthetic database/browser evidence.
- **Dependencies/risks:** do not reinterpret registrations as membership growth or infer missing attendance submissions; historical roster and classification data remain absent.

#### STF-OPS-ADMIN-001 — Verify Super Admin attendance administration

- **Task mapping:** STF-ADM-ATT-001 is the implementation assignment for this existing roadmap item.
- **Priority/status:** P1 / Implementation strengthened; full acceptance pending.
- **Implemented in this pass:** session opening is an atomic upsert on the existing Bacenta/date unique key. Its empty update makes retries and concurrent opens return the persisted session without resetting status, marks or review metadata. The admin session page now calls this idempotent operation directly instead of performing a racy list-then-open check. Duplicate people in one record request are rejected before writes.
- **Existing functionality confirmed:** transactional, row-locked record/submit/review operations; present/absent marks; current-roster completeness before submit; unique session/member constraints; scoped session and admin history filters; Super Admin-only administrative directory; OPEN-only edits; submitted/reviewed state and reviewer metadata; history remains attached to its original session/Bacenta when current membership assignments change. The admin UI already has session directory filters, details and loading/empty/error handling.
- **Verification evidence:** API attendance service unit suite passed (23 tests); API build passed; web typecheck passed; `admin-gatherings.spec.tsx` passed (11 tests), including the new date/Area/status filter test. No staging/production database or authenticated browser acceptance was used.
- **Evidence:** attendance API/service plus admin session directories/detail routes and tests; mobile role workflows are separate.
- **Remaining:** isolated PostgreSQL checks for uniqueness/concurrency and transition persistence; authenticated Super Admin browser acceptance with synthetic records and database readback. No fabricated attendance or historical data was used.
- **Expected:** admin can perform only supported actions and see persisted OPEN/SUBMITTED/REVIEWED/LOCKED state with correct actor and date.
- **Frontend:** search/date/status filters, loading/empty/error, confirmation for irreversible transitions, accurate details.
- **Backend:** preserve uniqueness, completeness, permission and scope checks; audit reviewer metadata.
- **Database:** existing session/record state and constraints; no schema absent demonstrated gap.
- **Permissions:** attendance permissions for Super Admin plus service-side checks.
- **Errors:** duplicate sessions, incomplete records, stale transitions, forbidden scope.
- **Tests:** focused service/controller/UI plus isolated PostgreSQL transition and duplicate cases. Service behavior is covered locally; controller permission and browser-to-database acceptance still require dedicated evidence.
- **Acceptance:** browser state matches persisted values; forbidden transitions are denied; no mobile-only behavior assumed as admin proof.
- **DoD:** synthetic admin acceptance with database readback.
- **Dependencies/risks:** STF-ADM-BAC-001 for historical roster expectations.

#### STF-OPS-ADMIN-002 — Verify Super Admin follow-up administration

- **Priority/status:** P1 / Implemented locally; acceptance pending.
- **Implemented in this pass:** added a Follow-Ups destination under the Super Admin console and admin aliases for the existing create/list/edit/assign/complete workflow. The admin view exposes Area, Governor, Bacenta and due-date filters. One list request now supplies records for all tabs; Today and Overdue badges derive from that result, and switching tabs makes no additional request. Overdue state continues to be derived by the existing scoped API update/query path from OPEN records whose due date is before the current time.
- **Existing functionality confirmed:** transactional create/update/assignment/completion with audit events; per-person organizational scope checks; eligible assignee validation; completed records cannot be edited or completed twice; list queries combine actor scope and filters; API controller requires `followup:manage:own_unit`.
- **Verification evidence:** API follow-up service/controller suites passed (13 tests); API build passed. Web follow-up/admin-routing tests passed (23 tests); web typecheck passed; web production build passed and includes `/admin/follow-ups` and `/admin/follow-ups/new`. Focused follow-up UI suite passes (7 tests), including accurate inactive-tab counts and no refetch on tab change. No staging/production system or database was accessed.
- **Missing:** authenticated Super Admin browser acceptance and synthetic database readback for filters, assignment/completion and overdue transition; no isolated PostgreSQL integration run.
- **Expected:** follow-ups can be searched, assigned/reassigned/completed with notes under permission and scope; overdue derives from persisted due/status data.
- **Frontend:** admin list/filter, loading/empty/error, assignment and completion note feedback are implemented locally; browser acceptance remains.
- **Backend:** reuse transactional concurrency/scope logic; audit supported actions; do not add duplicate workflow.
- **Database:** existing FollowUp fields/migration; no new state without requirement.
- **Permissions:** follow-up permissions and role scope.
- **Errors:** invalid assignee, stale/concurrent completion, invalid due date and out-of-scope target.
- **Tests:** existing focused unit/integration plus admin UI and isolated DB assertions.
- **Acceptance:** assignment/completion and overdue display must match persisted data for Super Admin and scoped roles; verify with synthetic database readback.
- **DoD:** synthetic browser/API acceptance complete.
- **Dependencies/risks:** STF-ADM-PEOPLE-001 and role matrix.

### Phase D — Oversight and authorization

#### STF-OVS-AUDIT-001 — Complete audit history acceptance

- **Priority/status:** P2 / Partially complete.
- **Evidence:** audit controller/service, guarded page, filters/pagination and tests.
- **Missing:** verify Super Admin versus Overseer scoping, sensitive fields, large-history navigation and filter accuracy.
- **Expected:** authorized history is readable and paginated with no secrets or out-of-scope events.
- **Frontend:** truthful loading/empty/error, filter reset, stable pagination and details that redact sensitive metadata.
- **Backend:** enforce row scope in query and safe metadata selection; preserve actor/action/time/entity fields.
- **Database:** AuditLog remains append-only for these workflows; no destructive cleanup.
- **Permissions:** audit read permission and scope; never grant broader access for UI convenience.
- **Errors:** invalid filters and unavailable pages are clear; no partial scope leakage.
- **Tests:** API scope/redaction/pagination and browser tests with synthetic users/logs.
- **Acceptance:** role views and totals match source queries; passwords, tokens, credentials and secrets absent.
- **DoD:** cross-role browser acceptance and focused tests pass.
- **Dependencies/risks:** user/org lifecycle actions must emit consistent events.

#### STF-ADM-ROLE-001 — Make fixed roles and permissions administratively visible and safe

- **Priority/status:** P2 / Fixed matrix works; management/visibility absent.
- **Evidence:** Role, Permission and RolePermission schema, seed matrix, guards and user provisioning role selection.
- **Missing:** clear permission visibility and safe fixed-role reassignment; role-change audit event. No demonstrated need for arbitrary custom roles.
- **Expected:** Super Admin can see role meaning/permissions and assign only seeded roles with compatible org scope; permission matrix changes remain code/seed controlled unless explicitly approved.
- **Frontend:** read-only role permission summary and guarded role/scope change integrated with user lifecycle.
- **Backend:** expose safe fixed-role catalog; validate assignment/scope; invalidate sessions where required; audit before/after role identifiers without secrets.
- **Database:** reuse current models; no custom-role schema/change absent product requirement.
- **Permissions:** Super Admin-only role management, protected against self-escalation and last-admin lockout.
- **Errors:** unknown role, incompatible scope, stale assignment and forbidden update rejected.
- **Tests:** permission guard, service/controller escalation denials, session revocation, audit and UI matrix.
- **Acceptance:** no user can grant own privilege; fixed role permissions match guards; changes are auditable.
- **DoD:** synthetic role matrix passes API and browser checks.
- **Dependencies/risks:** STF-ADM-USER-001; business owner must define any request for custom roles.

#### STF-OVS-REPORT-001 — Add justified administrative reports and safe exports

- **Priority/status:** P2 / Not implemented as a general module.
- **Evidence:** dashboard summary and directory CSV paths exist; no general report module found.
- **Missing:** approved report inventory, historical filters, accurate totals and safe exports for member/org/attendance/follow-up data.
- **Expected:** extend current summary/query services; implement only reports supported by existing workflows and approved definitions.
- **Frontend:** report selectors/filters, totals, empty/loading/error states and export feedback.
- **Backend:** scoped queries, bounded date windows/pagination and formula-safe CSV escaping; export only authorized fields.
- **Database:** no report tables unless an explicit requirement demonstrates need.
- **Permissions:** per-data permission and scope; exports must not broaden access.
- **Errors:** invalid ranges and unavailable data explicit; no fabricated counts.
- **Tests:** totals against synthetic source records, role-scope denial, CSV formula injection, encoding and empty states.
- **Acceptance:** each report definition is approved; totals reconcile to source; exports are safe and scope-correct.
- **DoD:** approved report set and tests/browser acceptance complete.
- **Dependencies/risks:** metric definitions and retention/export policy require product-owner clarification. Do not duplicate existing dashboard aggregates.

#### STF-QA-ROLE-001 — Complete administrative route and role authorization matrix

- **Priority/status:** P1 / Needs verification.
- **Evidence:** JWT/permission guards, scoped query helpers, route and permission tests.
- **Missing:** one current four-role permitted/denied matrix covering admin pages, API IDs, forced-password-change restrictions and export/migration actions.
- **Expected:** Super Admin workflows work; Overseer/Governor/Leader access is limited to seeded permission and organization scope.
- **Frontend:** hide unavailable actions and handle server 403; server remains authoritative.
- **Backend:** enforce permissions and scope on every route/service; no trust in client role fields.
- **Database:** synthetic fixtures only; no production data.
- **Permissions:** validate seeded fixed-role matrix; do not alter architecture without demonstrated requirement.
- **Errors:** safe 401/403 responses without sensitive existence leaks.
- **Tests:** API ID-guessing and route matrix, frontend visibility, forced-change and session cases.
- **Acceptance:** permitted and denied cases documented for all four roles; no scope bypass.
- **DoD:** full matrix passes with isolated synthetic identities and current staging evidence.
- **Dependencies/risks:** user/role/org tasks; resolve any product-specific permission ambiguity before changing grants.

### Deferred administrative modules

#### STF-OVS-MIN-001 — Ministry requirements decision (implementation deferred)

- **Priority/status:** Deferred / Not implemented.
- **Evidence:** reserved `Ministry` model and unavailable admin page; no defined member/user/org relationship or role contract.
- **Missing:** approved use cases, membership relationship, lifecycle, permissions, scope and audit rules.
- **Expected/frontend/backend/database/permissions/errors/tests/acceptance/DoD:** no implementation until written requirements cover all these items and data ownership. Then create a new scoped task and tests before coding.
- **Dependencies/risks:** explicit product-owner approval; inventing relationships risks corrupting authorization and reporting.

#### STF-OVS-CONFIG-001 — System configuration requirements decision (implementation deferred)

- **Priority/status:** Deferred / Not implemented.
- **Evidence:** no persisted settings model/admin API; environment configuration is documented separately.
- **Missing:** named settings, owner, allowed values, scope, audit, deployment and secret classification.
- **Expected/frontend/backend/database/permissions/errors/tests/acceptance/DoD:** no settings UI or database model until explicit requirements identify each setting and test. Keep secrets in protected environment, not admin database/UI.
- **Dependencies/risks:** product and operations approval; avoid introducing a generic settings store without demonstrated need.

## 7. Cross-feature dependencies

1. MIG-001 → MIG-002 → MIG-003 → MIG-004 → MIG-005; stop dependent import work on any source identity, transaction or permission blocker.
2. Area lifecycle precedes safe Service/Governor scope changes; Service/Governor policy precedes Bacenta reassignment acceptance.
3. User role/scope lifecycle depends on approved org lifecycle rules and feeds the authorization matrix.
4. Member reassignment and attendance/follow-up acceptance depend on stable organizational history.
5. Dashboard/report totals depend on verified source workflows and approved metric definitions.
6. Audit acceptance depends on administrative actions emitting complete safe audit events.
7. Ministry and configuration remain independent deferred decisions; neither blocks core admin completion unless a product owner marks it required.

## 8. Security and data-integrity requirements

- Never cascade-delete organization/member/attendance/follow-up/audit/history data. Prefer inactive/archive state when dependencies exist.
- Positively identify every database before commands; synthetic isolated DB only for tests. No production writes or destructive DB operations without explicit approval.
- Never import or inspect the real historical workbook without explicit authorization. Keep historical attendance out unless separately approved.
- Validate workbook content server-side, bound upload size/time/storage, generate filenames, contain paths, and remove temporary files.
- Reuse API permission guards and service scope checks; frontend visibility does not grant access.
- Do not log passwords, reset credentials, tokens, workbook contents, connection strings or sensitive audit metadata.
- Make import approval explicit, auditable, transactional and replay-safe. Report partial outcomes truthfully.
- Exports must be role-scoped and formula-safe. Dashboard/report values must come from real queries and distinguish empty from unavailable.
- Session revocation policy must be explicit for deactivation, reset and privilege/scope changes.

## 9. Testing and verification requirements

For each feature, inspect its current focused tests first; add focused tests only for changed behavior. Run the narrowest relevant suites. Do not run opt-in PostgreSQL suites without approved isolated database variables and positive identity checks. Never use real organizational data as fixtures.

Before marking tasks accepted, use relevant API/controller/service tests, frontend tests, and database integration tests where relationship, transaction or concurrency behavior matters. For browser acceptance, use synthetic data and record role, environment identity, observed state transitions and readback. Builds/typecheck do not replace workflow acceptance. Run broad workspace suites only at a milestone or when focused changes warrant them.

## 10. Future AI-agent execution protocol

1. Work on one feature at a time; read only this task and its direct dependencies.
2. Before coding, inspect branch/status and relevant code/tests; do not reset, clean, stage or discard user work.
3. Write a short plan and reuse existing contracts/components/services. Avoid refactors, new dependencies and unrelated redesigns.
4. Preserve working behavior. Implement only approved requirements and add focused tests for changed behavior.
5. Stop dependent work on a critical blocker, failed critical test, security issue, database-integrity concern, unexpected migration, missing dependency or human decision. Report it immediately.
6. Verify feature behavior at the appropriate evidence level; do not mark complete from compilation or route existence.
7. Update this roadmap with status, evidence, tests and remaining risks after each completed feature.
8. Do not deploy, push, alter production configuration/data, or run destructive database work without explicit approval. Do not repeat reported staging work without first reconciling current evidence.

### Five-feature reporting protocol

After every five successfully completed features, report completed IDs, delivered behavior, changed files, tests/results, build/typecheck state, open issues, overall progress, and next five tasks. Report immediately on any blocker listed above; do not wait for five.

## 11. Token and resource efficiency

- Avoid repeated full-repository scans and rereading this entire roadmap; use task sections and targeted `rg` searches.
- Inspect relevant tests before edits; keep plans and progress messages concise.
- Avoid speculative enhancements and unnecessary docs/dependency changes.
- Run focused verification before broad suites; record results once in this roadmap.
- Maintain a concise feature progress record with evidence so later agents can resume without repeating work.

## 12. Git and deployment safety

- Check branch, status, untracked files and relevant history before every feature.
- Never reset/clean, discard changes, force-push or overwrite unrelated files.
- Never deploy or push without explicit approval. Never expose secrets or run production migrations.
- Verify database identity and environment before any DB command; staging is not production.
- For staging, use current service/deployment SHAs, migration status and health response. Repository `render.yaml` is intended configuration, not proof of live state.
- Review deployment cost/resource changes before provisioning; deployment/restore remains operator-controlled.

## 13. Definition of administrative completion

- [ ] STF-MIG-001–005 meet acceptance; actual historical workbook import has explicit approval and reconciliation, or is formally deferred; attendance remains separately approved.
- [ ] Area lifecycle safely handles delete versus archive/deactivation with dependent-record proof and explanatory UI.
- [ ] Service, Governor and Bacenta lifecycle/reassignment preserve history and pass role-scoped acceptance.
- [ ] User lifecycle, fixed-role/scope changes, session revocation and audit controls pass.
- [ ] Super Admin dashboard displays only verified, source-backed metrics and honest states.
- [ ] Admin attendance and follow-up workflows pass synthetic browser/API/database acceptance.
- [ ] Audit views pass scope, privacy, filters and pagination acceptance.
- [ ] Reporting is implemented only for approved definitions or explicitly documented out of scope; exports are safe.
- [ ] Ministry and configuration are implemented from approved requirements or explicitly deferred by product decision.
- [ ] Four-role route and authorization matrix passes.
- [ ] Focused and required integration tests pass; current staging evidence is reconciled. No critical/high data-integrity or security issue remains.

## 14. Known blockers and decisions

1. **Staging evidence conflict:** requester reports migrations/readiness/frontend deployed; checked-in release/gap docs say no hosted deployment and lack live evidence. Obtain current service URLs, SHAs, migration status and health response before changing staging status.
2. **Historical workbook:** not inspected; source owner/authorization, workbook version/fingerprint, organization/member reconciliation and approval are missing.
3. **Attendance migration:** excluded until separately approved.
4. **Migration pair review:** define whether and how Bacenta-pair candidates are resolved; current UI says no resolver.
5. **Area delete semantics:** confirm whether empty soft-deactivated Areas can ever be hard-deleted, retention requirements and precise dependency impact details. Default is no cascade and preserve history.
6. **Governor deactivation:** decide how assigned users/Bacentas behave; no silent reassignment.
7. **User reset/reactivation:** define identity verification, credential delivery, self/last-Super-Admin protections and session invalidation policy.
8. **Reporting:** product owner must define required reports, periods, fields, exports and retention; do not guess.
9. **Role management:** confirm fixed role matrix is intended; custom roles are out of scope absent requirement.
10. **Ministry/system settings:** relationships and settings are undefined; remain deferred.
11. **Current browser acceptance:** repository docs do not prove current cross-role staging acceptance, even where local synthetic suites passed.

## 15. Master progress checklist

- [ ] STF-MIG-001 — Browser workbook upload and secure intake (implemented locally; staging/browser acceptance pending)
- [ ] STF-MIG-002 — Workbook structure validation and preview
- [ ] STF-MIG-003 — Duplicate review and explicit resolutions
- [ ] STF-MIG-004 — Transactional import and retry protection
- [ ] STF-MIG-005 — Import history and historical reconciliation gate
- [ ] STF-ADM-AREA-001 — Complete Area lifecycle
- [ ] STF-ADM-USER-001 — Complete user lifecycle
- [ ] STF-ADM-SERVICE-001 — Verify Service lifecycle/history
- [ ] STF-ADM-GOV-001 — Complete Governor lifecycle
- [ ] STF-ADM-BAC-001 — Verify Bacenta lifecycle/reassignment
- [ ] STF-ADM-PEOPLE-001 — Member duplicate/reassignment safeguards
- [ ] STF-ADM-DASH-001 — Complete Super Admin dashboard
- [ ] STF-OPS-ADMIN-001 — Admin attendance acceptance
- [ ] STF-OPS-ADMIN-002 — Admin follow-up acceptance
- [ ] STF-OVS-AUDIT-001 — Audit acceptance
- [ ] STF-ADM-ROLE-001 — Fixed-role visibility/assignment safety
- [ ] STF-OVS-REPORT-001 — Approved reports and safe exports
- [ ] STF-QA-ROLE-001 — Four-role authorization matrix
- [ ] STF-OVS-MIN-001 — Ministry decision/requirements
- [ ] STF-OVS-CONFIG-001 — Configuration decision/requirements
- [ ] STF-QA-STAGE-001 — Reconcile current staging deployment evidence
