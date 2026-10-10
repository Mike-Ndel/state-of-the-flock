# State of the Flock (STF) — Architecture Proposal
## Milestone 0: Architecture, Data Model & Design System (for approval)

**Status:** Proposal only. No code has been written. No production migration has occurred. Awaiting approval before Milestone 1 implementation begins.

This document delivers, in order: **Track A** (data reconciliation status framework) and **Track B** (the 16 requested architecture deliverables), followed by architectural risks.

---

# TRACK A — DATA RECONCILIATION

## A.1 Formal Migration Status Enum

Every record touched by the migration pipeline (people, bacentas, phone-linked groups, name fields, date fields) gets exactly one status. Statuses are stored per-record in a `migration_review` table (§B.5) — never inferred at import time and never silently upgraded.

| Status | Meaning | May be imported automatically? |
|---|---|---|
| `MIGRATION_READY` | Confirmed clean — matches source exactly, no open question | Yes |
| `CONFIRMED` | Was ambiguous, but a human (church owner) has explicitly resolved it (e.g. Damas, Ekounou) | Yes |
| `NEEDS_REVIEW` | Structurally fine but a human should sanity-check before go-live (e.g. a bacenta pair that might be a typo) | No — blocks until reviewed |
| `DUPLICATE_CANDIDATE` | Two or more records that may represent the same real-world person/unit | No — blocks until reviewed |
| `DATA_CONFLICT` | Two source values disagree in a way that can't both be true (e.g. BACENTA SUMMARY vs. governor-tab counts) | No — blocks until reviewed |
| `UNRESOLVED` | Known-broken source data with no safe interpretation yet (e.g. `#REF!` rows) | No — held indefinitely until a decision is made |

## A.2 Status Assignment for Each Open Item

| Item | Assigned status | Rationale |
|---|---|---|
| 3,125 valid `STF-#####` people | `MIGRATION_READY` | Unchanged, unambiguous |
| 6 people with literal `"null"` ID | `CONFIRMED` (ID generation approved, §F of prior report) | Resolution already approved — IDs `STF-04146`–`STF-04151`, pending re-verification against latest workbook |
| Damas (Noella) / Damas (Ps Samuel) | `CONFIRMED` | Owner-confirmed as two distinct bacentas |
| Ekounou (Annie Grace) / Ekounou (Ruth) | `CONFIRMED` | Owner-confirmed as a historical split |
| ~12 remaining near-duplicate bacenta name pairs | `NEEDS_REVIEW` | Structurally valid, but intent (typo vs. real distinct units) unconfirmed — each pair reviewed individually, not batch-resolved |
| 10 exact-duplicate name+governor+bacenta pairs | `DUPLICATE_CANDIDATE` | Same person twice, or two people sharing a name — cannot auto-resolve |
| 116 shared-phone-number rows | `DUPLICATE_CANDIDATE` (flagged by severity — see below) | Most likely coincidental (shared household phone); a subset is high-confidence |
| 92-person gap (BACENTA SUMMARY vs. governor tabs) | `DATA_CONFLICT` | Two source-derived totals disagree; underlying formula needs tracing, not resolvable at the record level |
| Full Name single-field structure | `MIGRATION_READY` (as single field) | Not an error — a design decision, not an unresolved data question. Migrated as-is; splitting is a future *feature* decision, not a data-quality blocker. |
| First Present / Latest Present as text labels | `NEEDS_REVIEW` per-record (only where the label fails to parse into a real date) | Most will parse cleanly; any that don't (malformed label, unexpected format) are flagged individually rather than assumed |
| 8 `#REF!` rows | `UNRESOLVED` | Explicitly held per your instruction; excluded from all counts and reports by default, but not deleted |

**Severity sub-tagging for `DUPLICATE_CANDIDATE` (phone numbers):** rather than treating all 116 rows identically, the pipeline computes a confidence signal (same phone **and** same full name **and** different governor = high; same phone, different name = low) and surfaces high-confidence pairs first in the review queue. This is a sort/priority signal only — status remains `DUPLICATE_CANDIDATE` either way; nothing is auto-merged at any confidence level.

## A.3 Migration Pipeline Behavior

- The pipeline **imports** every record with status `MIGRATION_READY` or `CONFIRMED`.
- Everything else is written to a `migration_review` queue, visible to the Super Admin, and **excluded from the live application dataset** until a human changes its status to `CONFIRMED` (or a terminal resolution status introduced later, e.g. `REJECTED`/`MERGED`, once the church decides).
- No status is ever assigned by inference from majority pattern, fuzzy string matching thresholds, or "looks like." Automated matching (e.g. Levenshtein distance on bacenta names) is allowed to **surface candidates for review**, never to assign `CONFIRMED` on its own.
- This queue and its statuses are the actual deliverable of Track A going forward — not a one-time report. It is reusable for every future Excel re-sync, not just this migration.

---

# TRACK B — SOFTWARE ARCHITECTURE

## B.1 Final Technology Stack

Chosen to match your existing stack (NestJS/Next.js/PostgreSQL from the restaurant platform, Prisma-style patterns from ChurchConnect) so this is a natural extension of tooling you already run in production.

| Layer | Technology | Why |
|---|---|---|
| Backend API | **NestJS** (TypeScript) | Matches your existing production stack; strong module/DI structure fits a Governor/Area/Bacenta permission model well |
| ORM | **Prisma** | Type-safe schema-as-code, clean migration history, good fit for the historical/versioned org model in §B.7–B.8 |
| Database | **PostgreSQL 16** | Relational integrity for the Area→Governor→Bacenta→Person graph; partitioning available later for attendance at scale (as used in ChurchConnect) |
| Cache/session store | **Redis** | Session tokens, rate limiting, submission-deadline countdowns |
| Web frontend (Super Admin) | **Next.js (App Router) + TypeScript + Tailwind** | Desktop-first admin console |
| Mobile-first frontend (Governor/Overseer/etc.) | **Next.js (App Router), same codebase, mobile-first routes** — not a separate native app for MVP | Fastest path to a real, working, installable mobile-first web experience; avoids a second codebase/tech stack for MVP. Revisit Flutter (per your CivicDAO precedent) post-MVP if offline-first native is required. |
| Auth | **NestJS Passport + JWT**, refresh-token rotation, Redis-backed session revocation | Supports "Super Admin provisions every account" model cleanly (§B.6) |
| File/import processing | **Node.js worker (BullMQ + Redis queue) reading via a Python/openpyxl or SheetJS-based parser** | Excel migration is long-running and must be resumable/observable — a queued job, not a synchronous request |
| Testing | **Jest** (unit + integration, backend), **Playwright** (E2E, both desktop and mobile viewport suites) | |
| Deployment | Containerized (Docker) — see §B.15 | Matches your Docker course/production patterns |

## B.2 System Architecture (high level)

```
┌─────────────────────────┐        ┌──────────────────────────┐
│  Super Admin Web (Next)  │        │ Governor/Overseer/etc.    │
│  Desktop-only            │        │ Mobile-first Web (Next)   │
└─────────────┬────────────┘        └─────────────┬─────────────┘
              │  HTTPS / JSON                       │  HTTPS / JSON
              └───────────────┬──────────────────────┘
                               ▼
                     ┌────────────────────┐
                     │   NestJS API        │
                     │  (REST, versioned)  │
                     │  Auth · RBAC · Org   │
                     │  Attendance · Import │
                     │  Audit               │
                     └─────────┬───────────┘
              ┌─────────────────┼─────────────────┐
              ▼                 ▼                 ▼
     ┌────────────────┐ ┌─────────────┐  ┌──────────────────┐
     │ PostgreSQL      │ │ Redis        │  │ BullMQ Import     │
     │ (source of truth)│ │ (session/    │  │ Worker            │
     │                 │ │  cache/queue)│  │ (Excel migration) │
     └────────────────┘ └─────────────┘  └──────────────────┘
```

- All three frontends (Super Admin, Governor, Overseer) are the **same Next.js app**, route-gated by role, sharing one design system (§B.17) but with structurally different navigation shells (§B.11–B.12).
- The import worker is intentionally decoupled from the request/response cycle — a 3,000+ row workbook with review queues is a background job with progress state, not something a browser tab should block on.

## B.3 Database ERD

```
Area ──1:N── Governor ──1:N── Bacenta ──1:N── Person ──1:N── AttendanceRecord
  │                │                │                              │
  │                │                └──self-ref (predecessor_bacenta_id)
  │                │
  │                └──1:N── OrgEvent (split/merge/rename/governor-change/close)
  │
  └──1:N── Service (Governor has exactly one Service; a Service spans many Governors)

User ──1:1── Person (nullable; not every Person has login access)
User ──N:1── Role
Role ──N:M── Permission (via RolePermission)
User ──1:N── AuditLog
AttendanceSession ──1:N── AttendanceRecord
AttendanceSession ──N:1── Bacenta (session is scoped to a specific org unit + Sunday)
MigrationBatch ──1:N── MigrationReviewItem
MigrationReviewItem ──0:1── Person / Bacenta (nullable FK, depending on record type)
Ministry (standalone table, no populated relationships yet — reserved)
```

## B.4 Complete Database Schema (Prisma-style, annotated)

```prisma
// ── Organizational structure ─────────────────────────────

model Area {
  id          String   @id @default(uuid())
  name        String
  isActive    Boolean  @default(true)
  createdAt   DateTime @default(now())
  createdBy   String   // User.id of Super Admin who created it
  governors   Governor[]

  @@unique([name])   // Area names ARE globally unique — unlike Bacentas
}

model Service {
  id        String   @id @default(uuid())
  name      String   @unique  // EXPERIENCE, JES, GES, FES, FLES, ...future
  isActive  Boolean  @default(true)
  governors Governor[]
}

model Governor {
  id           String    @id @default(uuid())
  areaId       String
  serviceId    String
  displayName  String            // "Ps Marcel", "Vera", etc.
  area         Area      @relation(fields: [areaId], references: [id])
  service      Service   @relation(fields: [serviceId], references: [id])
  bacentas     Bacenta[]
  users        User[]            // login accounts provisioned for this governor
  orgEvents    OrgEvent[]
  isActive     Boolean   @default(true)
  createdAt    DateTime  @default(now())
}

model Bacenta {
  id                     String    @id @default(uuid())
  governorId             String
  name                   String            // NOT unique — see @@index, no @@unique on name
  predecessorBacentaId   String?           // self-reference for splits/renames
  isActive               Boolean   @default(true)
  createdAt              DateTime  @default(now())
  governor               Governor  @relation(fields: [governorId], references: [id])
  predecessor            Bacenta?  @relation("BacentaHistory", fields: [predecessorBacentaId], references: [id])
  successors             Bacenta[] @relation("BacentaHistory")
  people                 Person[]
  attendanceSessions     AttendanceSession[]
  sourceRef              MigrationSourceRef?

  @@index([name, governorId])   // supports lookup/dedup scoping WITHOUT enforcing global name uniqueness
}

model OrgEvent {
  id            String    @id @default(uuid())
  eventType     OrgEventType   // SPLIT | MERGE | RENAME | GOVERNOR_CHANGE | CLOSED
  governorId    String?
  description   String
  occurredOn    DateTime?      // nullable — Ekounou's exact split date is unknown
  sourceNote    String         // e.g. "Owner clarification, 2026-08-19 conversation"
  createdAt     DateTime  @default(now())
  governor      Governor? @relation(fields: [governorId], references: [id])
  relatedBacentas BacentaOrgEvent[]
}

model BacentaOrgEvent {
  bacentaId   String
  orgEventId  String
  role        String   // "PREDECESSOR" | "SUCCESSOR"
  bacenta     Bacenta  @relation(fields: [bacentaId], references: [id])
  orgEvent    OrgEvent @relation(fields: [orgEventId], references: [id])
  @@id([bacentaId, orgEventId, role])
}

enum OrgEventType {
  SPLIT
  MERGE
  RENAME
  GOVERNOR_CHANGE
  CLOSED
}

// ── People ────────────────────────────────────────────────

model Person {
  id              String    @id @default(uuid())
  stfCode         String    @unique   // "STF-#####"
  fullName        String
  phone           String?
  isFirstTimer    Boolean   @default(false)
  bacentaId       String
  status          MigrationStatus @default(MIGRATION_READY)
  bacenta         Bacenta   @relation(fields: [bacentaId], references: [id])
  attendance      AttendanceRecord[]
  user            User?
  idGenerated     PersonIdGenerationLog?
  sourceRef       MigrationSourceRef?
  createdAt       DateTime  @default(now())
}

model PersonIdGenerationLog {
  id                    String   @id @default(uuid())
  personId              String   @unique
  generatedDuringMigration Boolean @default(true)
  sourceWorksheet       String
  sourceBacentaGroup    String
  sourceRowReference    String
  originalIdValue       String     // literal "null" preserved for audit
  generatedOn           DateTime  @default(now())
  generatedBy           String    // migration process/operator id
  person                Person    @relation(fields: [personId], references: [id])
}

// ── Ministries (reserved, unpopulated) ───────────────────

model Ministry {
  id        String   @id @default(uuid())
  name      String   @unique
  isActive  Boolean  @default(true)
  // no relationships populated by this migration — table exists for future use
}

// ── Attendance ────────────────────────────────────────────

model AttendanceSession {
  id             String    @id @default(uuid())
  bacentaId      String
  sundayDate     DateTime
  status         SessionStatus  @default(OPEN)  // OPEN | SUBMITTED | REVIEWED | LOCKED
  submittedById  String?
  submittedAt    DateTime?
  reviewedById   String?
  reviewedAt     DateTime?
  bacenta        Bacenta   @relation(fields: [bacentaId], references: [id])
  records        AttendanceRecord[]

  @@unique([bacentaId, sundayDate])
}

model AttendanceRecord {
  id            String    @id @default(uuid())
  sessionId     String
  personId      String
  present       Boolean
  recordedAt    DateTime  @default(now())
  session       AttendanceSession @relation(fields: [sessionId], references: [id])
  person        Person    @relation(fields: [personId], references: [id])

  @@unique([sessionId, personId])
}

enum SessionStatus {
  OPEN
  SUBMITTED
  REVIEWED
  LOCKED
}

// ── Users, Roles, Permissions ─────────────────────────────

model User {
  id              String    @id @default(uuid())
  email           String?   @unique
  phone           String?   @unique
  passwordHash    String
  roleId          String
  governorId      String?   // set for Governor-role users; null for Super Admin/Overseer-without-unit
  personId        String?   @unique
  isActive        Boolean   @default(true)
  mustChangePassword Boolean @default(true)  // Super-Admin-provisioned accounts force a reset on first login
  createdById     String    // User.id of the Super Admin who provisioned this account
  createdAt       DateTime  @default(now())
  role            Role      @relation(fields: [roleId], references: [id])
  governor        Governor? @relation(fields: [governorId], references: [id])
  person          Person?   @relation(fields: [personId], references: [id])
  auditLogs       AuditLog[]
  sessions        Session[]
}

model Role {
  id          String   @id @default(uuid())
  name        String   @unique   // SUPER_ADMIN, OVERSEER, GOVERNOR, LEADER, MINISTRY_LEADER
  permissions RolePermission[]
  users       User[]
}

model Permission {
  id     String @id @default(uuid())
  key    String @unique   // e.g. "attendance:submit", "member:view:own_unit"
  roles  RolePermission[]
}

model RolePermission {
  roleId       String
  permissionId String
  role         Role       @relation(fields: [roleId], references: [id])
  permission   Permission @relation(fields: [permissionId], references: [id])
  @@id([roleId, permissionId])
}

model Session {
  id           String   @id @default(uuid())
  userId       String
  refreshToken String   @unique
  userAgent    String?
  ipAddress    String?
  expiresAt    DateTime
  revokedAt    DateTime?
  user         User     @relation(fields: [userId], references: [id])
}

model AuditLog {
  id         String   @id @default(uuid())
  userId     String?
  action     String        // "ATTENDANCE_SUBMITTED", "USER_CREATED", "BACENTA_MERGED"...
  entityType String
  entityId   String
  metadata   Json
  createdAt  DateTime @default(now())
  user       User?    @relation(fields: [userId], references: [id])
}

// ── Migration pipeline ────────────────────────────────────

model MigrationBatch {
  id          String   @id @default(uuid())
  sourceFile  String
  startedAt   DateTime @default(now())
  completedAt DateTime?
  status      String    // RUNNING | AWAITING_REVIEW | COMPLETED | ABORTED
  items       MigrationReviewItem[]
}

model MigrationReviewItem {
  id            String    @id @default(uuid())
  batchId       String
  recordType    String        // "PERSON" | "BACENTA" | "PHONE_GROUP" | "DATE_FIELD"
  status        MigrationStatus
  sourceRef     Json          // worksheet, row, column details
  candidateData Json          // proposed record before approval
  conflictNotes String?
  reviewedById  String?
  reviewedAt    DateTime?
  resolution    String?       // "CONFIRMED_DISTINCT" | "MERGED" | "REJECTED" | ...
  batch         MigrationBatch @relation(fields: [batchId], references: [id])
}

model MigrationSourceRef {
  id           String   @id @default(uuid())
  personId     String?  @unique
  bacentaId    String?  @unique
  worksheet    String
  rowNumber    Int
  person       Person?  @relation(fields: [personId], references: [id])
  bacenta      Bacenta? @relation(fields: [bacentaId], references: [id])
}

enum MigrationStatus {
  MIGRATION_READY
  CONFIRMED
  NEEDS_REVIEW
  DUPLICATE_CANDIDATE
  DATA_CONFLICT
  UNRESOLVED
}
```

**Design notes on the schema:**
- `Bacenta.name` has **no unique constraint** — only a composite index on `(name, governorId)` for lookup performance, exactly per your Damas rule.
- `Area.name` **is** globally unique — Areas are a small, deliberately-controlled list (unlike Bacentas), and nothing in your data or requirements suggests two Areas would ever share a name.
- `Bacenta.predecessorBacentaId` plus `OrgEvent`/`BacentaOrgEvent` together let Ekounou's split (and any future split/merge/rename) be modeled without ever deleting or overwriting a row — `AttendanceRecord` rows keep pointing at the `Bacenta` (via `Person.bacentaId` → `Bacenta`) that existed at the time, so historical attendance never silently migrates to a "current" unit it wasn't actually recorded under.
- `AttendanceSession` is scoped to `(bacentaId, sundayDate)`, matching the real unit of submission/review in the mockups ("Sunday Service, May 11–17, 2025, 98/142 members").

## B.5 Role/Permission Matrix

| Capability | Super Admin | Overseer | Governor | Leader | Ministry Leader |
|---|---|---|---|---|---|
| Create/deactivate user accounts | ✅ | ❌ | ❌ | ❌ | ❌ |
| Create/manage Areas | ✅ | ❌ | ❌ | ❌ | ❌ |
| Create/manage Services | ✅ | ❌ | ❌ | ❌ | ❌ |
| Create/manage Bacentas, assign Governors | ✅ | ❌ | ❌ | ❌ | ❌ |
| View all Areas/units | ✅ | Own Area only | ❌ | ❌ | ❌ |
| View own unit's members | ✅ | Own Area's units | ✅ (own) | ✅ (own) | Own ministry roster |
| Record attendance | ✅ (any unit, admin override) | ❌ (review only) | ✅ (own unit) | ✅ (own unit, if delegated) | ❌ |
| Submit attendance | ❌ (not applicable) | ❌ | ✅ | ✅ | ❌ |
| Review/approve submitted attendance | ✅ | ✅ (own Area) | ❌ | ❌ | ❌ |
| Run/review Excel migration batches | ✅ | ❌ | ❌ | ❌ | ❌ |
| View audit logs | ✅ | Own Area, read-only | ❌ | ❌ | ❌ |
| System settings/config | ✅ | ❌ | ❌ | ❌ | ❌ |
| Manage Ministries (once populated) | ✅ | ❌ | ❌ | ❌ | Own ministry only |

Permissions are enforced via the `Permission`/`RolePermission` tables (§B.4) — the matrix above is the initial seed data for that table, not a hardcoded check. New roles (e.g. a future "Area Pastor") can be added without a schema change.

## B.6 Authentication Architecture

- **Provisioning-only account creation**: no public sign-up endpoint exists anywhere in the API. `POST /users` is Super-Admin-only (enforced by `RolePermission`, not just UI hiding).
- **Credential delivery**: Super Admin provisions a `User` with a temporary password (system-generated, shown once to the admin to relay manually — SMS/WhatsApp/in-person, matching how this church currently operates) and `mustChangePassword = true`.
- **First login** forces a password reset before any other route is reachable.
- **JWT access token** (short-lived, ~15 min) + **rotating refresh token** stored server-side in `Session` (Redis-backed for fast revocation, persisted in Postgres for audit).
- **Session revocation**: Super Admin can revoke any user's active sessions immediately (deactivation, suspected compromise) — checked against Redis on every request, not just at token expiry.
- **Scoping is structural, not just role-based**: a Governor's JWT carries their `governorId`; every query for members/attendance is filtered by that ID at the query-builder level (Prisma `where` clause built from the token), not by a client-side visibility toggle — so a Governor account cannot see another unit's data even via direct API calls.
- **Audit logging**: every login, password reset, permission-denied attempt, and attendance submission/review writes an `AuditLog` row.

## B.7 Organizational Relationship Model

```
Area (1) ──── (N) Governor (1) ──── (N) Bacenta (1) ──── (N) Person
                     │
                     └── (1) Service   [Governor has exactly one Service]
```

- A **Governor** is the true organizational unit (matches the workbook's governor tabs 1:1).
- **Area** and **Service** are attributes of the Governor, not independently structured hierarchies — matching how the source data actually works (§13 of the original data dictionary).
- **Bacenta** is a sub-grouping within exactly one Governor. Two Bacentas may share a `name` but never share an `id` — enforced by the schema having no unique constraint on `name` (§B.4).
- **Person** belongs to exactly one Bacenta at a time (current assignment) — reassignment is handled via §B.8, not by editing the FK in place and losing history.

## B.8 Historical Organization Model

- Every organizational change (`SPLIT`, `MERGE`, `RENAME`, `GOVERNOR_CHANGE`, `CLOSED`) is recorded as an `OrgEvent`, linked to the Bacenta(s)/Governor involved via `BacentaOrgEvent`.
- **Splits** (Ekounou pattern): the original `Bacenta` row is marked `isActive = false` (never deleted), and the resulting current units store `predecessorBacentaId` pointing back to it, plus a shared `OrgEvent(eventType = SPLIT)`.
- **Attendance immutability rule**: `AttendanceRecord` is always linked through `Person.bacentaId` **as it existed at the time the session was created** — a person's org reassignment going forward does not retroactively change which `Bacenta` their past attendance is attributed to, because `AttendanceSession` itself is scoped to a specific `bacentaId` at creation time and is never rewritten.
- This generic event model means the next time any Bacenta splits, merges, renames, or changes Governor, it's a new `OrgEvent` row, not a schema change or a one-off migration script.

## B.9 API Structure (REST, versioned under `/api/v1`)

```
/auth
  POST   /auth/login
  POST   /auth/refresh
  POST   /auth/logout
  POST   /auth/change-password

/users                          (Super Admin only for write)
  GET    /users
  POST   /users
  PATCH  /users/:id
  POST   /users/:id/deactivate
  POST   /users/:id/reset-credentials

/areas                          (Super Admin write; all authenticated read, scoped)
  GET    /areas
  POST   /areas
  PATCH  /areas/:id

/services
  GET    /services
  POST   /services

/governors
  GET    /governors                  (scoped: Super Admin=all, Overseer=own area)
  POST   /governors                  (Super Admin only)
  GET    /governors/:id
  PATCH  /governors/:id

/bacentas
  GET    /bacentas?governorId=
  POST   /bacentas                    (Super Admin only)
  POST   /bacentas/:id/split          (creates OrgEvent + new successor rows)
  PATCH  /bacentas/:id

/people
  GET    /people?bacentaId=&search=
  GET    /people/:id
  POST   /people                       (Super Admin, or Governor for own unit — permission-gated)
  PATCH  /people/:id

/attendance-sessions
  GET    /attendance-sessions?bacentaId=&sundayDate=
  POST   /attendance-sessions          (opens a session for a given Sunday)
  GET    /attendance-sessions/:id
  PATCH  /attendance-sessions/:id/records     (bulk present/absent upsert)
  POST   /attendance-sessions/:id/submit
  POST   /attendance-sessions/:id/review       (Overseer/Super Admin)

/migration
  POST   /migration/batches                    (Super Admin: initiate a dry-run read of the workbook)
  GET    /migration/batches/:id
  GET    /migration/batches/:id/items?status=
  POST   /migration/batches/:id/items/:itemId/resolve
  POST   /migration/batches/:id/approve-import   (only imports MIGRATION_READY + CONFIRMED)

/ministries                     (CRUD available, unpopulated by initial migration)

/audit-logs                     (Super Admin, Overseer read-only for own area)
```

Every endpoint enforces scoping server-side per §B.6 — the API contract itself is identical for all roles; the *data returned* differs by token.

## B.10 Frontend Structure

```
/app
  /(auth)
    /login
    /change-password
  /(admin)                      ← desktop-only shell, Super Admin
    /dashboard
    /members
    /first-timers
    /attendance
    /reports
    /follow-ups
    /campaigns
    /users-roles
    /imports
    /audit-logs
    /settings
    /ministries
  /(mobile)                     ← mobile-first shell, Governor/Overseer/Leader/Ministry Leader
    /dashboard
    /members
    /attendance
      /record
      /submit
    /follow-ups
    /profile
    /submissions-to-review      ← Overseer only, permission-gated within this shell
    /ministry                   ← Ministry Leader only, permission-gated within this shell
  /components
    /ui                         ← shared design-system primitives (§B.17)
    /admin                      ← desktop-only composite components
    /mobile                     ← mobile-first composite components
  /lib
    /api-client
    /auth
    /permissions
```

One codebase, two shells (`(admin)` vs `(mobile)` route groups), shared design tokens and primitives — matching the mockups, which reuse the same red/white visual language across both but with structurally different layouts (sidebar+topbar for admin, bottom tab bar for mobile).

## B.11 Mobile Navigation Architecture (Governor / Overseer / Leader / Ministry Leader)

Based directly on the mobile mockups:

- **Bottom tab bar**, 4–5 items max, icon + label, active tab in Love Red with a top accent underline (visible in the mockups' Dashboard/Members/Attendance/Follow-Ups/More pattern).
- Tab set is **role-dependent, not identical for every mobile user**:
  - Governor: Dashboard · Members · Attendance · Follow-Ups · More
  - Overseer: Dashboard · Reports · Members · More (Submissions-to-Review reachable from Dashboard quick action + More, not a dedicated tab, since review is periodic not constant)
  - Ministry Leader: Dashboard · My Ministry · Follow-Ups · More
- **Top bar**: hamburger/back button (context-dependent), page title, notification bell, avatar — consistent placement across all mobile roles.
- **"More" sheet** houses less-frequent destinations (Profile, Settings, Logout, Campaigns) rather than crowding the tab bar — matches the mockup's `More` tab pattern.
- **Attendance is a dedicated flow, not a generic form**: Attendance Entry (list with search + swipe/tap present-absent) → Review & Submit (summary counts) → Submit confirmation screen, exactly matching the 3-screen flow in the mockup (Attendance Entry → Submit Attendance → confirmation). This is preserved as a first-class flow because it's the single most frequent action a Governor takes.
- Deadline/countdown UI (e.g. "3 Days Left" ring) is a persistent, glanceable element on the Governor dashboard, not buried in a settings screen — matches the mockup and reflects a real operational need (submission deadlines).

## B.12 Desktop Super Admin Navigation Architecture

- **Persistent left sidebar** (not collapsible-by-default on desktop): Dashboard, Members, First Timers, Attendance, Attendance Sessions, Follow-Up, Campaigns, Reports, Leaders & Groups, Ministries, Users & Roles, Imports, Audit Logs, Settings — matches the mockup's admin sidebar structure exactly.
- **Top bar**: global search (members/leaders/groups), language switcher, notifications, admin profile menu.
- **Dashboard-first information architecture**: KPI cards (Total Members, This Week Attendance, First Timers, Absentees, Growth Rate, Pending Reports) → Attendance Overview chart + Attendance by Service donut → Attendance by Area bars + Member Classification donut → Recent Activities / Upcoming Events / Quick Actions — matches the mockup's layout priority exactly, since this is a proven information hierarchy for this exact audience.
- **Imports** is a first-class sidebar destination (not buried under Settings), reflecting that Excel migration/review is a recurring Super Admin task, not a one-time setup step.
- No bottom navigation — Super Admin is desktop-only per your explicit rule; the interface does not attempt to be responsive down to mobile widths beyond graceful degradation (not a design target).

## B.13 Excel Migration Architecture

```
1. INGEST      — Read all 33 Governor/Unit worksheets (never MASTER PEOPLE or summary sheets)
                 via openpyxl, row-by-row, preserving worksheet name + row number for every record.
2. NORMALIZE   — Parse dates, trim whitespace, standardize phone digit-only format.
                 Never rewrites a bacenta name, merges a duplicate, or assigns a missing ID
                 at this stage — normalization is formatting only, not interpretation.
3. VALIDATE    — Structural checks per record: valid STF-##### format or flag; non-empty
                 required fields; parseable date labels.
4. DETECT      — Duplicate-candidate detection (exact name+governor+bacenta match; shared
                 phone number with confidence scoring); bacenta near-duplicate detection
                 (name-similarity within governor scope); cross-check against known
                 CONFIRMED cases (Damas, Ekounou) so those are never re-flagged.
5. CLASSIFY    — Assign a MigrationStatus (§A.1) to every record based on steps 3–4.
                 CONFIRMED items (Damas, Ekounou, the 6 ID-generation cases) are classified
                 automatically because they're already owner-resolved; everything newly
                 ambiguous defaults to NEEDS_REVIEW/DUPLICATE_CANDIDATE/DATA_CONFLICT/UNRESOLVED
                 — never MIGRATION_READY by default.
6. GENERATE IDs — For records needing a new Person ID: verify STF-04146–04151 (or the
                 then-current next-available block) are still unused in the freshest
                 workbook read, assign, and write a PersonIdGenerationLog row per §F.
7. REPORT      — Produce a MigrationBatch summary: counts per status, per worksheet,
                 with drill-down to individual MigrationReviewItem records.
8. REVIEW      — Super Admin (or delegated data steward) works the review queue in the
                 Imports UI, resolving items to CONFIRMED/REJECTED/MERGED with notes.
9. APPROVE     — Only MIGRATION_READY + CONFIRMED records are eligible for import.
10. IMPORT     — Approved records are written to production tables inside a transaction
                 per worksheet (so a partial failure doesn't half-import a governor's roster);
                 MigrationSourceRef rows are written for every imported Person/Bacenta for
                 permanent traceability back to worksheet+row.
11. RE-RUNNABLE — The whole pipeline can be re-run against an updated workbook without
                 creating duplicate Persons/Bacentas — matched by stfCode where present,
                 and by (name, governorId, bacentaId-if-known) signature otherwise.
```

This pipeline is being **built now** (per your instruction to keep it capable, not throwaway) but is **not run against production** until you approve Stage 4 explicitly — steps 1–9 can be exercised safely against a read-only copy of the workbook at any time without touching the live application database.

## B.14 Testing Strategy

| Level | Tooling | Scope |
|---|---|---|
| Unit | Jest | Business rules (Sheep/Goat/Deer classification, permission checks, migration status assignment logic) |
| Integration | Jest + test Postgres instance | API endpoints against real DB relationships — especially org-scoping (a Governor token cannot fetch another unit's data) and historical-attendance immutability after a bacenta split |
| E2E — Desktop | Playwright, desktop viewport | Super Admin flows: create Governor → provision credentials → view submission status → review audit log |
| E2E — Mobile | Playwright, mobile viewport (matching the mockup's 375–414px range) | Governor flow: login → dashboard → record attendance → submit → confirmation |
| Migration pipeline | Jest, fixture-based (synthetic workbook + the real Damas/Ekounou/6-missing-ID cases as regression fixtures) | Confirms the pipeline never auto-resolves an unconfirmed case and never re-flags a CONFIRMED one |
| Manual verification gate | Per your Development Method (§ of your instructions) | Every milestone: run app, run tests, test API, test DB relationships, test actual UI, verify permissions, before a completion report is issued |

## B.15 Deployment Architecture

- **Containerized** (Docker), one image per service: `api`, `web`, `worker` (migration/import jobs), plus managed/containerized `postgres` and `redis`.
- **Environments**: local dev → staging (used for migration dry-runs against a workbook copy, and for the church to review the Super Admin UI before go-live) → production.
- **Migrations** applied via Prisma Migrate, reviewed as part of each milestone's completion report — no direct production schema edits.
- **Backups**: scheduled Postgres backups from day one, given the sensitivity of attendance/member data — before any real data is ever imported.
- **Secrets**: environment-variable based, never committed; JWT signing keys and DB credentials injected at deploy time.
- Full CI/CD pipeline detail (specific host, e.g. a VPS vs. managed platform) is deferred to a dedicated deployment-milestone discussion, since it doesn't block architecture approval or early development milestones.

## B.16 Development Folder Structure

```
stf-platform/
├── apps/
│   ├── api/                    # NestJS
│   │   ├── src/
│   │   │   ├── modules/
│   │   │   │   ├── auth/
│   │   │   │   ├── users/
│   │   │   │   ├── areas/
│   │   │   │   ├── services/
│   │   │   │   ├── governors/
│   │   │   │   ├── bacentas/
│   │   │   │   ├── people/
│   │   │   │   ├── attendance/
│   │   │   │   ├── ministries/
│   │   │   │   ├── migration/
│   │   │   │   └── audit/
│   │   │   ├── common/          # guards, decorators, interceptors (permission scoping lives here)
│   │   │   └── main.ts
│   │   ├── prisma/
│   │   │   ├── schema.prisma
│   │   │   └── migrations/
│   │   └── test/
│   └── web/                    # Next.js — both admin and mobile shells
│       ├── app/
│       │   ├── (auth)/
│       │   ├── (admin)/
│       │   └── (mobile)/
│       ├── components/
│       │   ├── ui/
│       │   ├── admin/
│       │   └── mobile/
│       ├── lib/
│       └── e2e/                # Playwright specs
├── packages/
│   ├── migration-pipeline/     # Excel ingest/validate/classify/import, usable via CLI or worker
│   └── shared-types/           # DTOs shared between api and web
├── docker/
│   ├── docker-compose.yml
│   ├── api.Dockerfile
│   └── web.Dockerfile
└── docs/
    ├── architecture/           # this document and future revisions
    └── migration-reports/      # generated MigrationBatch reports, timestamped
```

## B.17 Visual Design System

Extracted from the approved logo and mockups.

### Color Tokens
| Token | Value (approx.) | Usage |
|---|---|---|
| `color-primary` | `#E31B23` (Love Red) | Primary buttons, active nav state, key accents, logo |
| `color-primary-dark` | `#B01019` | Hover/pressed states, hero gradient depth |
| `color-primary-soft` | `#FDE8E9` | Selected-row backgrounds, soft badges, chart fills |
| `color-bg` | `#FFFFFF` | Base app background |
| `color-bg-subtle` | `#FAF9F9` | Section backgrounds, card containers on admin dashboard |
| `color-border` | `#EDEBEB` | Card borders, dividers |
| `color-text-primary` | `#1A1A1A` | Headings, primary text |
| `color-text-secondary` | `#6B6B6F` | Captions, secondary metadata (e.g. "Airport Area • Achimota Central") |
| `color-success` | `#22C55E` | Present status, positive deltas |
| `color-warning` | `#F5A524` | First Timer badges, pending/attention states |
| `color-danger` | `#E31B23` (same as primary — church chose one accent color, used semantically for Absent too) | Absent status, destructive actions |
| `color-info` | `#3B82F6` | Reserved — not seen in mockups, kept for future use (e.g. informational banners) |

### Typography
- **Typeface**: clean geometric/humanist sans-serif (system UI stack: `-apple-system, "Inter", "Segoe UI", sans-serif`) — matches the mockup's crisp, modern numerals and letterforms.
- Scale: `display` 28–32px/bold (dashboard greetings, "Good morning, Michael!"), `h1` 22px/semibold (page titles), `h2` 16–18px/semibold (card titles), `body` 14px/regular, `caption` 12–13px/regular (metadata, timestamps), `stat` 24–28px/bold (KPI numbers).

### Spacing System
- Base unit **4px**; scale `4 / 8 / 12 / 16 / 24 / 32 / 48`.
- Card padding: 16px (mobile), 20–24px (desktop admin cards).
- Section gaps: 16px (mobile stacked cards), 24px (desktop grid gaps, matching the mockup's dashboard card grid).

### Radius & Shadow
- Border radius: `8px` (buttons, inputs), `12px` (cards), `16px` (modals/sheets, hero banners), `999px` (pills/badges, avatar).
- Shadow: soft, low-elevation only — `0 1px 2px rgba(0,0,0,0.04)` resting, `0 4px 12px rgba(0,0,0,0.08)` for elevated cards/dropdowns — matches the mockup's flat-but-lifted card style, no heavy drop shadows.

### Buttons
- **Primary**: solid Love Red, white text, 8px radius, full-width on mobile forms (matches "Sign In", "Submit Attendance").
- **Secondary/outline**: white background, red border+text — used for social auth buttons in the mockup pattern (Google/Microsoft), adapted here for secondary actions.
- **Icon-only**: circular, 40px tap target minimum on mobile (accessibility).
- Status pill buttons (Present/Absent) use solid `color-success`/`color-danger` fills with white text, matching the mockup's colored chip toggles.

### Forms
- Label above field, 13px medium gray label, 44px min height inputs (mobile tap target), 8px radius, 1px `color-border`, red focus ring.
- Search fields use a leading icon + placeholder pattern consistently across every list screen (Members, Bacentas, Reports).

### Cards
- White background, 1px subtle border, 12px radius, 16–24px padding — used uniformly for KPI stat cards, list-item cards, and section containers, per the mockup.
- Status-forward cards (e.g. Attendance Submission ring, deadline countdown) get the Love Red background variant to demand attention, reserved for exactly this kind of time-sensitive, high-priority content — not overused.

### Navigation Patterns
- **Mobile**: fixed bottom tab bar, 4–5 items, active state = red icon + label + top accent bar. Top bar = back/menu, title, bell, avatar.
- **Desktop (Super Admin)**: fixed left sidebar with icon+label rows, active state = red text + soft red background pill; top bar = global search, language, notifications, profile.

### Component Hierarchy
```
DesignSystem
├── Tokens (color, type, spacing, radius, shadow)
├── Primitives (Button, Input, Badge/Pill, Avatar, Card, Modal/Sheet, Toast)
├── Patterns (StatCard, ProgressRing, DonutChart, BarChart, ListRow-with-status,
│             SearchBar, EmptyState, StatusBadge[Present/Absent/FirstTimer])
├── Admin composites (SidebarNav, TopBar-Admin, DashboardGrid, DataTable, ReportBuilder)
└── Mobile composites (BottomTabBar, TopBar-Mobile, AttendanceListItem,
                        SubmitSummaryCard, MoreSheet)
```

### Responsive Breakpoints
| Name | Width | Applies to |
|---|---|---|
| `mobile` | 320–479px | Governor/Overseer/Leader/Ministry Leader shell (primary target) |
| `mobile-lg` | 480–767px | Same shell, larger phones |
| `tablet` | 768–1023px | Admin shell degrades gracefully; not a primary target for either shell |
| `desktop` | 1024px+ | Super Admin shell (primary target) |

The mobile-first shell is built and tested primarily at `mobile`/`mobile-lg`; the admin shell is built and tested primarily at `desktop`. Neither shell is designed to be the "same layout, resized" — they are structurally different route groups (§B.10) sharing only the token/primitive layer.

### Brand Application
- Church logo (heart-shaped red splash mark + "First Love Church" wordmark) appears: full-size on login/splash screens, compact mark in the mobile top bar and admin sidebar header, favicon-scale in browser tab.
- "State of the Flock (STF)" is the product name, subordinate to but always paired with the church logo on primary entry screens (login), consistent with the reference mockup.

---

# ARCHITECTURAL RISKS

1. **Mobile web vs. native**: choosing Next.js mobile-first web over Flutter for MVP speed means no offline attendance recording. Given real church services may have unreliable connectivity, this should be revisited explicitly before or shortly after MVP — flagging now rather than discovering it post-launch.
2. **Bacenta non-unique names + human UX**: allowing two "Damas" bacentas to display identically is correct per your rule, but risks a Governor or Overseer picking the wrong one in a dropdown. The UI must always show `Bacenta name — Governor name` together wherever a Bacenta is selected, not just the name — this needs to be a hard UI rule, not an afterthought.
3. **Migration review queue backlog**: with ~12 bacenta pairs, 10 duplicate pairs, and 116 phone-shared rows still open, there's a real risk the review queue is large enough to delay Stage 4 (import) past the church's operational timeline. Recommend prioritizing the high-confidence `DUPLICATE_CANDIDATE` phone matches and the `DATA_CONFLICT` (92-person gap) first, since those affect data integrity most; the ~12 `NEEDS_REVIEW` bacenta pairs are lower risk if temporarily deferred (they don't block people from being imported, only bacenta-canonicalization).
4. **Password delivery is manual/out-of-band** (SMS/WhatsApp/in-person) per current church practice — this is a security tradeoff versus an automated email flow; acceptable for MVP given no reliable email-per-Governor exists in the source data, but should be revisited if email collection improves.
5. **Same JWT/session model across desktop and mobile shells**: acceptable for MVP, but Super Admin sessions arguably warrant shorter expiry / stricter re-auth for sensitive actions (user provisioning, migration approval) — worth a follow-up decision before go-live, not blocking architecture approval now.
6. **Historical model complexity**: the `OrgEvent`/`BacentaOrgEvent` generic model is intentionally more abstract than "just handle the Ekounou case" — this is a deliberate bet that this pattern recurs (per your own description of church organizational life), but it does add schema complexity to the P0 milestone. Flagging so it's a conscious tradeoff, not a hidden one.

---

**This concludes the Milestone 0 proposal.** No implementation has begun. Awaiting your approval — or requested revisions — before Milestone 1 (Project setup, Database, Authentication foundation) begins.
