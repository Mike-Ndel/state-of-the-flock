# STF Phase 1 Role-Based Acceptance Checklist

## Purpose and use

Use this checklist during staging acceptance with synthetic records and individually provisioned role accounts. Record the release/build identifier, test date, operator, role account identifier (do not include passwords), result, and issue reference for each check. Do not use the historical workbook, real member details, or production records. This checklist is a procedure; its items have not been accepted by church users in this repository task.

The current role scopes are enforced server-side: Super Admin has global scope, Overseer is scoped to an Area, Governor to the assigned Governor unit, and Leader to the assigned Bacenta. A Governor is associated with a Service and Area. Do not treat UI hiding as proof of authorization; test the API outcome using the role's own token and an out-of-scope synthetic record.

## Super Admin

- [ ] Sign in with the provisioned test account and complete the required first password change.
- [ ] Confirm a fresh page load renews the session through the browser refresh cookie, that the refresh cookie is HttpOnly/Secure on HTTPS, and that no access or refresh token appears in local/session storage.
- [ ] Sign out, then confirm a protected route requires sign-in and the old refresh session cannot renew.
- [ ] Create a synthetic user for each supported role with the required organization assignment; confirm temporary credentials are shown only to the authorized administrator and the new user must change the password.
- [ ] Deactivate a synthetic account and confirm it can no longer authenticate.
- [ ] Create or inspect Areas, Services, Governors, and Bacentas; confirm relationships and duplicate Bacenta display names remain unambiguous by their organization IDs.
- [ ] Inspect audit logs for user, people, attendance, follow-up, organization, and migration administrative actions; confirm metadata does not contain passwords, tokens, or database URLs.
- [ ] Open Data Migration and inspect batch history, paginated items, validation details, and import outcome reporting. Do not start a workbook import as part of acceptance.

## Area Overseer and Service/Governor leadership

- [ ] Sign in with an Area-scoped Overseer account; confirm the account can inspect only its assigned Area's records and cannot read another synthetic Area by changing an ID or API filter.
- [ ] Sign in as a Governor assigned to a synthetic Area and Service; confirm the Governor can inspect its assigned organizational unit and that service/area relationships display correctly.
- [ ] Review the dashboard and available attendance/reports; compare totals to the small synthetic fixture and verify out-of-scope records do not affect the user's view.
- [ ] Confirm forbidden writes or reviews are rejected by the API, not merely hidden in the interface.

## Governor

- [ ] Review submitted attendance sessions for the Governor's Bacentas.
- [ ] Approve one complete synthetic attendance session and verify its final state and audit event.
- [ ] Return another session with a review note and verify the Bacenta leader can see the returned state and note, then correct and resubmit it.
- [ ] Attempt to review a session belonging to another Governor; confirm server-side denial.
- [ ] Confirm review and recording/submission behave consistently under the supported concurrent-operation tests and that a submitted session cannot accept stale marks.

## Bacenta Leader

- [ ] Sign in with a Leader account scoped to one synthetic Bacenta; confirm people, follow-ups, and attendance views do not reveal another Bacenta's records.
- [ ] Open the correct attendance date/session, mark present and absent synthetic people, save, and verify counts.
- [ ] Attempt recording after submission and confirm the API rejects the write.
- [ ] Submit an attendance session and verify it appears to the assigned Governor for review.
- [ ] Attempt to record or submit another Bacenta's session; confirm server-side denial.

## People management

- [ ] Search for and retrieve a synthetic person by name and STF code.
- [ ] Update allowed profile fields and verify the change and audit event.
- [ ] Submit a stale edit from an old record snapshot and confirm it receives a conflict without overwriting the newer value or creating a success audit event.
- [ ] Attempt a Bacenta reassignment outside the actor's organizational scope; confirm it is denied.
- [ ] Verify that people display and edit flows do not expose password hashes, session tokens, or unrelated personal records.

## Follow-up management

- [ ] Create a follow-up for a synthetic person with type, due date, notes, and authorized assignee.
- [ ] Confirm a user outside the person's organizational scope cannot assign, update, or complete the follow-up.
- [ ] Complete a follow-up with a completion note and confirm the status, completion timestamp, and audit event.
- [ ] Confirm completed items are not offered as open work and that the list filters match server results.

## Reports and statistics

- [ ] Compare dashboard member, first-timer, attendance, and pending follow-up totals against the synthetic fixture.
- [ ] Verify an unsubmitted attendance session is not counted as a reviewed/approved result.
- [ ] Verify filters and role scopes do not leak data across Areas, Governors, or Bacentas.
- [ ] Confirm empty-data and database-unavailable states are visible and do not display fabricated totals.

## Release evidence and sign-off

- [ ] Run the staging smoke tests after a compatible application build and reviewed Prisma deployment.
- [ ] Verify `/api/v1/health/live` and `/api/v1/health/ready` from the configured staging environment.
- [ ] Record test outcomes and issues by role. Church representatives approve usability and business meaning before production deployment.
- [ ] Confirm the staging backup is encrypted, stored independently, fresh, and successfully restored into a separate empty staging/test database.
- [ ] Keep actual historical workbook reconciliation on hold until the approved source workbook and an authorized, independently restored database snapshot are available. Follow [the historical audit preparation](phase1-legacy-migration-audit.md); no historical audit is implied by completing this checklist.
