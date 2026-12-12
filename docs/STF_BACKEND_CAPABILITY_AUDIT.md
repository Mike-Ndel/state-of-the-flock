# STF Backend Capability Audit

**Scope:** Backend source and database design only. This audit does not assess frontend behavior, connect to a database, run migrations or seeds, or execute tests.

**Repository state inspected:** `restore/recovered-stf`, HEAD `ccc22bb7d3827b3296860b0bf09d305c3f53e8fa`; the working tree was clean at inspection. Findings are based on the checked-in source at that commit.

## 1. Executive summary

STF's backend supports authenticated, role-scoped church directory management; account provisioning; attendance sessions and review; follow-up assignment and completion; a current-Sunday dashboard summary; audit-log retrieval; and a Super Admin-only, review-gated Excel migration process. PostgreSQL constraints and transactional row locks protect several important operations, notably attendance transitions, person edits, follow-up writes, and migration import/review serialization.

This is a usable core management API, not a complete church administration backend. Organizational entities can be created and read but not edited, deactivated, moved, or deleted through API routes. People can be edited but not archived/deleted; there is no general historical reporting or export API. User lifecycle has provisioning and deactivation but no reactivation, credential reset, or self-service recovery endpoint. The Ministry, organizational event/history and LOCKED attendance concepts exist in the schema but are not operational workflows.

The current source includes unit tests and four PostgreSQL integration suites. **No tests were executed during this audit**, so this document does not claim that current tests pass or that database behavior was runtime-verified. The integration files provide test coverage evidence for locking and transactions, subject to running them in a positively isolated PostgreSQL environment.

Concrete implementation observations requiring attention are listed in §10. Most important are plaintext refresh-token persistence in `Session`, a `service:manage` read permission that is not applied to `GET /services`, the mismatch between the seeded Overseer audit permission and the Super Admin-only audit implementation, and the lack of server-side enforcement of `mustChangePassword`.

## 2. Complete backend module inventory

Nest modules are registered in `apps/api/src/app.module.ts`; API paths below include the global `/api/v1` prefix set in `apps/api/src/main.ts`.

| Module | Implemented responsibility | Main implementation and test evidence |
|---|---|---|
| Auth | Login, session issuance/renewal/revocation, password change, current profile, browser CSRF/cookie handling and rate limits. | `modules/auth/auth.controller.ts`, `auth.service.ts`, `auth-http-security.ts`, `auth-rate-limiter.ts`; controller/service/security/rate-limiter/JWT specs. |
| Users | Super Admin user listing, creation and deactivation. | `modules/users/users.controller.ts`, `users.service.ts`, DTOs; controller/service and query DTO specs. |
| Areas | Create and scope-filtered list. | `modules/areas/areas.controller.ts`, `areas.service.ts`; no area service spec found. |
| Church services | Create and active-service list. | `modules/church-services/church-services.controller.ts`, `church-services.service.ts`; no service spec found. |
| Governors | Create, list and get one with Area/Service/Bacenta relations. | `modules/governors/governors.controller.ts`, `governors.service.ts`; no dedicated spec found. |
| Bacentas | Create, list and get one with people. | `modules/bacentas/bacentas.controller.ts`, `bacentas.service.ts`; service spec exists. |
| People | Create, scoped search/list/read, compare-and-swap editing, generated STF codes. | `modules/people/people.controller.ts`, `people.service.ts`, DTOs; unit and PostgreSQL integration specs. |
| Attendance | Open/find/list sessions, record marks, submit, approve or return. | `modules/attendance/attendance.controller.ts`, `attendance.service.ts`; unit and PostgreSQL integration specs. |
| Follow-up | Create, scope/filter list, assignee lookup, update and complete. | `modules/follow-up/follow-up.controller.ts`, `follow-up.service.ts`, DTOs; unit, controller, DTO and PostgreSQL integration specs. |
| Dashboard | Scope-aware, current-Sunday summary and pending follow-up count. | `modules/dashboard/dashboard.controller.ts`, `dashboard.service.ts`; service spec. |
| Audit | Filtered read and filter-option discovery for audit events. | `modules/audit/audit.controller.ts`, `audit.service.ts`; service spec. |
| Migration | Workbook dry-run, batch/item inspection, resolutions, import and audit summaries. | `modules/migration/migration.controller.ts`, `migration.service.ts`, `eligibility.ts`; unit, eligibility and PostgreSQL integration specs. |
| Health | Public liveness and database readiness probes. | `modules/health/health.controller.ts`; controller spec. |
| Prisma | Shared Prisma client lifecycle. | `modules/prisma/prisma.module.ts`, `prisma.service.ts`. |

Shared enforcement code is in `common/guards`, `common/decorators`, `common/scope`, `common/filters` and `common/types`. The separate `packages/migration-pipeline` package implements workbook ingestion and reconciliation; it is a library/CLI pipeline, not a separate HTTP service.

## 3. API endpoint inventory

All routes are prefixed `/api/v1`. Except the health checks and routes explicitly marked otherwise, APIs require a valid Bearer access token. `RequirePermissions` means every listed permission is required; `RequireAnyPermission` means at least one is required. Scope is independently resolved from the persisted user role and assignment by `JwtStrategy`, then enforced by service queries/assertions.

| Method and route | Controller/service; access | Operation, request and behavior |
|---|---|---|
| `POST /auth/login` | AuthController → AuthService; public, rate limited | Body `identifier`, `password`. Looks up active email/phone and bcrypt-compares. Creates access JWT (15 min), random refresh session (30 days), and LOGIN audit event. Trusted browser origin receives refresh/CSRF cookies and access token; non-browser receives the token-body response. Invalid credentials are generic 401. Login limits: 30 per IP/15 min and 10 per IP+normalized identifier/15 min, held in process memory. |
| `GET /auth/csrf` | AuthController; public, origin-checked for browser | Creates CSRF token, sets CSRF cookie, returns `{ csrfToken }`. |
| `POST /auth/refresh` | AuthController → AuthService; public refresh-session credential | Cookie use requires CSRF; Origin is checked when present for header-token use. Cookie or `X-Refresh-Token` accepted. Rate limited 60/IP/min. Rejects absent, expired or revoked refresh session; returns access token. Refresh token is not rotated. |
| `POST /auth/logout` | AuthController → AuthService; public refresh-session credential | Cookie path requires CSRF; optional header token supported. Revokes matching session, clears auth cookies, returns `{ success: true }`. Missing token is treated as idempotent logout. |
| `POST /auth/change-password` | JWT | Body current and new password strings. Verifies current bcrypt hash, writes new cost-12 hash, clears `mustChangePassword`, revokes refresh sessions and writes PASSWORD_CHANGED audit event. Wrong current password gives 403. These writes are separate operations rather than one transaction. |
| `GET /auth/me` | JWT | Returns persisted profile, role, permissions, scope-related Area/Governor/Bacenta data and `mustChangePassword`. |
| `GET /health/live` | HealthController; public | Lightweight process liveness response `{ status: "ok" }`; does not check dependencies. |
| `GET /health/ready` | HealthController; public | Runs Prisma `SELECT 1`; returns readiness and database status, or generic 503 without exposing connection details. |
| `GET /users` | UsersController → UsersService; `user:view:all`, ALL scope | Query DTO: `search`, `roleName` (four seeded roles), `isActive` (`true`/`false`). Returns safe selected user fields, newest first, capped at 200. Service refuses non-ALL scope. Search covers account contact and organizational names. |
| `GET /users/:id` | UsersController → UsersService; `user:view:all`, ALL scope | Returns one selected user and role/scope relation data; absent ID is 404. Password hash/session data are not returned. |
| `POST /users` | UsersController → UsersService; `user:create` (seeded only for Super Admin) | DTO accepts email and/or phone, one of four roles, and role scope IDs. Role/scope relationship is validated: Super Admin no org FK; Overseer exactly Area; Governor exactly Governor; Leader exactly Bacenta. Generates temporary random password, bcrypt cost 12, sets `mustChangePassword`, audits USER_CREATED and returns the temporary password to the authorized creator. Duplicate contacts/FK conflicts can fail. |
| `POST /users/:id/deactivate` | UsersController → UsersService; `user:deactivate` | Marks account inactive, revokes active sessions and writes USER_DEACTIVATED. No delete or reactivate route. The operations are not visibly wrapped in a single transaction. |
| `POST /areas` | AreasController → AreasService; `area:create` | Body `name` string minimum length 1. Creates globally unique Area and AREA_CREATED audit event. Duplicate name returns conflict. |
| `GET /areas` | AreasController → AreasService; any `area:view:all` or `area:view:own` | Lists all Areas for ALL scope or assigned Area for AREA scope. Other scope levels are forbidden by scope utility. |
| `POST /services` | ChurchServicesController → ChurchServicesService; `service:manage` | Body `name` minimum length 1. Creates unique Service and SERVICE_CREATED audit event; duplicate name conflicts. |
| `GET /services` | ChurchServicesController → ChurchServicesService; JWT only (no permission decorator) | Lists active services alphabetically. Any authenticated user can invoke it even though `service:manage` is the only service permission seed. |
| `POST /governors` | GovernorsController → GovernorsService; `governor:create` | Body `displayName` minimum length 1, `areaId`, `serviceId`. Both related records must exist. Creates Governor and GOVERNOR_CREATED audit event. |
| `GET /governors` | GovernorsController → GovernorsService; any `governor:view:all` or `governor:view:own` | ALL lists all; Area scope filters assigned Area; Governor scope filters own record; Bacenta scope is denied by scope builder. Includes Area and Service. |
| `GET /governors/:id` | GovernorsController → GovernorsService; same any permission | Retrieves related Area/Service/Bacentas then asserts Area/Governor scope. Missing record 404. |
| `POST /bacentas` | BacentasController → BacentasService; `bacenta:create` | Body `name` minimum length 1 and `governorId`; Governor must exist. Duplicate display names are allowed, including under different Governors; creates BACENTA_CREATED audit event. |
| `GET /bacentas` | BacentasController → BacentasService; `bacenta:view:own` | Lists ALL or rows filtered to current Area/Governor/Bacenta scope, including Governor. |
| `GET /bacentas/:id` | BacentasController → BacentasService; `bacenta:view:own` | Retrieves Bacenta with Governor/Area and people, then asserts scope; missing record 404. |
| `POST /people` | PeopleController → PeopleService; any `person:create` or `person:manage` | Body `fullName` nonempty string, `bacentaId`, optional phone, `isFirstTimer`, optional explicit STF code. Bacenta must exist and be in actor's scope. Generated code is `STF-#####`; retries bounded to five only on STF-code unique collision. Creates PERSON_CREATED audit event in transaction. |
| `GET /people` | PeopleController → PeopleService; any `person:view:own_unit` or `person:view:all` | Query `search` (case-insensitive full-name contains), `bacentaId`, `isFirstTimer`. Scope condition is ANDed with filters. Returns all matching rows alphabetically, no pagination. Controller maps every supplied `isFirstTimer` other than exact `true` to false rather than rejecting invalid values. |
| `GET /people/:id` | PeopleController → PeopleService; same any view permission | Returns person with Bacenta/Governor after scope check; 404 if absent, 403 outside scope. |
| `PATCH /people/:id` | PeopleController → PeopleService; any `person:manage` | Body requires `expected` snapshot of fullName, phone (including null), isFirstTimer, bacentaId; editable fields are fullName, phone, isFirstTimer, bacentaId. Locks person row, checks current and target Bacenta scope, atomically compares all expected editable fields, rejects stale update with 409, and audits changed fields in the transaction. No delete/archive endpoint. |
| `POST /attendance-sessions` | AttendanceController → AttendanceService; `attendance:record` | Body Bacenta ID and ISO date. Bacenta must exist/in scope. Unique Bacenta+date returns existing session if found; otherwise creates OPEN. No audit event for opening. |
| `GET /attendance-sessions` | AttendanceController → AttendanceService; any attendance view permission | Query `status`, `areaId`, `governorId`, `bacentaId`, `dateFrom`, `dateTo`; scope is always included. Returns matching sessions with present/absent/total-mark counts, newest date first; no pagination. Query values are not bound through a DTO. |
| `GET /attendance-sessions/:id` | AttendanceController → AttendanceService; any attendance view permission | Reads one session with Bacenta hierarchy and marks/persons after scope check. |
| `POST /attendance-sessions/:id/records` | AttendanceController → AttendanceService; `attendance:record` | Body `marks` nonempty array of `{ personId, present }`. Locks session, requires OPEN, verifies every person belongs to session Bacenta, upserts each mark. Concurrent state transition is serialized by the same PostgreSQL row lock. Mark updates themselves have no individual audit event. |
| `POST /attendance-sessions/:id/submit` | AttendanceController → AttendanceService; `attendance:submit` | Locks session, requires OPEN, changes to SUBMITTED and records submitter/time plus ATTENDANCE_SUBMITTED audit event in one transaction. Repeated/non-OPEN submission conflicts. |
| `POST /attendance-sessions/:id/review` | AttendanceController → AttendanceService; `attendance:review` | Body decision APPROVE or RETURN, optional notes (required for RETURN). Locks session and requires SUBMITTED. APPROVE -> REVIEWED; RETURN -> OPEN. Stores reviewer/time/notes and corresponding audit event transactionally. |
| `POST /follow-ups` | FollowUpController → FollowUpService; `followup:manage:own_unit` | Body personId, type from HOME_VISIT/PHONE_CALL/WHATSAPP/COUNSELING/OTHER, optional note/date/assignee. Locks person and checks current assignment/scope; default assignee is actor; specified assignee must be active and authorized for person scope. Creates row and audit in one transaction. |
| `GET /follow-ups` | FollowUpController → FollowUpService; same permission | Filters `status`, personId, dueBefore/After, areaId, governorId, bacentaId. First promotes expired OPEN records within actor scope to OVERDUE, then lists matching records with person and assignee; status/due ordered, no pagination. Automatic overdue transition has no audit event. |
| `GET /follow-ups/assignees` | FollowUpController → FollowUpService; same permission | Query personId required in practice. Checks person scope and returns active users whose role permission and assignment authorize that person; exposes ID/email/phone/role. |
| `PATCH /follow-ups/:id` | FollowUpController → FollowUpService; same permission | Optional type/note/assignee/dueDate updates. Locks person first and follow-up second, checks live assignment scope and refuses DONE rows. Assignee must remain authorized; due date recalculates OPEN/OVERDUE. Changed fields are audited in transaction. |
| `POST /follow-ups/:id/complete` | FollowUpController → FollowUpService; same permission | Optional note/completionNote; locks person and follow-up, checks scope, rejects already DONE, marks DONE with timestamp/note and audit event in same transaction. It does not require actor to be current assignee. |
| `GET /dashboard/summary` | DashboardController → DashboardService; JWT only | Returns in-scope total members, first timers, current UTC Sunday attendance present/absent and percentage, submission status, OPEN/OVERDUE follow-up count, open/submitted session IDs. Area scope also returns Bacenta/submission coverage. Percentage is null when no marks. This is a single-day summary, not historical reporting. |
| `GET /audit-logs` | AuditController → AuditService; `audit:view:all` AND service ALL scope | Query action, entityType, userId, dateFrom/dateTo. Returns newest first, user contact fields, default 100/max500; controller exposes no take/page parameter, so effective route limit is 100. Invalid date strings become invalid Date filters and may error. |
| `GET /audit-logs/filter-options` | AuditController → AuditService; same guard/scope | Returns distinct action names and entity types. |
| `GET /migration/batches` | MigrationController → MigrationService; class-level JWT + `migration:manage` | Lists batches newest first. |
| `POST /migration/batches` | Same | DTO optional `sourceFilePath`. Service reads configured/default server file, calculates SHA-256, runs migration pipeline, stores batch and person/Bacenta-pair items, writes MIGRATION_DRY_RUN_STARTED audit, returns batch ID and pipeline report. This is server path ingestion, not browser upload. File-path selection is operationally sensitive. |
| `GET /migration/batches/:id` | Same | Returns batch plus status counts and person/item/import-final-disposition summaries. |
| `GET /migration/batches/:id/items` | Same | Filters status, recordType, resolution; page/pageSize (defaults 1/100, max 500); stable ID ordering; returns `{items,total,page,pageSize,totalPages}`. |
| `POST /migration/batches/:id/items/:itemId/resolve` | Same | Resolution APPROVE/REJECT/KEEP_SEPARATE/MERGE, optional merge target key and notes. MERGE requires target key, other actions reject it. Serializes with import under batch row lock; target must be unique person item, not self, rejected or already merged; canonical target with incoming merges cannot be rejected/merged until sources are re-resolved. Writes reviewedBy/reviewedAt and MIGRATION_ITEM_RESOLVED audit. |
| `POST /migration/batches/:id/approve-import` | Same | Transactionally locks batch, re-reads decisions, checks fingerprint and eligibility, validates codes/source refs, detects within-batch duplicate STF codes, verifies existing-person identity by fingerprint/source row plus detailed stored fields, creates organizational/person/provenance rows, finalizes valid rejected/merged/imported dispositions, and returns counts/reasons. Partial batches remain AWAITING_REVIEW; only fully finalized batches become IMPORTED. Success/partial/failure audit events are recorded. Repeated imported batch conflicts. |

## 4. Detailed business capabilities

### Authentication and user lifecycle

There is no public registration. A Super Admin provisions users through `POST /users`; bootstrap seeding creates the first Super Admin. Passwords are bcrypt-hashed with cost 12. Production auth config fails startup when JWT secret or bootstrap values are missing/weak; development fallbacks are explicitly local-only in `config/auth-config.ts`.

Browser sessions use exact trusted-origin checks, HttpOnly refresh cookie, secure production cookie settings, CSRF token validation for cookie-backed refresh/logout and HTTPS-oriented production cookie configuration. Non-browser clients retain explicit refresh-token body/header flow. Access JWT is 15 minutes; refresh sessions expire after 30 days and are revocable. Refresh tokens are not rotated on refresh. Login throttling is an in-memory limiter, so limits are per-process and do not aggregate across API instances.

`mustChangePassword` is set on provision/bootstrap and cleared on successful password change. It is included in login/profile responses, but backend route guards do not generally restrict a user with this flag to changing their password. The initial bootstrap CLI/seed is not an HTTP endpoint. There is no password reset/forgot-password, account reactivation, role-change or credential reset endpoint, notwithstanding the seeded `user:reset-credentials` permission.

### Organization management

Area → Governor (linked to Area and Service) → Bacenta is the operational hierarchy. Services are globally unique. Bacenta names are deliberately not unique; they are distinguishable by ID and Governor. Create/list/read operations exist. No API operations edit names, change a Governor's Area/Service, transfer Bacentas, close/deactivate entities, or delete records. `OrgEvent`/`BacentaOrgEvent` hold split/merge/rename/governor-change/closed vocabulary and historical links but there is no controller/service for event creation or organizational history.

### People and duplicates

Person registration requires an in-scope Bacenta. STF codes are unique in the database. Explicit codes are accepted subject to uniqueness; generated codes use the current lexical maximum and a bounded retry for unique conflicts. The list endpoint supports name search, Bacenta filter and first-timer filter, but no pagination. Update uses client-supplied expected state and atomic comparison to prevent stale overwrite; allowed fields include Bacenta reassignment only when actor is authorized for both current and target Bacenta. The migration duplicate detector flags candidate matches for human review; it does not automatically merge by name/phone. There is no backend person deletion/archive or general duplicate adjudication outside migration review.

### Attendance

Lifecycle implemented: unique Bacenta/date session `OPEN` → `SUBMITTED` → `REVIEWED` on approval, or `SUBMITTED` → `OPEN` on return. Record marks are upserted while OPEN; repeat recording changes marks until submit. Database uniqueness protects one session per Bacenta/date and one mark per person/session. All writes/transitions lock the session row in PostgreSQL transaction and recheck state; record and review/submit conflict safely. LOCKED exists in enum but no route moves a session to LOCKED. Session opening is idempotent at the read-existing level, though simultaneous opens can race at the unique index and are not explicitly retried. Read/list supports current scope and counts but has no pagination or dedicated historical analytics. Session open and individual marks are not audited; submission/review/return are.

### Follow-up

Follow-ups support types, optional notes/due date, assignment to an active authorized user, due-state handling and completion note/timestamp. Create, update and complete use transactions and audit. Person row is locked before follow-up row, matching people reassignment lock order; fresh persisted Bacenta assignment is used for authorization. `GET` has a side effect: it transitions overdue OPEN items to OVERDUE without audit. Scope/permission is unit-based; actor need not be assigned follow-up. There is no delete/reopen operation for DONE items.

### Dashboard and reporting

Only `/dashboard/summary` exists as a statistical/reporting endpoint. It calculates current (most recent UTC Sunday) membership and first-timer counts, attendance numerator/denominator and rounded percentage, session status or MIXED, pending follow-ups and IDs. Area users also receive per-Bacenta submission coverage. These are live independent queries, not a transactionally consistent snapshot. No date-range reporting, trend, export, member retention, giving, ministry or attendance history aggregation endpoint was found.

### Audit events

Audited actions written by the inspected services include LOGIN, PASSWORD_CHANGED, USER_CREATED, USER_DEACTIVATED, AREA_CREATED, SERVICE_CREATED, GOVERNOR_CREATED, BACENTA_CREATED, PERSON_CREATED, PERSON_UPDATED, ATTENDANCE_SUBMITTED, ATTENDANCE_APPROVED, ATTENDANCE_RETURNED, FOLLOW_UP_CREATED, FOLLOW_UP_UPDATED, FOLLOW_UP_COMPLETED, MIGRATION_DRY_RUN_STARTED, MIGRATION_ITEM_RESOLVED, and migration import completed/partial/failed. Metadata varies and may include names, IDs, notes, user agent/IP, workbook source path or import counts/diagnostics.

Audit rows have nullable actor, action/entity, JSON metadata, timestamp; they have no immutable organizational scope snapshot. Read is therefore deliberately restricted to ALL scope. Some operational changes are not audited: opening attendance sessions, individual mark create/update, overdue auto-transition, and some no-op edits. Several organization/user service mutations are not wrapped together with their audit write in a transaction, so a successful entity mutation could persist if the subsequent audit write fails.

### Excel migration

`packages/migration-pipeline` implements XLSX ingestion, normalization, ID generation, duplicate detection, classification, validation and reconciliation reports. It expects a `START HERE` worksheet with mapping data plus mapped Governor worksheets; preserves worksheet/row provenance; validates worksheet existence; flags near-duplicates for review rather than auto-merging; and generates deterministic STF IDs from sorted worksheet/row order subject to checks. `run-dry-run` is a CLI; the API dry-run reads a server-side file path. No browser upload is implemented.

API review records are persisted in MigrationBatch/ReviewItem with nullable SHA-256 workbook fingerprint. Decisions can approve, reject, keep separate or merge source to a canonical record key. Import rejects missing/invalid codes, missing/mismatched provenance, duplicate eligible STF codes within batch, identity mismatches and uncertain existing-code matches; existing-person identity requires same workbook fingerprint/source worksheet/row and matching stored person/organization attributes. Rejected records are excluded; merged sources are finalized only after a valid canonical target is imported or verified existing. Import/review requests serialize on batch row lock; import is transactional and retryable while unresolved. There is no schema-level FK from JSON candidate/source keys to the batch target; service validation protects the operation. Source fingerprint is nullable for backward compatibility; worksheet and row alone cannot establish workbook identity for old provenance rows. Historical legacy batch correctness cannot be concluded from code inspection alone.

## 5. Role and permission matrix

Roles and grants below come from `apps/api/prisma/seed.ts`; guards/decorators and service scope checks determine effective access. This is not inferred from the role names. `—` means no seeded grant/route combination found. `ALL` is global; other scope constraints are stated explicitly.

| Resource / operation | SUPER_ADMIN | OVERSEER | GOVERNOR | LEADER |
|---|---|---|---|---|
| User create/deactivate/read | Create, deactivate, list/read all; ALL | — | — | — |
| Area create/read | Create, view all | View assigned Area | — | — |
| Service create/list | Create; list available to any JWT account | List (JWT route) | List (JWT route) | List (JWT route) |
| Governor create/read | Create; all read | Own-Area read | Own Governor read | — |
| Bacenta create/read | Create; all read | Area-filtered read only via `bacenta:view:own` not granted | Own-scope read | Own Bacenta read |
| Person create/read/update | Create/manage and all read | Own-unit read only; no create/manage | Create/read own unit; no update | Create/read own unit; no update |
| Attendance open/record/submit/read/review | All | Review and area read; cannot open/record/submit under seed | Open/record/submit/read own unit; no review | Open/record/submit/read own unit; no review |
| Follow-up create/read/assign/update/complete | Unit permission plus ALL scope; any authorized active in-scope assignee | — (no followup permission seeded) | Own Governor unit | Own Bacenta |
| Audit read | `audit:view:all`, ALL | Seeded `audit:view:own_area`, but not usable: controller demands all and service requires ALL | — | — |
| Migration | Full `migration:manage`, ALL | — | — | — |

No seeded role currently contains the `MINISTRY_LEADER` role; the authenticated-user TypeScript union mentions it, but `JwtStrategy.resolveScope` rejects unknown persisted role names. `user:reset-credentials`, `area:manage`, `governor:manage`, `bacenta:manage`, `person:view:all` for non-Super Admin and some other permission keys are seeded as vocabulary but lack corresponding routes/grants on non-Super-Admin roles.

### CRUD and workflow summary

| Resource | Create | Read | Update | Delete/archive | Submit/review/other |
|---|---|---|---|---|---|
| Users | Super Admin | Super Admin | Password self-change; no profile/role edit | Deactivate only, no reactivate/delete | Bootstrap seed; revoke sessions on password change/deactivation |
| Areas/Services/Governors/Bacentas | Create routes with permissions | Scoped reads | No routes | No routes | Org event history schema only |
| People | In-scope create | In-scope list/read | `person:manage`, CAS | No route | Generated STF code; migration review separate |
| Attendance | Open session and write marks | Scoped session/list | Marks while OPEN | No route | Submit; review APPROVE/RETURN |
| Follow-up | Create | Scoped list/assignee lookup | Scoped update unless DONE | No route | Mark overdue on list; complete once |
| Migration | Dry-run batch/items | Batch/item inspection | Review resolutions | No deletion route | Approve/import; transaction and partial outcome |

## 6. Organizational hierarchy and scope enforcement

`AuthenticatedUser` is built from persisted account/role state, not trusted request-supplied scope. `JwtStrategy` loads role permissions and resolves Super Admin to ALL, Overseer to assigned AREA, Governor to assigned GOVERNOR, Leader to assigned BACENTA; missing assignment or unknown role makes authentication fail. Scope builders in `common/scope/scope.util.ts` construct Prisma filters for Areas/Governors/Bacentas/People/Attendance/Follow-ups. Single-record reads/writes call `assertInScope` against actual related IDs. Service query filters are combined with user filters so a query parameter narrows scope rather than replacing it.

The `PermissionsGuard` supports all-required (AND) and any-required (OR) metadata. With no permission metadata it permits the request after other guards run. Thus route-level JWT does not imply a particular named permission. `/services` is the visible example. Scope for a resource may still be enforced in service even when a permission is absent, but `GET /services` is global list of active service names and carries no data scope.

## 7. Database models and relationships

Schema is `apps/api/prisma/schema.prisma`. Three migration directories are present: `20260819000000_init`, `20261209120000_add_migration_source_fingerprints`, and `20261210120000_add_follow_up_assignment_and_completion_note`. This audit inspects their existence and current schema shape, but does not run or independently apply SQL.

| Model / enum | Purpose and important relationships/constraints | Capability status |
|---|---|---|
| `Area` | Unique name, active flag, Governors, Overseer assignments. | CRUD beyond create/read is absent. |
| `Service` | Unique name, active flag, Governors. | Create/read active only. |
| `Governor` | Area + Service FKs, display name, active flag, Bacentas, user assignments. | Create/read only. |
| `Bacenta` | Governor FK, nonunique name, optional predecessor/successor history, active flag, people/sessions/users, optional migration ref. | Create/read only. |
| `OrgEventType`, `OrgEvent`, `BacentaOrgEvent` | Split/merge/rename/governor-change/closed event with Bacenta predecessor/successor links. | Database structure only; no operational API. |
| `Ministry` | Unique name, active flag. | Database structure only; not seeded or wired to routes/roles. |
| `MigrationStatus` | MIGRATION_READY, CONFIRMED, NEEDS_REVIEW, DUPLICATE_CANDIDATE, DATA_CONFLICT, UNRESOLVED. | Used by Person and migration review items. |
| `Person` | Unique STF code, name/phone/first timer/status, Bacenta FK; attendance, user, ID log, follow-ups, optional source reference. | Operationally created/read/updated, no archive/delete. |
| `PersonIdGenerationLog` | One-to-one person provenance for generated IDs, worksheet/row/original value/actor/time. | Written for migration-generated codes; no read API found. |
| `SessionStatus` | OPEN, SUBMITTED, REVIEWED, LOCKED. | LOCKED has no transition operation. |
| `AttendanceSession` | Bacenta/date unique; submit/review actor/time/notes; child records. | Full main workflow except locking/close/delete. |
| `AttendanceRecord` | Person/session FKs, Bacenta snapshot, present, unique person per session. | Upsert while session OPEN; snapshot preserves historical unit. |
| `FollowUpType`, `FollowUpStatus`, `FollowUp` | Type, notes/completion, optional assignee, due/status, creator and completion time; person/user relations. | Create/read/update/complete. No delete/reopen. |
| `User` | Optional unique email/phone, password hash, role FK, optional one role assignment FK, optional unique linked Person, active/must-change flags, sessions/audits/follow-ups. | Account operations limited by API lifecycle. Role/scope consistency is service-enforced, not a DB check constraint. |
| `Role`, `Permission`, `RolePermission` | Role catalog, permission catalog and composite role-permission relation. | Seeded RBAC source. |
| `Session` | User FK, unique refresh token, client metadata, expiry/revocation timestamps. | Refresh lifecycle; token field is stored as the raw token value. |
| `AuditLog` | Optional user FK, action/entity IDs, JSON metadata, timestamp. | Write-only across services plus scoped read; no scope snapshot or tamper-evident chain. |
| `MigrationBatch` | Source file, nullable workbook fingerprint, status string, start/completion timestamps. | Batch lifecycle implemented. Status is string rather than enum/check constraint. |
| `MigrationReviewItem` | Batch FK, record type/status, JSON source/candidate, notes, reviewer, resolution string. | Review/import workflow implemented; JSON item references validated in service. |
| `MigrationSourceRef` | Optional unique person or Bacenta FK, worksheet, row, nullable fingerprint. | Provenance written for migration imports; worksheet/row not globally unique and workbook fingerprint nullable for legacy compatibility. |

### Migration compatibility

The fingerprint migration adds nullable fingerprint fields so older source references remain representable. This supports backward compatibility, but those null-fingerprint rows cannot by themselves prove which workbook produced a worksheet/row reference. Current import refuses identity skip when existing-person evidence is insufficient and requires a fingerprint on the batch. The historical consequences for batches created before fingerprinting require data-level audit against a safe restored snapshot; no such audit was performed here.

## 8. Business rules and data-integrity protections

- **Authentication:** active account lookup; bcrypt compare; JWT secret validated for production; inactive users rejected on each JWT validation. Refresh-session credentials are revocable and expiry checked.
- **Authorization:** permission guard is server-side; organizational scope comes from role FKs in database; query scoping and explicit entity assertions prevent user-controlled scope escalation.
- **User assignment:** service validates one expected scope FK per role; contact uniqueness is database-enforced. New accounts start with a generated temporary secret and must-change marker.
- **People:** unique STF code; generation conflict retries are bounded and target only STF-code unique conflicts; edit locks row and compares expected state; source/target scope checked for Bacenta reassignment.
- **Attendance:** unique session per Bacenta/date, one mark per person/session; session row lock serializes mark writes and submit/review state transitions; audit for submitted/reviewed transitions is in transaction.
- **Follow-up:** person lock then follow-up lock; persisted assignment is re-read for updates/completion; active assignee scope validated; write and corresponding audit share transaction.
- **Migration:** SHA-256 workbook fingerprint; dry-run review, explicit decision; no identity from name/phone alone; duplicate code and malformed source checks; merge target revalidation; one batch lock shared by review/import; PostgreSQL transaction; retries after partial resolution; completion only when every person item is imported or has supported final disposition. Failure audit is attempted after transaction rollback.
- **Input:** global `ValidationPipe` strips no unknown fields silently (`whitelist:true`, `forbidNonWhitelisted:true`, `transform:true`). DTO validation is uneven: several list filters are raw query strings, and services do not paginate most large lists.
- **Transactions/audit:** people create/update, attendance transition, follow-up changes, migration import/review contain their audit writes transactionally. Other entity creation and user deactivation/password change use multiple independent writes, so data and audit/session revocation can diverge if a later write fails.

## 9. Implementation and test verification

### Test files inspected (not executed)

- Auth: `auth.controller.spec.ts`, `auth.service.spec.ts`, `auth-http-security.spec.ts`, `auth-rate-limiter.spec.ts`, `strategies/jwt.strategy.spec.ts`.
- Shared access/error handling: `permissions.guard.spec.ts`, `scope.util.spec.ts`, `safe-exception.filter.spec.ts`.
- Users: `users.controller.spec.ts`, `users.service.spec.ts`, `list-users-query.dto.spec.ts`.
- Organization: `bacentas.service.spec.ts`; no dedicated Areas, Services or Governors service spec found in module tree.
- People: `people.service.spec.ts`, `people.postgres.integration.spec.ts`, `update-person.dto.spec.ts`.
- Attendance: `attendance.service.spec.ts`, `attendance.postgres.integration.spec.ts`.
- Follow-up: `follow-up.service.spec.ts`, `follow-up.controller.spec.ts`, DTO spec, `follow-up.postgres.integration.spec.ts`.
- Dashboard: `dashboard.service.spec.ts`.
- Audit: `audit.service.spec.ts`.
- Health: `health.controller.spec.ts`.
- Migration: `migration.service.spec.ts`, `eligibility.spec.ts`, `migration.postgres.integration.spec.ts`.
- Pipeline: package `src/__tests__` specs for ingestion, normalization, validation, classification, duplicate detection and ID generation.

The PostgreSQL integration tests are the appropriate evidence type for row locking, transactions, concurrent requests and idempotency. Unit tests can verify service decisions but do not alone prove PostgreSQL locking. No database was contacted, and **no test or build command was run for this audit**. Therefore all statuses in the next section are source/test-file evidence classifications, not claims of passing execution.

### Capability classification

| Capability | Classification | Basis and verification limit |
|---|---|---|
| Auth/login/session/password change | IMPLEMENTED, TEST EVIDENCE LIMITED | Controller/service/security/JWT test files exist; not run. Refresh-token storage and lifecycle risks remain. |
| User provision/list/read/deactivate | IMPLEMENTED, TEST EVIDENCE LIMITED | Controller/service/query DTO specs exist; not run. No reset/reactivation flow. |
| Area/Service/Governor/Bacenta create/read | IMPLEMENTED, TEST EVIDENCE LIMITED | Code exists; only Bacenta dedicated service spec found. No live DB behavior verified. |
| People create/list/read/edit and STF allocation | IMPLEMENTED, TEST EVIDENCE LIMITED | Unit and real-Postgres integration specs exist; not run here. |
| Attendance record/submit/review | IMPLEMENTED, TEST EVIDENCE LIMITED | Unit and real-Postgres integration specs exist; not run here. |
| Follow-up assignment/update/completion | IMPLEMENTED, TEST EVIDENCE LIMITED | Unit and real-Postgres integration specs exist; not run here. |
| Dashboard summary | IMPLEMENTED, TEST EVIDENCE LIMITED | Service spec exists; no historical reporting API. |
| Audit retrieval | IMPLEMENTED, TEST EVIDENCE LIMITED | Service spec exists; current list is Super Admin only and limited. |
| Migration pipeline and import | IMPLEMENTED, TEST EVIDENCE LIMITED | Pipeline/API unit and PostgreSQL integration specs exist; not run here; real workbook not inspected. |
| Health probes | IMPLEMENTED, TEST EVIDENCE LIMITED | Controller spec exists; readiness uses Prisma query. |
| Ministry management | DATABASE STRUCTURE ONLY | Model only; no service/controller/route/seed role. |
| Org event history | DATABASE STRUCTURE ONLY | Models/enums exist; no operational API. |
| Attendance LOCKED state | PARTIALLY IMPLEMENTED | Enum exists; no operation transitions to LOCKED. |
| Account reset/reactivation/recovery | NOT IMPLEMENTED | No matching route/service operation found. |
| Org entity update/deactivate/delete | NOT IMPLEMENTED | No matching routes/services found. |
| Person archive/delete | NOT IMPLEMENTED | No matching route/service operation found. |
| General reports/exports | NOT IMPLEMENTED | Only dashboard summary and audit/migration reports exist. |

## 10. Partially implemented and missing backend capabilities / findings

### Concrete risks and inconsistencies

1. **Refresh tokens persist as raw bearer credentials (security: high).** `Session.refreshToken` is a unique string and `AuthService.login()` stores the generated token directly; refresh/logout query by that exact value. A read-capable database compromise exposes reusable refresh credentials until expiry/revocation. Minimum improvement: store a one-way digest and compare digests, with migration/compatibility handling for existing sessions.
2. **`GET /services` is authenticated but lacks a permission requirement (authorization mismatch: medium).** `ChurchServicesController.findAll()` has no permission decorator; `PermissionsGuard` explicitly allows methods with no permission metadata. This exposes only active service names, but it contradicts a permission-based access expectation. Decide whether listing is intentionally available to all authenticated roles or enforce an explicit read grant.
3. **Overseer audit permission cannot be used (capability mismatch: medium).** Seed gives OVERSEER `audit:view:own_area`; controller requires `audit:view:all` and service requires ALL scope because audit rows lack historical org scope. Result: permission exists in seed but does not grant any API operation. Either remove the unused grant or design reliable scope metadata before supporting area reads.
4. **`mustChangePassword` is informational, not route-enforced (security/workflow: medium).** Provisioned/bootstrap users receive a must-change flag, but backend authorization does not prevent access to other endpoints before password change. If forced rotation is intended as a security control, enforce it server-side (with carefully scoped access to change-password/logout/CSRF).
5. **Auth and some audit/session side effects are not atomic (integrity/auditability: medium).** Login creates Session then separate audit; password change updates password, revokes sessions and audits separately; user deactivation updates user/revokes sessions/audits separately. A later failure can produce partial state or missing audit. Wrap logically inseparable writes in Prisma transactions where operationally required.
6. **Operational read endpoints mutate data without an audit event (audit completeness: low/medium).** `GET /follow-ups` performs OPEN→OVERDUE writes; no event or timestamp is recorded for the transition. Attendance session creation and individual mark upserts also have no audit event. This limits reconstruction of who/when changed operational data.
7. **Many lists are unpaginated (availability/performance: medium as data grows).** People, attendance sessions, follow-ups, areas/governors/Bacentas and audit route can return large result sets. User/audit service caps exist, but audit route has effective default 100 and no paging controls. Add only when expected Phase 1 data volume requires it; at minimum monitor response size/query latency.
8. **Some filters do not use validating DTOs (input consistency: low/medium).** Attendance and follow-up status/date filters, people `isFirstTimer`, audit dates and some route query values are raw strings; malformed values may silently coerce (people) or reach Prisma and fail with generic errors. Validate enum/date/boolean filters explicitly.
9. **Organization history and lifecycle are schema-only (functional gap: medium).** Active flags and OrgEvent history exist but no APIs change state or record history. Church structures cannot be renamed, transferred, closed or reactivated through backend operations.
10. **User lifecycle is incomplete (functional gap: medium).** No user reactivation, credential reset, role/scope reassignment or account recovery route. `user:reset-credentials` is seeded but not consumed by any route. A deactivated account therefore requires an out-of-band/database intervention to return.
11. **Audit logs lack scope snapshots (audit/privacy capability: medium).** Audit rows are not org-scoped and metadata is action-specific; the service correctly keeps access to ALL scope. This makes area-scoped audit unavailable and limits reconstructing historical organizational context. Current filtering is not paginated at controller level.
12. **Unverified database/runtime state.** Audit is source-only. Migration application state, actual data constraints, integration test pass status and operational performance were not independently verified in this task.

### Prioritized backend development gaps

**Priority 1 (security/operational correctness):** decide and enforce first-login password change; hash refresh tokens at rest; make security-critical password/session/account changes atomic and audit them transactionally.

**Priority 2 (normal administration):** complete user recovery/reactivation and role/scope reassignment with audit; add controlled organizational edit/close/restructure and org-event recording; decide person archive/delete policy.

**Priority 3 (operability):** validate all query filters; add pagination to potentially large reads; audit attendance open/mark and automated overdue transitions; define retention/export/reporting needs.

These are priorities derived from existing operations and risks, not a proposal to expand Phase 1 scope without product approval.

## 11. Overall backend capability assessment

### What the backend can genuinely do today

It can authenticate existing accounts; renew/revoke sessions; change passwords; provision/deactivate role-assigned users; create/read the Area–Service–Governor–Bacenta hierarchy; register, find and edit people within persisted organizational scope; generate unique STF codes with retry protection; record and review attendance through a serialized state workflow; create/assign/update/complete follow-ups; calculate a scoped current-Sunday summary; retrieve Super Admin audit events; and run a server-side Excel dry-run/review/import workflow with explicit resolutions, provenance checks and transactional import accounting.

### What leadership roles can do

- **SUPER_ADMIN:** global access to every seeded permission and all-scope data; user provisioning/deactivation, organization creation, people management, attendance workflows, follow-ups, audit, and migration import.
- **OVERSEER:** read assigned Area and its Governors/people/attendance data, and review attendance submissions within that Area. It cannot provision users, create/edit people, submit attendance, manage follow-ups, or use the currently seeded audit permission through the actual audit controller.
- **GOVERNOR:** read own Governor/Bacentas and people; create people; open/record/submit attendance in own organizational scope; manage follow-ups in that scope. No user or organization writes and no attendance review grant.
- **LEADER:** read own Bacenta and its people; create people; open/record/submit attendance for own Bacenta; manage follow-ups for people in that Bacenta. No user/organization writes and no attendance review grant.
- **MINISTRY_LEADER:** not a seeded operational role; JWT strategy does not resolve it.

### End-to-end versus partial processes

Attendance and follow-up workflows are end-to-end at the API level for their implemented lifecycle and include PostgreSQL integration test suites, though not executed in this audit. Migration has an end-to-end gated dry-run/review/import API and pipeline, but real-workbook behavior/data readiness is outside this audit. Basic user account provisioning is functional but lifecycle/recovery is incomplete. Organization structure is create/read only. Dashboard is a current-week snapshot, not reporting. Ministry and org-history are structural placeholders.

**Overall assessment:** the backend has substantial, real Phase 1 directory, attendance, follow-up and migration functionality with explicit authorization and several strong data-integrity controls. It should not be described as a complete church management backend: the organization and user lifecycles are partial, general reporting/export and ministry operations are absent, and test results were not rerun or independently confirmed during this source audit.
