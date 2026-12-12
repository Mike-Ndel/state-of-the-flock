# STF Functional Validation Report

**Historical audit notice (December 11, 2026):** This report records an earlier validation state. Its NOT READY FOR GITHUB REVIEW recommendation was superseded by the December 12, 2026 STF Release Candidate Closure Report. Refer to that later report for the current release-candidate assessment.
**Audit date:** 2026-12-11<br>
**Recommendation:** **NOT READY FOR GITHUB REVIEW**

## 1. Project state and tested commit

- Branch: `restore/recovered-stf`
- HEAD: `ccc22bb7d3827b3296860b0bf09d305c3f53e8fa`
- No commits, pushes, branch switches, deployments, or Render access were performed.
- The worktree was already substantially modified before this report was created. Those changes were preserved; this report is the only file added by the audit.
- Canonical design reference: [`docs/htmlreference/state-of-the-flock.html`](htmlreference/state-of-the-flock.html). It was not modified. The supplied reference page uses a remote Chart.js dependency that failed to load in the reference browser; this was not an application API failure.

### Pre-report worktree inventory

`M` means modified relative to HEAD; `??` means untracked. This is the complete `git status --short --untracked-files=all` inventory captured before creating this report.

```text
M  apps/api/src/modules/areas/areas.controller.ts
M  apps/api/src/modules/areas/areas.service.ts
M  apps/api/src/modules/attendance/attendance.controller.ts
M  apps/api/src/modules/attendance/attendance.postgres.integration.spec.ts
M  apps/api/src/modules/attendance/attendance.service.spec.ts
M  apps/api/src/modules/attendance/attendance.service.ts
M  apps/api/src/modules/audit/audit.module.ts
M  apps/api/src/modules/audit/audit.service.spec.ts
M  apps/api/src/modules/audit/audit.service.ts
M  apps/api/src/modules/bacentas/bacentas.controller.ts
M  apps/api/src/modules/bacentas/bacentas.service.spec.ts
M  apps/api/src/modules/bacentas/bacentas.service.ts
M  apps/api/src/modules/church-services/church-services.controller.ts
M  apps/api/src/modules/church-services/church-services.service.ts
M  apps/api/src/modules/dashboard/dashboard.controller.ts
M  apps/api/src/modules/dashboard/dashboard.module.ts
M  apps/api/src/modules/dashboard/dashboard.service.spec.ts
M  apps/api/src/modules/dashboard/dashboard.service.ts
M  apps/api/src/modules/governors/governors.service.ts
M  apps/api/src/modules/people/people.controller.ts
M  apps/api/src/modules/people/people.service.spec.ts
M  apps/api/src/modules/people/people.service.ts
M  apps/api/src/modules/users/users.controller.ts
M  apps/api/src/modules/users/users.service.spec.ts
M  apps/api/src/modules/users/users.service.ts
M  apps/web/__tests__/admin-person-details.spec.tsx
M  apps/web/__tests__/admin-routing.spec.tsx
M  apps/web/__tests__/follow-ups-page.spec.tsx
M  apps/web/app/(admin)/admin/organization/page.tsx
M  apps/web/app/(admin)/admin/page.tsx
M  apps/web/app/(admin)/admin/people/[id]/edit/page.tsx
M  apps/web/app/(admin)/admin/people/[id]/page.tsx
M  apps/web/app/(admin)/admin/people/page.tsx
M  apps/web/app/(mobile)/follow-ups/page.tsx
M  apps/web/app/(mobile)/layout.tsx
M  apps/web/components/admin/AdminShell.tsx
M  apps/web/lib/api-client.ts
?? apps/api/src/common/types/paginated-result.type.ts
?? apps/api/src/modules/areas/areas.service.spec.ts
?? apps/api/src/modules/areas/dto/update-area.dto.ts
?? apps/api/src/modules/attendance/dto/admin-attendance-directory-query.dto.ts
?? apps/api/src/modules/bacentas/dto/update-bacenta.dto.ts
?? apps/api/src/modules/church-services/church-services.service.spec.ts
?? apps/api/src/modules/church-services/dto/update-service.dto.ts
?? apps/api/src/modules/dashboard/dto/admin-dashboard-query.dto.ts
?? apps/api/src/modules/people/dto/admin-people-directory-query.dto.ts
?? apps/api/src/modules/users/dto/admin-leadership-directory-query.dto.ts
?? apps/web/__tests__/admin-dashboard.spec.tsx
?? apps/web/__tests__/admin-gatherings.spec.tsx
?? apps/web/__tests__/admin-leaders.spec.tsx
?? apps/web/__tests__/admin-people.spec.tsx
?? apps/web/app/(admin)/admin/areas/page.tsx
?? apps/web/app/(admin)/admin/attendance-sessions/[id]/page.tsx
?? apps/web/app/(admin)/admin/attendance-sessions/page.tsx
?? apps/web/app/(admin)/admin/attendance/page.tsx
?? apps/web/app/(admin)/admin/bacentas/[id]/page.tsx
?? apps/web/app/(admin)/admin/bacentas/page.tsx
?? apps/web/app/(admin)/admin/first-timers/page.tsx
?? apps/web/app/(admin)/admin/leaders/page.tsx
?? apps/web/app/(admin)/admin/ministries/page.tsx
?? apps/web/app/(admin)/admin/services/page.tsx
?? apps/web/components/admin/AdminAttendancePage.tsx
?? apps/web/components/admin/AdminAttendanceSessionDetailsPage.tsx
?? apps/web/components/admin/AdminAttendanceSessionsPage.tsx
?? apps/web/components/admin/AdminAttendanceSessionsTable.tsx
?? apps/web/components/admin/AdminBacentasDirectory.tsx
?? apps/web/components/admin/AdminLeadersDirectory.tsx
?? apps/web/components/admin/AdminOrgUnitsDirectory.tsx
?? apps/web/components/admin/AdminPeopleDirectory.tsx
?? docs/STF_BACKEND_CAPABILITY_AUDIT.md
?? docs/STF_END_TO_END_FUNCTIONAL_GAP_ANALYSIS.md
?? docs/htmlreference/state-of-the-flock.html
```

## 2. Environment and database configuration

- All runtime validation used local services and synthetic data.
- The normal local development target was identified as PostgreSQL `stf` at `localhost:5434`; no write test was run against it.
- Browser/integration validation used a separate database, `stf_browser_it_20261211_99a4e00e3e`, on `127.0.0.1:60184` in the test-only PostgreSQL container. Migrations and synthetic seed data were applied there. The exact test database and its temporary role were removed after validation.
- The API readiness endpoint returned `ok`; the local login page returned HTTP 200. Environment values and credentials were withheld.
- The API and frontend processes started for this audit have been stopped. The database container was not stopped because it may host other isolated test databases.

## 3. Tests executed and results

### Automated results recorded during this audit

| Test/check                                        | Result                                                                                                                                                                                |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API unit tests                                    | **PASS** — 261 passed in the full API run.                                                                                                                                            |
| Migration pipeline tests                          | **PASS** — 48 passed.                                                                                                                                                                 |
| PostgreSQL integration suites                     | **PASS** — Attendance 7, People 5, Follow-ups 9, Migration 5. The root command skips integration cases by default; these suites were run separately against isolated local databases. |
| Frontend Jest suite                               | **PASS** — 180 passed in the full suite.                                                                                                                                              |
| Focused frontend regressions after final UI fixes | **PASS** — admin people 2 passed on rerun; Follow-Ups page 5 passed.                                                                                                                  |
| Frontend typecheck                                | **PASS** — `npm run typecheck -w @stf/web`, including after the final frontend fix.                                                                                                   |
| Production builds                                 | **PASS, earlier in this audit** — API and web builds succeeded before the final frontend-only corrections. A production rebuild was not repeated after those corrections.             |
| `git diff --check`                                | **PASS** — no whitespace errors. Git emitted line-ending conversion warnings for existing working-tree files.                                                                         |

One initial focused admin-people test attempt hit the default per-test timeout; rerunning the whole file passed. Jest also emitted a worker-exit warning in the broader run. Neither was reproduced as a failing assertion.

## 4. Module-by-module functional results

| Module                    | Result                | Evidence and limits                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------------- | --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dashboard                 | **BLOCKED / partial** | Source and unit tests cover API-backed summary behavior. A complete browser acceptance of date/reporting filters, chart values, empty state, and unavailable state was not performed. The current Super Admin dashboard still has placeholder KPI cards.                                                                                                                                                                                                                           |
| Members                   | **PASS / partial**    | In the browser, created synthetic members, searched the directory, edited a member, and confirmed Bacenta/leadership and first-timer information. Duplicate/invalid inputs, pagination, and all filters were not exhaustively browser-tested; service tests cover core validation and scope behavior.                                                                                                                                                                              |
| First Timers              | **PASS / partial**    | Verified two synthetic First Timer records, associated person details, follow-up creation/assignment, and completion with a saved outcome. Fixed the stale summary count after Follow-Up creation; regression test and browser check passed.                                                                                                                                                                                                                                       |
| Leaders                   | **BLOCKED**           | The directory route is present, but leader account creation, role assignment/deactivation, and browser behavior were not exercised. User Management UI lacks create/deactivate actions even though backend operations exist.                                                                                                                                                                                                                                                       |
| Attendance entry          | **PASS**              | Opened a session for the actual synthetic Bacenta/date; loaded the three-person roster; confirmed First Timer labels; verified Present/Absent mutual exclusion, search retaining unsaved marks, progress (0/3 through 3/3), and disabled incomplete submission. Saved marks, submitted, and observed persisted counts of 1 present/2 absent and `SUBMITTED`/awaiting-review state. Reopening the same Bacenta/date returned the existing session rather than creating a duplicate. |
| Attendance review         | **PASS / partial**    | Super Admin approved the submitted session in the browser; it became `REVIEWED`, with reviewer/time and counts displayed. The PostgreSQL integration test exercises the review service with an Overseer actor and concurrent locking. A separate Overseer browser login/review was not performed.                                                                                                                                                                                  |
| Attendance sessions       | **PASS / partial**    | Opened and listed sessions; duplicate Bacenta/date lookup returned the existing session. OPEN → SUBMITTED → REVIEWED was exercised. Return-to-OPEN and all filters were not browser-tested.                                                                                                                                                                                                                                                                                        |
| Areas, Services, Bacentas | **PASS / partial**    | Created synthetic Area, Service, Governor, and Bacenta and observed the relationships in the UI and member/attendance flows. Editing, deactivation, Governor reassignment, and historical preservation after reassignment were not browser-tested. Current source does not expose a complete edit/deactivate lifecycle.                                                                                                                                                            |
| Ministries                | **NOT IMPLEMENTED**   | The page presents an unavailable/reserved state; no CRUD contract or operation was exposed.                                                                                                                                                                                                                                                                                                                                                                                        |
| User Management           | **BLOCKED / partial** | Backend tests and source review cover role/scope validation and safe user selections. Browser listing, creation, and deactivation were not exercised. The Super Admin UI currently exposes listing only; create/deactivate/reset workflows are absent.                                                                                                                                                                                                                             |
| Audit Logs                | **BLOCKED / partial** | Source review confirms guarded audit routes and audit writes for supported operations. The page and cross-role denial were not browser-tested. The route currently limits results to the first 100 and provides no pagination.                                                                                                                                                                                                                                                     |
| Reports                   | **NOT IMPLEMENTED**   | No general reports route or historical reporting/export workflow was found.                                                                                                                                                                                                                                                                                                                                                                                                        |
| Imports / migration       | **BLOCKED / partial** | A Super Admin migration page and backend dry-run/review/import operations exist. A browser import was not run. The UI omits the backend-supported MERGE resolution and target selector.                                                                                                                                                                                                                                                                                            |

### Attendance responsive/design check

The attendance-entry card is constrained to approximately 460px on desktop. At a 375px mobile viewport, the card measured approximately 335px and the document had no horizontal overflow. The card retained the real Bacenta, Governor, Service, date, progress, member controls, and sticky submit action. The existing First Timer badge is display-only and explicitly does not change Person classification.

## 5. Role-based permission results

| Role        | Result                                                                                                                                                                                              |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SUPER_ADMIN | **PASS / partial** — authenticated synthetic account; exercised admin People/Organization/Follow-Ups and Super Admin attendance review. Other user/audit/import operations were not browser-tested. |
| OVERSEER    | **BLOCKED / partial** — attendance review service integration uses an Overseer-scoped actor; no separate browser login or full route-level role matrix was run.                                     |
| GOVERNOR    | **BLOCKED / partial** — scope/permission behavior is covered in source and automated tests, but no independent browser session was exercised.                                                       |
| LEADER      | **BLOCKED / partial** — scope/permission behavior is covered in source and automated tests, but no independent browser session was exercised.                                                       |

Source review confirms backend guards and service-level scope checks; frontend visibility is not treated as authorization proof. A full permitted/denied operation matrix for all four roles remains outstanding.

## 6. Browser and end-to-end results

- **PASS:** synthetic Super Admin login and subsequent authenticated browser requests; local API readiness and frontend login page.
- **PASS:** People, First Timers, Follow-Ups, attendance entry, session submission, duplicate-session handling, Super Admin review, and mobile attendance layout as listed above.
- **BLOCKED:** logout, complete Dashboard chart/filter acceptance, separate Governor/Leader/Overseer browser sessions, user lifecycle, audit page, import, and all navigation/responsive states across every admin section.
- During development hot reload, Next.js logged Fast Refresh runtime-error/full-reload warnings while files were changing. The tested pages subsequently loaded and the targeted regression tests passed. Navigation also produced aborted Next.js prefetch requests (`ERR_ABORTED`); no persistent API failure was observed in the tested flows.
- A complete browser console/network sweep was not performed; this is not full end-to-end acceptance.

## 7. Database and integration results

The isolated browser database received all required migrations and synthetic seed data. Attendance roster marks, submit, and review persisted and were read back through the UI. PostgreSQL suites separately covered attendance locking/completeness/rollback, People operations, Follow-Ups, and migration behavior. No staging, production, or normal development database writes were made.

The Attendance schema does not snapshot a session's historical roster. The session detail view correctly reports saved marks and notes that unmarked people are not inferred from today's membership; historical roster preservation after member reassignment remains unverified.

## 8. Security findings

No staging/production systems were accessed, and no credentials were written to source or included in this report. Source review found no public registration endpoint. Environment values were withheld in inspection.

The following implementation risks remain; they were not changed during this validation:

1. **FAIL — refresh-token storage:** the `Session` model/service persists refresh-token material in a form that is not hashed at rest.
2. **FAIL — forced password change enforcement:** `mustChangePassword` is returned to the client but is not consistently enforced by backend route guards.
3. **FAIL — service read authorization:** `GET /services` is JWT-protected but lacks the service permission check used by the write route.
4. **BLOCKED — Overseer audit access:** the seeded `audit:view:own_area` permission does not match the audit route's global permission/scope requirement; actual Overseer audit access is not available.
5. **NOTE — local development log exposure:** a Fast Refresh warning during hot reload included an ephemeral synthetic access token in development console output. No real account or production credential was involved; this is still an undesirable development-log exposure and should be investigated separately.

Input validation, password hashing, safe user selects, and authorization guards exist for the reviewed workflows. This audit did not perform penetration testing.

## 9. Bugs discovered and fixes made

1. **First Timer summary did not refresh after Follow-Up creation.** Added the refresh trigger to the summary-fetch effect and a regression assertion. The browser showed the updated outstanding count without a page reload.
2. **Follow-Ups page could crash on actual Prisma relation responses.** The API returns `assignedTo.role` as `{ name: string }`, while the UI expected a string. Updated the API response type and display mapping, then aligned the fixture with the real response. Focused tests and browser rendering passed.

No unrelated feature work or broad architecture changes were made as part of this audit. Earlier milestone changes remain in the worktree.

## 10. Tests not performed and remaining blockers

- Full browser role matrix and logout flow.
- Complete dashboard visual/data/filter acceptance.
- Leader provisioning/deactivation and user-management lifecycle.
- Organizational edit/deactivation/reassignment and historical-assignment verification.
- Audit UI and non-Super-Admin denial through authenticated browser/API requests.
- Migration import browser acceptance, including MERGE.
- Full visual comparison of every screen with the canonical HTML reference.
- A production build after the last frontend-only fixes.
- Penetration testing and a full browser console/network capture.

These are material enough that passing unit tests/builds cannot establish release readiness.

## 11. Release-readiness recommendation

**NOT READY FOR GITHUB REVIEW.**

The core synthetic People, Follow-Up, Attendance Entry, submission, and Super Admin review flows work locally, and the isolated PostgreSQL suites passed. However, important account/organization workflows are absent or unverified, the full role matrix has not been exercised, reports are not implemented, import UI is incomplete, and security findings remain. Resolve or explicitly accept these gaps and complete the remaining browser/role validation before requesting GitHub review.
