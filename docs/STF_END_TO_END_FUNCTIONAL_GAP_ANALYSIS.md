# STF End-to-End Functional Gap Analysis

**Audit type:** read-only source, contract, documentation and test-file review. No application code, infrastructure, database or staging service was changed or accessed.

**Repository inspected:** `restore/recovered-stf`, HEAD `ccc22bb7d3827b3296860b0bf09d305c3f53e8fa`, matching `origin/restore/recovered-stf` at review time. Working tree had the already existing untracked `docs/STF_BACKEND_CAPABILITY_AUDIT.md`; that file was preserved. The audit created this report only.

**Runtime limit:** The user reported that web and API are deployed on Render, the staging database is connected/migrated, the first Super Admin exists, login succeeded, and API readiness succeeded. Those reports are treated as user-provided evidence, not independently verified runtime evidence. No Render account/credentials or staging DB were accessed.

## 1. Executive summary

STF is not empty because its core backend is broadly absent. The API and web source contain working implementations for the primary Phase 1 loops: account login, scoped people registration and lookup, leader attendance entry/submission, Overseer attendance review, leader/Governor follow-up work, Super Admin organization creation, audit viewing, and migration dry-run/review/import. The source contracts mostly line up: the web API client targets the Nest routes and sends the expected JSON/query shapes.

The main gap is **partial end-to-end exposure and incomplete lifecycle coverage**. Several backend capabilities have no usable screen, some screens expose actions the role cannot perform, migration UI omits a backend-supported merge decision, and the Super Admin dashboard contains placeholder KPIs despite underlying organization APIs. The backend itself also lacks organization updates/closures, user reset/reactivation, general historical reports/exports, and ministry operations.

The reported staging deployment could look sparse if it contains only migrations and a bootstrap administrator. The seed explicitly creates roles, permissions and the initial admin only; it does not create Areas, Services, Governors, Bacentas, People, attendance or follow-ups. No actual staging record counts or service deployment SHAs were available in repository evidence. Do not interpret a blank dashboard as proof that the API modules are absent.

### Headline conclusions

- **Backend:** substantial for Phase 1 daily directory, attendance and follow-up work; incomplete for full administration, lifecycle and reporting.
- **Frontend:** contains meaningful Super Admin and mobile leadership experiences; it does not expose every supported backend operation.
- **Integration:** most primary calls are connected, but several operations are absent from UI, one UI affordance is permission-incompatible, and staging migration dry-run lacks a configured source file in the Blueprint.
- **Staging:** commits deployed to the two Render services and live behavior cannot be established from Git or checked-in docs. Source configuration is assessable; runtime configuration/data remain manual verification.
- **Tests:** backend and frontend Jest specs plus PostgreSQL integration test files exist. No tests were run in this audit. The release document records previous results as historical evidence (see §8); they are not fresh pass results here.

## 2. Intended STF capabilities

### Intended purpose established from project material

The source-data and architecture documents describe replacing a formula-driven attendance workbook with a system of record organized around **Area → Governor → Bacenta → Person**, with relational attendance records, role-based access, pastoral follow-up, and a reviewable historical import process. The workbook-derived material is useful context only; no workbook was opened for this audit.

`docs/STF_Architecture_Proposal_Milestone0.md` explicitly labels itself a proposal, not an approved complete requirements specification. Its role matrix and architectural statements therefore cannot override current source and later acceptance material. It describes account provisioning, org setup, member directory, attendance submission/review, migration review, audit and future ministry/history capabilities. Some architecture ambitions (refresh rotation, server-enforced first-login password change, admin session revocation, richer historical reports, Ministry Leader, organizational history operations) are not fully present in current backend code.

`docs/phase1-acceptance-checklist.md` is the more directly applicable Phase 1 staging checklist, but its checks are unchecked and it says the procedure has not yet been accepted by church users. It expects role-scoped synthetic-data testing, user creation/deactivation, organization relationships, audit inspection, migration batch inspection, leader recording/submission, Overseer review/return, person editing/reassignment, follow-up create/assign/complete, dashboard comparisons and smoke checks. It is an intended acceptance procedure, not proof those workflows passed in staging.

### Requirements clarity gaps

- No current approved specification resolves whether Super Admin must create/record attendance through the UI, whether Overseers should manage follow-ups, or what complete organization edit/closure lifecycle is required.
- Original Architecture Proposal grants an Overseer area-scoped audit view and describes forced first-login password change as a server-side gate; current implementation does not deliver those exact semantics.
- Original workbook reports/trends (rolling attendance states, weekly/area/service rollups, official-vs-named counts and follow-up flags) are described in data-analysis documentation but are not all adopted as Phase 1 API requirements. Their absence should not be mislabeled as a defect unless the church approves them as current requirements.
- Ministry is explicitly future/reserved in both schema comments and seed behavior; do not count it as a missed Phase 1 workflow without a changed product decision.

## 3. Verified backend capability inventory

The prior [backend capability audit](STF_BACKEND_CAPABILITY_AUDIT.md) remains an accurate detailed route/model baseline at the same HEAD. I rechecked the relevant controllers, services, scopes, API client contracts and current source history. No commits occurred after that report's code baseline; the eight latest commits in this checkout end at `ccc22bb` and are on the matching upstream ref. The render/TypeScript/startup fixes in those commits are build/deployment changes, not new church-management workflows.

### Backend modules, route groups and effective access

Global prefix is `/api/v1`; `main.ts` installs strict DTO validation (`whitelist`, `forbidNonWhitelisted`, transform), exact-origin credentialed CORS, safe exception filtering, security headers and production HSTS.

| Routes | Backend behavior and effective access | Frontend correspondence |
|---|---|---|
| `/auth/login`, `/auth/csrf`, `/auth/refresh`, `/auth/logout`, `/auth/change-password`, `/auth/me` | Auth/session lifecycle; public credential/session routes, JWT for password change/profile. Browser cookie refresh/logout use CSRF/origin checks. | Login/change-password screens plus shared memory-token/refresh-cookie API client. |
| `/health/live`, `/health/ready` | Public process liveness and Prisma `SELECT 1` readiness. | Hosting health checks; not an in-app page. |
| `/users`, `/users/:id`, `/users` POST, `/users/:id/deactivate` POST | JWT + permission; user reads require global scope; create/deactivate only seeded for Super Admin. Creation generates temporary password and must-change flag. | Only listing/search/filter page exists; no UI for create, detail, deactivate, reset. |
| `/areas` GET/POST; `/services` GET/POST; `/governors` GET/POST/`:id` GET; `/bacentas` GET/POST/`:id` GET | Organization create/read with permission and scope checks. No update/close/deactivate/delete. `GET /services` is JWT-only without a named permission decorator. | Super Admin organization tab provides create and list for all four resource types. |
| `/people` GET/POST; `/people/:id` GET/PATCH | Scoped search/read/create; update requires `person:manage`, locks and compare-and-swaps an expected record snapshot. Unique STF codes; generated code collision retry is bounded. | Mobile member list/new/detail for non-admin roles; Super Admin admin directory/detail/edit. No Super Admin create-person screen. |
| `/attendance-sessions` GET/POST; `/:id` GET; `/:id/records`, `/:id/submit`, `/:id/review` POST | Open/read/list, mark upsert, submit and approve/return. PostgreSQL row locks serialize mark write, submit and review on a session. | Mobile attendance/record/confirmation/review and submissions pages; not exposed in Super Admin shell. |
| `/follow-ups` GET/POST; `/follow-ups/assignees` GET; `/follow-ups/:id` PATCH; `/:id/complete` POST | Unit-scoped follow-up work; assignment validation and Person-first locking; audit with transactional create/update/complete. Only roles with `followup:manage:own_unit` can use it. | Mobile Governor/Leader list/new/edit/complete pages. No Overseer UI or permission. |
| `/dashboard/summary` GET | JWT; computes in-scope membership/first timers/current UTC Sunday present/absent/percentage/status/pending follow-ups; Area scope gets submission coverage. | Used by mobile dashboard for Overseer/Governor/Leader. Admin dashboard does not use it. |
| `/audit-logs` GET and `/audit-logs/filter-options` GET | `audit:view:all` and ALL scope; newest 100 at route (service max 500 but route does not pass take); action/entity/user/date service filters. | Super Admin audit page calls list and options; visible filters omit user ID; no pagination. |
| `/migration/batches` GET/POST, `/:id` GET, `/:id/items` GET, `/:id/items/:itemId/resolve` POST, `/:id/approve-import` POST | Class-level JWT + `migration:manage`; server-file dry-run, paginated item read, person resolution, transactionally reviewed import. Backend accepts APPROVE/REJECT/KEEP_SEPARATE/MERGE. | Super Admin migration page connects batch/dry-run/items/import. UI only submits APPROVE/REJECT/KEEP_SEPARATE and cannot choose merge target. |

### Roles and server-enforced scope

Current seed defines **SUPER_ADMIN, OVERSEER, GOVERNOR, LEADER**. `JwtStrategy` re-loads active persisted user/role/permissions and derives ALL, AREA, GOVERNOR or BACENTA scope from assigned foreign keys. The `MINISTRY_LEADER` type/UI label is not an operational role: it is not seeded and the JWT strategy rejects unsupported persisted roles.

- **SUPER_ADMIN:** all seeded permissions/global scope. Can call every business API, but mobile layout redirects this role to `/admin`; some APIs therefore have no screen there.
- **OVERSEER:** own Area and nested read scope; `attendance:review`, `attendance:view:own_area`. No person creation, follow-up permission, or audit API access. Seeded `audit:view:own_area` is ineffective because audit route/service require `audit:view:all`/ALL.
- **GOVERNOR:** own Governor hierarchy; can read/create people, record/submit attendance, and manage follow-ups. No review permission, user/org admin write permission or person edit permission.
- **LEADER:** own Bacenta; can read/create people, record/submit attendance and manage follow-ups. No attendance review, user/org write or person edit permission.

Permission guard enforces all-required/any-required decorators; absent permission metadata does not deny. Services separately apply scope builders/assertions. UI hiding is not authorization; API remains authoritative.

## 4. Complete frontend capability inventory

### Route/page inventory

| Route | Intended purpose and displayed data | Visible actions and API integration | State/access observations |
|---|---|---|---|
| `/` | Entry redirect. | Redirects to `/dashboard`. | Auth/layout performs downstream session resolution. |
| `/login` | Account sign-in. | `authApi.login`; checks profile/role then redirects Super Admin to `/admin`, other supported roles to `/dashboard`; sends forced-change users to `/change-password`. | Loading/error form states. Does not offer sign-up (correctly). |
| `/change-password` | First login/password update. | `authApi.changePassword`, then logout and return to login. Client requires 10-character new password and confirmation. | Route is not protected by role shell; API requires JWT. Client-side forced-change flow is bypassable with direct API calls because backend does not enforce the flag. |
| `/dashboard` | Role-specific current Sunday/this-week summary. | Calls `dashboardApi.getSummary`; Overseer sees area coverage/submission link; Governor/Leader see members, first timers, attendance and submission link; pending follow-up link when count >0. | Loading/error states. Real API values, not hard-coded. Super Admin is redirected out of mobile layout. |
| `/attendance` | Current Sunday sessions for own Bacenta(s). | Calls `attendanceApi.list`, opens/reuses session via `openSession`, navigates to record or view. | Only profile Governor's Bacentas or Leader's Bacenta are listed. Overseer has no assigned bacenta in profile and this route is not in their nav. |
| `/attendance/[id]/record` | Roster marking. | Calls attendance get + people list; toggles unmarked/present/absent, saves via `recordMarks`, submission performs `recordMarks` then `submit` and routes to confirmation. | UI blocks submit while roster members are unmarked. Save/submit errors display. This completeness check is client-side; API `submitSession` checks OPEN state but not roster coverage/at least one mark. |
| `/attendance/[id]/confirmation` | Submission confirmation/count summary. | Calls attendance get; back to dashboard. | Direct navigation to a non-OPEN session still labels it “Attendance Submitted”/“Submitted”, even if already REVIEWED; immediate normal submit route is accurate. |
| `/attendance/[id]/review` | Read a submitted/reviewed session; review decision if allowed. | Calls attendance get; `attendanceApi.review(APPROVE|RETURN)` for permitted reviewer; Return requires notes; then submissions page. | UI allows review actions for OVERSEER and SUPER_ADMIN. Backend is authoritative. Super Admin cannot reach mobile screen because mobile layout redirects to admin. |
| `/submissions` | Overseer queue of submitted sessions. | Calls attendance list with status SUBMITTED; opens review page. | Loading/error/empty states; rows have keyboard handling. No page/filter/history controls. |
| `/members` | Mobile scoped member directory. | Calls people list with name search; member row opens detail; plus link opens `/members/new`. | Loading/error/empty states. Plus button is visible to Overseer although backend has no `person:create` grant; their new-member form cannot complete successfully. No first-timer/Bacenta filter UI. |
| `/members/new` | Register member. | Calls people create with fullName, optional phone, first-timer, Bacenta. Governor sees profile's Bacentas; Leader gets its assigned Bacenta. | Form errors and pending state. Overseer sees no Bacenta choices and server rejects due permission/scope. Super Admin is redirected by mobile layout and has no equivalent admin create form. |
| `/members/[id]` | Mobile person detail. | Calls people get. | Shows name, STF ID, phone, first-timer, Bacenta/Governor. No edit action. |
| `/follow-ups` | Today/overdue/all task lists and task maintenance. | Makes today, overdue, all list calls; opens editor, fetches assignees, PATCHes fields; completes with optional note. | Visible manage actions gated by permission. Errors/success/loading exist. UI has no pagination. The backend list call itself updates overdue status. |
| `/follow-ups/new` | Create pastoral follow-up. | Searches people, calls assignees for selected person, posts type/note/due date/assignee. | Has submission errors and assignee fallback. People-search failures are caught and silently turned into an empty suggestion list, so users get no explicit search failure. |
| `/more` | Profile, change-password and logout. | Profile from auth context; change password navigation; logout. | Notifications icon in shared `TopBar` is a button with no handler and there is no notification API. |
| `/admin` | Super Admin home and navigation. | `usersApi.list` for user count; links to Users, People, Organization, Audit Logs and Migration. | “Areas”, “Bacentas”, “Pending Actions” cards are literal em-dash/Coming soon placeholders, even though organization APIs/page exist. User count is capped at 200 and labels cap at 200+. |
| `/admin/users` | Super Admin account listing/search. | Calls users list with debounced search, role/status filters. | Loading/error/empty/retry states and explicit 200 cap. Does **not** call `usersApi.create`, `get`, or `deactivate`; no visible provision/deactivate/detail action. |
| `/admin/organization` | Super Admin organization setup and inventory. | Loads areas/services/governors/Bacentas and supports create forms for each; relationship dropdowns; refresh. | API-backed loading/error/empty states. No rename/edit, assign/reassign leadership, close/deactivate, transfer or delete operations. Page copy says “Manage,” but actual UI is create/list only. |
| `/admin/people` | Super Admin person search. | Calls people list with debounced name search; opens detail. | Loading/error/empty and update success notice. No create/register button and only name search. |
| `/admin/people/[id]` | Super Admin person details. | Calls people get; Edit record link shown when permission includes `person:manage`. | Error/loading/not-found states. No delete/archive. |
| `/admin/people/[id]/edit` | Super Admin edit personal data/Bacenta. | Loads person+Bacenta list; PATCHes expected-state CAS payload; fields full name, phone, first timer, Bacenta. | Permission checked in UI and API. Handles stale/API errors. STF code is read-only. |
| `/admin/audit-logs` | Super Admin audit inspection. | Calls list + filter-options; filters action/entity/date; expands JSON metadata. | Error/retry/empty/loading and responsive table/cards. No user filter in UI, pagination or next-page control; only API's first 100 are accessible. |
| `/admin/migration` | Super Admin dry-run, batch inspect, resolve and import. | Calls list/create batch/get/items/resolve/import. Server pagination (25/50/100/200 page size), status/type/resolution filters, item diagnostics, confirm import, result counts and ambiguous network reload. | Handles errors/loading/empty. User can approve/reject/keep separate person rows; **no MERGE action or target selector** despite backend DTO/support. Bacenta-pair items are displayed but explicitly have no resolver contract. Dry-run sends no path and relies on `MIGRATION_SOURCE_FILE_PATH`. |

### Shared UI and navigation

- `AdminShell` sidebar exposes Dashboard, User Management, People, Organization, Audit Logs and Data Migration to Super Admin. `/admin/layout.tsx` checks role client-side; API permission checks remain essential.
- `BottomNav` displays Dashboard/Reports/Members/More for Overseer; Dashboard/Members/Attendance/Follow-Ups/More for Governor/Leader. Super Admin is redirected to the admin shell. Unsupported role fallback tabs are not evidence that MINISTRY_LEADER works.
- Shared `TopBar` includes a notification button without action. Shared buttons, cards, form controls, badges, loading/state messages and avatar are present; no separate component library or frontend service worker/offline workflow found.
- Root route, login and change-password are the only auth pages. There is no forgot-password, invite acceptance, account recovery or public registration page.

### API client methods without a user-facing call site

Confirmed by source search of `apps/web` excluding `api-client.ts` and test files:

- `usersApi.create`, `usersApi.get`, `usersApi.deactivate` are declared but not called by pages.
- `governorsApi.get` and `bacentasApi.get` are declared but not called by pages.
- `peopleApi.create` is called only in mobile `/members/new`, which excludes Super Admin and exposes the link to Overseer (whose permission fails).
- `migrationApi.resolveItem` is called, but the UI's resolution union/actions omit backend `MERGE`.

These are direct examples of implemented API methods that users cannot reach through current UI.

## 5. Backend/frontend comparison matrix

Classification applies to the scoped capability described in each row, not an entire product module. **A** means source paths and contract appear connected; it does not mean verified in live staging. Categories can differ by role, so those cases are split.

| Business capability | Backend / access | Frontend / API call and data handling | Tests/evidence | Class | Exact gap and action |
|---|---|---|---|---|---|
| Login and browser session renewal/logout | Auth routes; active users; secure refresh cookie/CSRF; JWT profile. | Login and shared API client call matching routes, memory access token, credentials include, coalesced refresh. | Auth web/API specs exist; not run here. Reported staging login only. | A (source-level) | Runtime cookie/CORS behavior still needs staging validation; do not equate a successful login alone with refresh/logout verification. |
| Forced initial password change | Backend exposes `mustChangePassword`, but guards do not block other endpoints based on it. | Login/AuthProvider redirect and change-password page. | Auth/context/login tests exist; not run. Architecture Proposal says first login blocks other routes. | E | UI redirects but API permits any valid access token. Enforce server-side or revise approved requirement; test direct API access. |
| User list/search | `GET /users`, global Super Admin. | `/admin/users` uses list, role/status/search filters. | `admin-users.spec.tsx`, API DTO/service specs. Not run. | A | No paging but backend cap is displayed. |
| Provision/deactivate/view user details | Backend create, detail, deactivate routes; user client methods exist. | User page only lists; no create/detail/deactivate controls or API invocation. | Web tests cover listing/filters; not lifecycle UI. | B for these operations; F as full account lifecycle | Add screens/actions reusing API client if needed for Phase 1. Reset/reactivation absent from backend; cannot solve in UI alone. |
| Organization create/list | Backend create/read with scope. | `/admin/organization` calls four list/create clients and reloads. | `admin-organization.spec.tsx`; org API tests limited (see backend audit). Not run. | A (create/read only) | This is a functional bootstrap workflow, not full organization management. |
| Organization rename/transfer/leadership changes/close | No relevant routes/service operations; schema flags/history partly exist. | No controls. | No corresponding route/UI test. | G / database structure only | Clarify required lifecycle, then implement an audited backend operation before UI. |
| People registration for Governor/Leader | `POST /people` with in-scope Bacenta; seeded permission. | `/members/new` calls create with profile assignment and fields. | No dedicated member-new spec listed; API people specs exist. Not run. | A for Governor/Leader | No Super Admin UI despite global backend grant. |
| People registration for Overseer | Backend does not grant `person:create`. | Members page still renders Add member; `/members/new` has no Area-to-Bacenta selector. | Routing and API tests exist; no end-to-end role case verified here. | E | Hide/replace unavailable action or deliberately grant/create correct scoped behavior; backend remains authority. |
| People search/read | Scoped backend list/get. | Mobile member list and admin directory call list; details call get. | Admin detail and web list-related specs; no mobile members spec found. Not run. | A with role-dependent routes | No server pagination; mobile doesn't expose first-timer or Bacenta filter. |
| People edit and Bacenta reassignment | PATCH `person:manage`, expected-state CAS and scope; seed grant Super Admin. | Super Admin detail/edit screens load person+Bacentas and send expected snapshot. | `admin-people-edit.spec.tsx`, `admin-person-details.spec.tsx`; API PostgreSQL suite exists; none run here. | A (Super Admin only) | Other leadership roles cannot edit because backend does not grant `person:manage`; this is not a UI-only omission. |
| First-timer segment/filter | Backend accepts `isFirstTimer` query. | First timer is displayed/badged; no directory filter control uses that parameter. | Backend tests exist; no UI filter test. | B (filter operation) | Add explicit filter if needed; validate query booleans server side (invalid non-`true` becomes false). |
| Attendance open/record/save/submit | Scoped API lifecycle with database uniqueness and session row locking. | Attendance route opens/reuses current-Sunday session; record page loads roster, saves and submits calls. | Attendance page/record tests and PostgreSQL suite exist; not run. | A (Governor/Leader normal path) | Backend does not enforce all roster members marked or minimum mark count at submit; current check is frontend only. Confirm intended invariant; if required, enforce in API and integration-test direct requests. |
| Attendance review/return for Overseer | Backend has `attendance:review` Area scope. | Submissions page filters SUBMITTED; review page posts approve/return and note. | Web submissions/review tests and real-Postgres suite files exist; not run. | A (source-level) | No runtime verification that deployed origins/scopes work. |
| Attendance review for Super Admin | Backend grants global review permission. | Super Admin is redirected out of mobile attendance routes; admin shell has no attendance/review page. | Backend integration tests include review; web role routing tests cover redirect, not admin review UI. | E / backend complete, UI missing | Decide whether admin override is intended to be usable; build/reuse reviewer UI only if required. |
| Attendance history/statistics | API can list/read sessions and current summary. | Mobile attendance shows current Sunday; submissions page only SUBMITTED. Dashboard is current-Sunday summary. No history/report screen. | Dashboard service and attendance tests exist; no historical report tests. | F | Not a full history/reporting workflow; add only approved Phase 1 reporting requirements. |
| Follow-up create/assignment/read/update/complete | Full scoped backend workflow for seeded Governor/Leader/Super Admin permission, transactional audit. | `/follow-ups` and `/follow-ups/new` call corresponding clients; assignee selection, edit and completion note. | Web follow-up tests and backend PostgreSQL suite files exist; not run. | A for authorized roles | “Assigned work” list returns all scoped follow-ups, not necessarily only tasks assigned to current user. If the product intends an assignee-only work queue, that filter is not present. |
| Follow-up for Overseer | Backend seed has no follow-up permission. | BottomNav omits Follow-Ups; direct access API is denied. | Scope/permission code. | E (blocked by actual grant) | Confirm whether Area Overseers should manage pastoral follow-ups; current behavior is internally consistent with seed. |
| Current dashboard summary | Backend calculates from current Sunday and scope; no placeholders. | Mobile dashboard calls summary and renders role-specific metrics. | Dashboard web page lacks dedicated listed web test; API service spec exists. Not run. | A (mobile roles) | Admin dashboard does not call summary; its KPI area has placeholders. |
| Super Admin dashboard metrics | Backend exposes various list/summary sources but no admin dashboard aggregate endpoint. | Registered users count only (capped); Areas/Bacentas/Pending Actions are hard-coded em-dash “Coming soon.” | Admin routing spec covers links, not metrics accuracy. | C/F | Placeholders are clearly labeled; connect only existing meaningful counts or remove them. No fabricated metrics currently shown. |
| Audit listing/filtering | Super Admin-only API supports action/entity/user/date and returns first 100. | Page calls list/options, exposes action/entity/date; expands metadata. | `admin-audit-logs.spec.tsx`, backend service spec exist; not run. | A (basic) / F (full filters/history) | User filter client/backend exists but UI omits it; UI/API lack pagination, so older rows are inaccessible. Overseer grant is ineffective. |
| Person migration dry-run/import | API and pipeline support server-side dry-run, batch list/details, decisions, import and result reconciliation. | Page calls actual APIs, displays pagination/results, confirms import. | `admin-migration.spec.tsx`, API and pipeline tests exist; not run. | F | UI omits `MERGE` despite backend support; source input is only configured server file, no upload. |
| Migration merge review | Backend DTO/service accepts MERGE with canonical target key and validates targets. | Item control only offers APPROVE/KEEP_SEPARATE/REJECT; stale explanatory text says merge unavailable until backend support. | Backend merge specs exist; web spec likely covers currently available action set; not executed. | B | Add safe target selection/review if merge operation is meant to be available to admins; update stale explanatory copy. |
| Bacenta-pair migration decisions | Pipeline reports pairs; API items can list them but resolver only supports person-oriented decisions. | Page inspects pair item and states there is no Bacenta-pair resolution contract. | Pipeline specs and migration unit tests exist; not run. | F (backend and frontend both partial) | No actionable pair resolution/import operation. Resolve product requirement before implementation. |
| Migration dry-run in Render staging | API requires `MIGRATION_SOURCE_FILE_PATH` or request path. Blueprint does not set it; web sends no path and workbook intentionally excluded. | Dry-run button invokes API and reports server error if unset/missing. | Deployment source/docs; no runtime call made. | E (missing configuration/input) | Need a synthetic test workbook made available through an approved safe mechanism, or accept dry-run is unavailable in staging. Never place real workbook in this staging setup. |
| Notification center | No notification backend/API found. | TopBar renders a bell button with no handler. | No notification tests/routes. | C (visual-only control) | Remove or mark inactive until a real workflow exists. |
| Ministry operations | Model/role label only; no backend module/routes/seed. | No Ministry page; UI only has fallback label/navigation behavior for hypothetical role. | No feature test. | G | Future scope; not a Phase 1 blocker unless requirements change. |

### Category totals for this explicit comparison set

The matrix separates role/screen variants and has 22 rows. Counting the primary classification column literally yields: **A: 8**, **B: 2**, **C: 2**, **D: 0**, **E: 4**, **F: 4**, **G: 2**. Two rows have paired classifications (account operations `B/F`, dashboard `C/F`, audit `A/F`, migration `F`), so these literal primary-tag totals are not mutually exclusive module totals and should not be treated as a percentage of STF complete. The useful conclusion is the named operation-by-operation gaps above, not an overall score.

No clear example of an API URL/payload mismatch breaking an otherwise complete primary path was found in source. Main weaknesses are missing UI actions, scope/access mismatch by role, incomplete backend operations, source-file configuration, and unverified hosted configuration rather than a widespread broken API client contract.

## 6. Role-by-role capability comparison

| Role | What API authorizes | What UI exposes | Actual usable operations / gaps |
|---|---|---|---|
| **SUPER_ADMIN** | Global user CRUD-like subset (list/get/create/deactivate), org create/read, people create/read/edit, all attendance operations, follow-ups, audit, migration. | `/admin` shell: user list/search, organization create/list, people list/detail/edit, audit, migration. No mobile routes; redirected to admin. | Can use visible organization creation, people read/edit, audit and migration partial workflows. Cannot create/deactivate users through UI; cannot register person through UI; cannot use attendance despite API permission; cannot invoke merge decision. No organization edit/close. |
| **OVERSEER** | Area reads, attendance review/read; no people create, follow-up, or effective audit permission. | Dashboard, Reports/Submissions, Members, More. Members Add button appears. | Can review in-scope submitted attendance; inspect/search in-scope people; change password/logout. Add-member UI is denied by backend. No follow-ups, organization management or audit. |
| **GOVERNOR** | Own Governor hierarchy read; people read/create; attendance open/record/submit/read; follow-up management. | Dashboard, Members, Attendance, Follow-Ups, More. | Core people registration/search, attendance and follow-up workflows exposed. Cannot approve/return submitted sessions, edit people or manage organization/users. |
| **LEADER** | Own Bacenta read; people read/create; attendance open/record/submit/read; follow-up management. | Same main tabs as Governor. | Core Bacenta-level people, attendance and follow-up workflows exposed. Cannot approve, edit people or manage organization/users. |
| **MINISTRY_LEADER / other** | Not a seeded role; JwtStrategy rejects unsupported role. | Type/display string exists; BottomNav fallback would display a limited nav if such profile reached it. | Not usable; UI type support is not backend role support. |

The Super Admin and Overseer mismatches are the most consequential role-surface differences. API checks remain authoritative, so UI-only access controls are not a privilege escalation by themselves; they do create blocked or misleading workflows.

## 7. End-to-end workflow analysis

### A. Organizational management

1. Super Admin opens `/admin/organization`; page loads four lists in parallel.
2. Forms POST create Area, Service, Governor (Area+Service), Bacenta (Governor), then refresh all data.
3. Users can inspect the resulting relations and duplicate Bacenta names.
4. **Workflow stops at create/read.** No frontend or backend operation changes a Governor assignment, edits names, moves/renames a Bacenta, deactivates/closes entities, records `OrgEvent`, or maintains historical succession.

This is an organization bootstrap screen, not full organization management. User assignment is performed separately only during user creation, and that form is missing from the UI.

### B. People management

1. Governor/Leader opens mobile Members and searches by name; list is scope-limited by backend and calls `GET /people`.
2. They can add a person using `/members/new` with their scoped Bacenta; backend creates and assigns STF code.
3. Person detail shows current identity/contact/first-timer and Bacenta/Governor.
4. Super Admin can search/detail/edit from `/admin/people`; PATCH sends expected old state, backend locks/CAS checks, enforces current and target scope, audits update.
5. **Gaps:** no Super Admin create-person page; no archive/delete; no UI first-timer or Bacenta filter; no historical membership timeline. Overseer Add affordance fails permission. Super Admin's backend create permission is unavailable in their routed shell.

### C. Attendance

1. Governor/Leader opens the current Sunday's session from `/attendance`; API returns existing unique Bacenta/date session or creates OPEN.
2. Record page retrieves session and roster, marks all people, then saves via one marks endpoint.
3. Submit performs two calls: save marks, then submit session. Backend row lock ensures a racing submit cannot commit before a locked mark operation and later marks cannot alter a submitted session.
4. Overseer sees only SUBMITTED sessions at `/submissions`; can inspect, approve to REVIEWED, or return with a required note to OPEN. Leader/Governor can correct and resubmit.
5. Backend permits Super Admin review but UI route group redirects Super Admin to `/admin`; no admin attendance interface exists.
6. Historical reads exist in API but the UI has no general date/history browser. Dashboard only summarizes the most recent UTC Sunday; submissions screen only lists current SUBMITTED state. No trend/weekly rollup/export.
7. Frontend prevents submission with unmarked roster members, but the backend submit service only checks session OPEN. A caller using API directly can submit zero or partial marks. If “complete register required” is an invariant, frontend validation alone is insufficient and this is a data-integrity gap to fix/test at the API layer.

### D. Follow-ups

1. Governor/Leader searches for a person and selects a follow-up type, optional note/date and an active in-scope assignee.
2. Backend validates assignee and organizational scope; assignment defaults to actor.
3. Follow-up list offers Today/Overdue/All, shows assignee, due date and notes; edit can change type/note/assignee/date; completion can save outcome note.
4. Backend locks person before follow-up, checks live assignment and audit-logs mutation; DONE cannot be edited or completed twice.
5. **Gaps:** no assignee-only filter (lists all authorized unit follow-ups); no delete/reopen; overdue status is silently updated by a GET, without audit. API permission is absent for Overseer so no Area-level follow-up workflow is usable. People search error in create page silently appears as no matches.

### E. Historical data migration

1. API source input is `MIGRATION_SOURCE_FILE_PATH` or a path in request; web button sends no path. There is no upload.
2. Pipeline reads workbook, normalizes/validates, classifies duplicates, generates codes and reports worksheet/row references. Batch stores candidate records.
3. Super Admin page displays batch history, status/type/resolution filters, paginated items, candidate detail, validation and duplicate warnings.
4. UI supports APPROVE, REJECT, KEEP_SEPARATE for person items and calls backend; import requires confirmation, displays counts/reasons, and reloads status on ambiguous network error.
5. Backend supports MERGE target resolution and target integrity, but interface has no merge button/target selector. Bacenta pair items are display-only; no resolver contract. Rejected/invalid records can be reported but no general report export/download is present.
6. API import is transactionally gated on eligible records/final dispositions, source/fingerprint validation and canonical target verification. No historic workbook or database evidence was used here.
7. **Staging blocker:** the current `render.yaml` sets no `MIGRATION_SOURCE_FILE_PATH`, and `startDryRun` sends no file path. Since the workbook is intentionally not in the deploy artifact and free-service filesystems are ephemeral, the dry-run button will fail until an approved synthetic workbook is placed/configured. This is not a reason to import the real workbook.

### F. Dashboard and reporting

- Mobile dashboard calls the real API and calculates member count, first timers, present/absent, percentage when marks exist, session status, pending follow-ups and IDs. Overseer gets Bacenta submission coverage.
- Super Admin landing dashboard only calls user list (max 200); three KPI cards are placeholders. They are visibly marked Coming soon, not fake numeric records.
- No historical trend, weekly report, export, user-level audit filter UI, or workbook-derived sheep/goat/deer report exists. Architecture/data-analysis docs discuss broader reports but do not prove those were approved Phase 1 requirements.

## 8. Staging deployment and integration assessment

### What source and local Git establish

- `HEAD` and `origin/restore/recovered-stf` both resolve to `ccc22bb7d3827b3296860b0bf09d305c3f53e8fa` (`fix(deploy): correct NestJS production entry point`). That says what the local/upstream branch points to, **not** what Render has deployed.
- `render.yaml` defines `stf-staging-web`, `stf-staging-api`, `stf-staging-db` in Frankfurt on Free plans. Web build injects `NEXT_PUBLIC_API_URL` as `${STF_STAGING_API_URL}/api/v1`; API gets `DATABASE_URL` from the named staging DB, generated JWT secret, expected web origin, SameSite None, proxy hops and `/api/v1/health/ready` check. No migration is run at startup.
- Web API client uses `NEXT_PUBLIC_API_URL`, defaulting to local `http://localhost:4000/api/v1` if absent. Its Render build config overrides it. A missing/incorrect Render build variable can therefore produce a deployed web bundle that talks to localhost or wrong API.
- Backend CORS requires one exact `WEB_ORIGIN`; production requires HTTPS. Cookies in production are Secure; Blueprint uses `AUTH_COOKIE_SAME_SITE=none`; cookie-backed refresh/logout require CSRF. These settings appear source-compatible for separate HTTPS Render origins.
- `TRUST_PROXY_HOPS=2` is a configured assumption. Whether it matches actual Render proxy behavior and whether client IP/rate limits behave correctly require staging runtime check.
- API dry-run requires server file config or DTO path, but Blueprint does not configure it; deployment artifact intentionally excludes historical workbook. This makes migration unavailable until a safe synthetic workbook method is established.

### What cannot be established here

- Current deployed frontend and API commit SHA, whether both services are on the same SHA, and whether auto-deploy completed successfully.
- Actual deployed `NEXT_PUBLIC_API_URL`, `WEB_ORIGIN`, `AUTH_COOKIE_SAME_SITE`, proxy behavior, cookie attributes, CSRF failure behavior, CORS headers, refresh/logout, or permission responses.
- Whether the Render Blueprint was synced without duplicate Project/resource conflict or whether the actual services use the Blueprint settings.
- Actual staging database identity, migration state, row counts, or whether synthetic organization/person/attendance data has been added.

The user-reported successful login and readiness are useful but narrow runtime checks: readiness verifies API↔database connectivity, and login verifies one auth path. They do not establish refresh, CSRF, role routing, module availability, or service revision parity.

The checked-in `docs/phase1-release-candidate.md` is a dated preparation record and says no hosted resources were created at that time; its baseline HEAD and working-tree counts are older than this checkout. Its test table records prior-reported integrations (Attendance 6, Follow-ups 9, Migration 5, People 5; API 251, Web 163, pipeline 48, backup 14) and builds. They are historical evidence only, not re-executed in this audit and not evidence of current Render deploy commits. The staging runbook also documents a preparation process, not live service state.

## 9. Missing, incomplete and inaccessible functionality

### Implemented backend, not exposed through a usable screen

- Create/deactivate user, get one user details (`usersApi` methods exist, but page invokes only list).
- Super Admin person creation (`POST /people` and global grant exist, but Super Admin is redirected away from mobile create screen and admin people page has no create action).
- Super Admin attendance review (backend global permission exists, but admin shell has no attendance screen and mobile layout redirects this role).
- Migration MERGE resolution (backend service validates it; page excludes it and still displays stale “unavailable until backend handles” text).
- First-timer filter (backend accepts query; UI shows badges but no filter control).
- Audit userId filter (API client supports; page does not expose it).

### Frontend controls that are blocked or inert

- Overseer sees Add member link but has no person:create permission and no Bacenta choices; submission cannot work.
- TopBar bell is a button with no handler; no notification endpoint exists.
- Migration dry-run control fails when the source path/file is not configured; current Blueprint does not provide it.
- Admin dashboard says organization metrics are “Coming soon” even though the organization page is implemented; this contributes directly to the empty/unfinished impression.

### Missing backend operations

- Edit/rename/transfer/close/deactivate/delete Area, Service, Governor or Bacenta; record/use organizational history events.
- User reset credentials, reactivate, change role/scope, forgotten-password recovery. A `user:reset-credentials` permission is seeded but has no route.
- Archive/delete person or maintain a membership history timeline.
- Ministry management and operational MINISTRY_LEADER role.
- Complete Bacenta-pair migration resolution contract; merge user interface is also absent.
- Historical attendance/reporting/export and general CSV/PDF export.
- Backend enforcement that attendance submission has required marks, if completeness is a business invariant.

### Existing backend risks relevant to workflow trust

The prior backend audit's main observations remain current at this HEAD: raw refresh token stored in `Session`; first-login password-change only enforced by frontend navigation; ineffective Overseer audit permission; no transaction across some user/auth/audit side effects; some list filters lack DTO validation; most lists lack pagination; follow-up overdue transition occurs on GET without audit. This report does not re-audit all security details; see [backend audit](STF_BACKEND_CAPABILITY_AUDIT.md).

## 10. Root-cause assessment: why deployed application may look sparse

### 1. Staging data may be nearly empty

Prisma seed creates roles, permissions and one bootstrap admin; comments explicitly say no Area/Service/Governor/Bacenta/Person data is seeded. Migrations create schema, not church records. If the reported staging steps stopped after migrations and Super Admin bootstrap, organization lists and leader screens will be empty by design. No current staging counts were inspected, so this is a strong source-based explanation, not a verified statement about live data.

### 2. Super Admin home is a navigation page with explicit placeholders

`/admin` has one real KPI (user count) and three em-dash placeholders. Most workflows are under sidebar links, not the dashboard. Thus “empty” can mean the admin landing page offers little operational data, even though separate pages exist.

### 3. Several administrative operations are API-only

The backend supports provisioning/deactivation, Super Admin person creation and attendance review, but the routed Super Admin UI lacks those screens/actions. The user list is a viewer, not an account manager. This is directly verified by API call-site search.

### 4. Organization operations stop after setup

Organization page supports initial setup and reading; it cannot maintain changing leadership structures. Pages look like management surfaces but afford only creation.

### 5. Core daily leader paths are more complete than the Super Admin console

Governor/Leader mobile paths connect to person creation, attendance and follow-ups; Overseer connects to review. Those roles see functional, scope-limited workflows but do not get editing/org administration. The application experience is intentionally split by role.

### 6. Deployment/configuration remains unverified

Render Blueprint is compatible in source, but deployed SHAs, generated URLs, cookie/CORS configuration and source data have not been checked. A successful API readiness probe does not prove web-to-API wiring. Migration dry-run is a known config/input gap in the current Blueprint.

### Quantified comparison

The §5 matrix defines 22 comparison rows, with primary tags recorded there. It is a deliberately explicit operation set, not all conceivable church processes, and rows split some role-specific variants. The categories cannot be interpreted as percentages or feature completeness scores because some rows describe partial workflows and some are dual-tagged. A defensible exact count of all backend operations “exposed” is not available without choosing a different denominator. The concrete API-only and blocked operations are enumerated above instead.

## 11. Prioritized remediation roadmap

Priorities are based on direct source gaps and existing Phase 1 acceptance intent, not a proposal to expand scope.

| Priority | Minimal action | Layer / existing pieces | Dependencies and verification | Why it matters |
|---|---|---|---|---|
| **P0** | Enforce forced password change server-side, or explicitly remove that claim from product/acceptance; consider refresh-token-at-rest hashing and atomic password/session/audit writes. | Backend auth guard/service; existing auth config, JWT guard and tests. | Security review, migration compatibility for any token storage change, API tests including direct requests with mustChangePassword. | Protect temporary credentials and make advertised forced rotation real. |
| **P0/P1** | Decide whether attendance submission requires every person (or at least any person) to be marked; enforce that invariant in `AttendanceService` if approved. | Backend attendance transaction; existing record list/roster and PostgreSQL integration suite. | PostgreSQL tests for zero/partial/full roster and concurrent marks/submission. | Current UI blocks incomplete submit, but API does not, so non-UI callers can submit incomplete data. |
| **P1** | Add user create/detail/deactivate workflows to `/admin/users`, or rename it and acceptance docs as read-only. | Frontend only for existing backend routes and `usersApi` methods. | Tests for role assignments, temp password one-time display, deactivate/error and permission outcomes; never log temp credential. | Super Admin currently cannot perform day-to-day account tasks through deployed interface. |
| **P1** | Add Super Admin create-person form and remove/gate the Overseer Add action. | Frontend reuse `/members/new` controls and `peopleApi.create`; API already supports Super Admin and checks scope. | Test role routing and API outcomes for all supported roles. | Avoid an API-only admin capability and visible dead-end action. |
| **P1** | Confirm zero-budget staging seed-data process for synthetic org/person records; confirm web/API deployed revisions and exact origins in Render; exercise refresh/CSRF and role workflows. | Staging configuration/operator process; no source feature required for database content if authorized synthetic seed path exists. | Manual Render dashboard, safe synthetic fixture, record service commit SHAs, smoke checks. Never use real workbook/member data. | A schema and bootstrap account alone cannot demonstrate usable operations; deployed integration currently unverified. |
| **P1** | Make migration source availability explicit: either an operator-approved synthetic workbook path/config for staging, or mark dry-run unavailable; add frontend Merge target action if this operation is part of accepted migration workflow. | Render configuration/input workflow + frontend reuse migration APIs. | No historical workbook; synthetic-only sample, end-to-end API/DB tests, check user confirmation and audit outcome. | Current button cannot succeed without server file; merge is supported backend but hidden in UI. |
| **P2** | Add organization edit/reassignment/closure/history APIs and forms only for approved lifecycle rules. | Backend first; reuse organization list/create UI. | Define referential/history rules, permission matrix, transactional audit; regression tests for attendance history and assigned accounts. | Church leadership structures change; current structure is effectively immutable through product. |
| **P2** | Add attendance history/report filters and pagination; expose audit user filter/pagination; add first-timer member filter. | Backend query DTOs then existing page/client components. | Contract tests, page boundary/filter tests, query performance checks. | Enables practical review at growth and removes current 100/whole-list limits. |
| **P2** | Audit status transitions performed by reads (overdue) and attendance open/mark operations. | Backend audit events/transaction boundaries. | Ensure metadata excludes secrets; tests for rollback and event outcomes. | Helps reconcile changes and investigate follow-up/attendance discrepancies. |
| **P3** | Notifications, ministry operations, historical workbook analytics, exports, offline/native experience. | New backend and frontend scope. | Product requirements, privacy and data-retention decisions first. | Useful future features, not prerequisites for the currently evidenced Phase 1 loop. |

## 12. Final assessment and direct answers

### 1. What can STF genuinely do today?

Source supports authentication/session renewal, role-scoped directory access, Governor/Leader person registration, Super Admin person edits, organization creation/listing, attendance record/save/submit and Overseer review/return, Governor/Leader follow-up create/assign/update/complete, current Sunday dashboards, Super Admin audit retrieval and gated server-file migration review/import.

### 2. How much backend functionality is exposed through the frontend?

The main routine leader operations (people create/search/read, attendance and follow-ups for seeded Governor/Leader permissions) are represented by pages and API-client calls. Most Super Admin CRUD-like routes are not: account create/deactivate/get, person create and attendance review are API-capable but lack reachable screens. Migration is only partially surfaced. An exact percentage would be misleading; the operation-level table in §5 is the evidence-based breakdown.

### 3. How much backend functionality is implemented but inaccessible to users?

At minimum: `usersApi.create/get/deactivate` backend operations; Super Admin `POST /people`; Super Admin attendance review UI; and migration MERGE action. They are confirmed by route/client code and absence of page call sites. They are listed individually in §9; total API endpoint counts are not a useful user-facing percentage because routes may be internal or role-specific.

### 4. What exists only in the frontend without backend support?

The notification bell is the only clear interactive affordance with no action/API. Overseer Add Member is present but backend denies the operation; this is blocked, not a successful frontend-only feature. Dashboard placeholder KPI cards are noninteractive and visibly labeled, not simulated data.

### 5. Which essential operations are end-to-end?

At source level: Governor/Leader register and search people; Governor/Leader record/save/submit current attendance; Overseer reviews/returns submitted attendance; Governor/Leader create, assign, update and complete follow-ups; Super Admin creates and lists organization entities; Super Admin reviews logs; Super Admin performs the supported subset of migration dry-run/review/import. Test files exist for these areas; staging completion of these flows is not verified. Attendance completeness is enforced only in the UI today, not by backend submit.

### 6. What is missing from backend?

Organization update/transfer/closure/history actions; user recovery/reset/reactivation/reassignment; person archive/delete/history; historical reports/exports; Ministry operations; a Bacenta-pair migration resolver; and—if intended as invariant—attendance submit completeness enforcement. See §9/§11.

### 7. What is missing from frontend?

User create/deactivate/detail, Super Admin person creation, Super Admin attendance review, migration merge, first-timer and audit-user filters, historical reporting, organization lifecycle actions, notifications implementation. Some depend on backend decisions/work as shown in the matrix.

### 8. What is broken in the integration?

Most API client contracts inspected match backend routes and shapes. Clear integration/access defects are role/UI mismatch for Overseer Add Member; migration UI omission/stale text for backend-supported MERGE; Super Admin mobile-only capabilities routed away from their screen; and staging migration dry-run missing its configured input file. Backend-to-web service URL and cookie/CORS settings are compatible in source but remain unverified in deployed environment. No broad broken endpoint contract was demonstrated by static source review.

### 9. What must be built before leaders can use STF effectively?

First populate staging only with synthetic org/people/attendance/follow-up fixtures and verify each role's actual deployed flow. For a practical pilot, add user provisioning/deactivation and Super Admin member creation; remove the Overseer dead-end action; enforce attendance completeness if confirmed by church policy; and make organization lifecycle requirements explicit. Verify Render service SHAs and browser refresh/CSRF/CORS before relying on online use.

### 10. Shortest, lowest-risk path to usefulness

1. Verify both Render services' deployed SHAs, `NEXT_PUBLIC_API_URL`, exact `WEB_ORIGIN`, SameSite/proxy settings and cookie refresh/CSRF using staging only.
2. Add a small approved synthetic organization and people fixture; no historical workbook or real member details.
3. Run a role-by-role smoke acceptance checklist across member creation, current Sunday attendance submit/review/return, follow-up completion, admin audit, and scope denial.
4. Close the narrow API-only workflows (user provisioning/deactivation and Super Admin person registration), correct the misleading Overseer member action, and decide attendance submit completeness.
5. Treat merge UI, organization lifecycle and broader reports as scoped follow-up work once requirements are confirmed.

**Overall conclusion:** STF is substantially more than a prototype at the backend and has connected frontends for the central Governor/Leader and Overseer loops. It is not yet a complete church operations product, and the Super Admin shell exposes less than the backend supports. The currently reported staging milestones establish deployment/connectivity/login at a narrow level only; they do not establish synchronized deployed revisions, populated synthetic data, or complete role workflow acceptance. Do not claim production readiness or historical data readiness from this source audit.
