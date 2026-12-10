# STF Phase 1 — Historical Migration Audit Preparation

## Purpose and boundary

This document and `scripts/audit/phase1_legacy_migration_audit.sql` prepare a read-only reconciliation of legacy STF migration batches. They do not claim that a historical audit has been performed. The repository currently has no historical church database snapshot or workbook file, so no church data findings can be produced from this checkout.

The SQL is intended only for an independently restored snapshot, connected with a database-owner-approved `SELECT`-only role. Do not point it at production, the live church database, or the application `.env`. This preparation did not connect to a database, run the SQL, restore a backup, run a migration, or import a workbook.

## Repository evidence reviewed

- Prisma schema: `MigrationBatch`, `MigrationReviewItem`, `MigrationSourceRef`, `Person`, `PersonIdGenerationLog`, `AuditLog`, and organization tables.
- Migration parser: `packages/migration-pipeline/src/ingest.ts` reads the `START HERE` mapping and then the declared governor/unit sheets. It preserves the sheet name and one-based Excel row number. It reads person ID, full name, bacenta group, phone, and first-timer flag from columns A–E beginning at row 4.
- The Phase 0 data dictionary describes 41 worksheets and identifies 33 governor/unit sheets as person-level sources of truth. Summary sheets are derived/cross-check material.
- The available Git history exposes one committed migration-service implementation for comparison. It is evidence of a code path, not proof that every historical deployment used that revision.

The data dictionary names the expected historical workbook as `26_STATE_OF_THE_FLOCK_Master_Sheet_YDE_5168.xlsx`. No `.xlsx` or `.xls` workbook is present in the repository file inventory. The document’s analysis date and counts are historical documentation, not a substitute for the original workbook binary.

### Worksheets needed

The minimum person-level comparison needs the exact original bytes of the workbook and all 33 declared governor/unit sheets. The repository documentation lists:

- Area 1: `Ps Marcel`, `Lp Yvette`, `Lp Nora`, `Akongnwi`.
- Area 2: `Vera`, `Ps Clovis`, `Ps Clovis - Eloumdem`, `Daline`, `Noella`, `Marco`, `Ps Aimé`, `Emmanuel Glory`, `Erika`, `Lp Sandrine`, `Lp Cynthia`, `Ruth`, `Esther`, `Reward`, `Lp Priscilla`, `Mukete`, `Bongeh`, `Rayon`, `Rev Tracey`, `Clifford`, `Ps Samuel`, `Lp Lydia`, `Ps Dexter`, `Rev Akime`, `Rosa Joy`, `Ricardo`, `Annie Grace`, `Christian`, `Ps Mercedes`.

`START HERE` is also required to verify the authoritative Area/Governor/Service-to-sheet mapping. `MASTER PEOPLE` and the summary/control sheets (`SETTINGS`, `DASHBOARD`, `WEEKLY TRACK`, `GOVERNOR SUMMARY`, `BACENTA SUMMARY`, `OFFICIAL WEEKLY`, `FOLLOW-UP QUEUE`) are secondary reconciliation evidence only; the documented design says these are formula-derived or reporting views. Do not use them to override a conflicting source row without review.

Before comparison, record a SHA-256 hash of the exact workbook file, preserve the original read-only, and record its filename and acquisition time. Worksheet names must be compared exactly; row references are one-based Excel row numbers. Hashes identify exact file bytes, not semantic equivalence: a resaved workbook may have a different hash even if visible cells appear unchanged.

## Database evidence required

The following tables and fields are the minimum for a complete reconciliation. Names below are Prisma model fields; their physical table names use the model mappings in `apps/api/prisma/schema.prisma`.

| Table | Fields needed | Purpose |
|---|---|---|
| `migration_batches` | `id`, `status`, `sourceFile`, `startedAt`, `completedAt`; `sourceFingerprint` when present | Batch outcome, source location, chronology, and workbook identity for batches created after fingerprinting was added. |
| `migration_review_items` | `id`, `batchId`, `recordType`, `status`, `resolution`, `sourceRef`, `candidateData`, `conflictNotes`, `reviewedById`, `reviewedAt` | Original parsed row, item disposition, worksheet/row/record key, and review history visible in current state. |
| `people` | `id`, `stfCode`, `fullName`, `phone`, `isFirstTimer`, `bacentaId`, `status`, `createdAt` | Determine whether the candidate code exists and compare current stored attributes. Names/phones are comparison hints, not identity proof. |
| `migration_source_refs` | `id`, `personId`, `bacentaId`, `worksheet`, `rowNumber`; `sourceFingerprint` when present | Person/Bacenta provenance. Older refs have no workbook identity; the two fingerprint fields are nullable for backward compatibility. |
| `bacentas` | `id`, `name`, `governorId` | Interpret the person’s current organizational placement. |
| `governors` | `id`, `displayName`, `areaId`, `serviceId` | Compare governor, Area, and Service context. |
| `areas`, `services` | `id`, `name` | Complete organization context for a person-code match. |
| `person_id_generation_log` | `id`, `personId`, `sourceWorksheet`, `sourceRowReference`, `sourceBacentaGroup`, `originalIdValue`, `generatedBy`, `generatedOn` | Trace generated STF codes, when present. It does not itself prove that a workbook row was the same individual. |
| `audit_logs` | `id`, `userId`, `action`, `entityType`, `entityId`, `metadata`, `createdAt` | Import counters, batch events, and item resolution events. |

The review item’s JSON `sourceRef` and the `MigrationSourceRef` table serve different purposes. The former is batch/item evidence and includes a `recordKey`; the latter is attached to a current Person or Bacenta and stores worksheet/row (and, for newer rows, a workbook fingerprint). Reconcile both rather than treating either as complete by itself.

### Historical attendance boundary

The current migration pipeline imports/reconciles people and Bacenta organization pairs; it does not convert the workbook's historical weekly attendance into `AttendanceSession` or `AttendanceRecord` rows. Historical person reconciliation must therefore be kept separate from live attendance capture and review. Do not create historical attendance sessions by interpreting dashboard, summary, or current attendance data during the person import. Any future historical attendance reconciliation requires an independently specified source, date semantics, approval, and separate test plan; it is outside this Phase 1 migration audit.

### Audit metadata to preserve

For each `MIGRATION_IMPORT_COMPLETED`, `MIGRATION_IMPORT_PARTIAL`, and `MIGRATION_IMPORT_FAILED` event, preserve the exact `metadata` and timestamp. Older completion events commonly contain `eligibleCount`, `createdCount`, and `skippedExistingCount`; later events may include rejection, merge, invalid, and unresolved counts. `MIGRATION_ITEM_RESOLVED` events use the review item ID as `entityId` and record the resolution action and optional merge target. `MIGRATION_DRY_RUN_STARTED` identifies the source path and discovered-record count.

Audit logs are not an item-level import ledger. A completed event’s counter residual can indicate old missing-code skips, but it cannot identify an individual imported person. A failed event also does not prove the import rolled back: the older implementation wrote its completion event after the transaction committed, so audit-write failure could follow a committed import.

## Workbook identity and provenance interpretation

Newer batches store a SHA-256 workbook fingerprint on the batch, and new person source references store the same fingerprint alongside worksheet/row. When both fingerprints are present and equal, worksheet and row agree, and stored row attributes do not conflict, this is strong source correspondence evidence.

For older batches, the batch and source reference may both lack fingerprints. A matching worksheet name and row number is then **not enough** to prove workbook identity: a different workbook version can reuse the same sheet and row. `sourceFile` and a dry-run audit timestamp may corroborate a source, but a path can be reused or its file replaced. A hash calculated today cannot prove which historical bytes were imported unless the original file itself was preserved and independently linked to that batch.

Do not establish identity from matching names or phone numbers. Do not automatically re-import a row merely because its source reference is missing. Existing STF codes may have caused an older import to skip a row without attaching provenance.

## Read-only execution procedure

1. Have the database owner create or identify an independently restored snapshot. This preparation does not create or restore one.
2. Obtain the snapshot endpoint and database name directly from its owner. Create/use a dedicated role with `SELECT` only on the tables above. Do not use application credentials or `.env` values.
3. Verify host, port, database, and role out of band. Then run a separate identity query and confirm it matches the approved snapshot before running the audit script. Do not proceed if the target cannot be established.
4. Run from `psql`, supplying the exact expected database and read-only role to the script guard. For example, use the snapshot’s approved host and port in place of the placeholders:

   ```powershell
   psql -X -h <approved-snapshot-host> -p <approved-port> -U <read-only-role> -d <snapshot-database> `
     -v audit_database=<snapshot-database> -v audit_role=<read-only-role> `
     -v ON_ERROR_STOP=1 -f scripts/audit/phase1_legacy_migration_audit.sql
   ```

   Supply credentials through an approved credential store or a tightly permissioned `PGPASSFILE`; do not put a password in the command, script, report, or application `.env`.
5. The script prints `\conninfo`, checks the expected database and role, starts a `READ ONLY` transaction, and runs only `SELECT` statements plus transaction-local timeout settings. It performs no inserts, updates, deletes, DDL, migrations, or imports. Save outputs in an access-controlled audit location because batch metadata and source paths may be sensitive.
6. Record snapshot identifier/time, database identity, workbook hash, script version/hash, and operator. Keep raw query output separate from the reviewed findings.

The script accesses `sourceFingerprint` through `to_jsonb(row)` so it can run against snapshots whose schema predates the nullable fingerprint columns; such snapshots report the field as absent/null rather than failing on a missing column. The query still requires the migration tables and current organization/person tables listed above.

## Script result sections

`phase1_legacy_migration_audit.sql` returns:

1. Batch status, item counts calculated under the historical eligibility rule, source fingerprint if available, and batch-level migration audit events/counters.
2. Imported batches with person items that remained unapproved/unresolved.
3. Imported person items with missing or malformed codes, duplicate eligible codes, old-eligible merge resolutions, missing current Person matches, source-reference inconsistencies, missing provenance, fingerprint mismatch/absence, or stored-field disagreement. Personal names and phone numbers are not emitted.
4. Merge source/target references, including missing/ambiguous targets and sources that the old eligibility code could have imported independently.
5. Import audit counters and the residual `eligibleCount - createdCount - skippedExistingCount`. For the old implementation, a positive residual is a missing/empty-code skip candidate, subject to confirming the deployed code revision and the event’s integrity.
6. Imported item resolutions whose current value differs from, or lacks, a matching resolution audit event.

The script mirrors the older committed eligibility function: `REJECT` and literal `MERGE` are ineligible; `APPROVE` and `KEEP_SEPARATE` are eligible; otherwise `MIGRATION_READY` and `CONFIRMED` are eligible. Consequently, persisted `MERGE:<recordKey>` may be treated as eligible by that old code. Confirm that the database’s batches were created by that exact implementation before treating these calculations as historical behavior.

## Interpretation and confidence

- **Confirmed internal inconsistency:** direct contradictions within the same proven batch evidence, such as the review item’s JSON worksheet/row/record key disagreeing with its candidate source object. This confirms inconsistent stored metadata, not necessarily a wrong person record.
- **Confirmed batch-state inconsistency:** an `IMPORTED` batch still contains unresolved, unapproved person items. This confirms the batch/item state mismatch if those rows have not subsequently been changed; it does not by itself prove a person was omitted.
- **Strongly suspicious:** imported batch has eligible rows with missing codes; positive old counter residual; duplicate eligible STF codes; eligible `MERGE:<key>` source; eligible code has no matching Person; or a Person’s provenance points at a different row. These indicate likely skip/merge/provenance issues but may require source workbook and audit history to establish impact.
- **Unverifiable identity:** an STF code exists but has no source reference or no matching workbook fingerprint; or the original workbook bytes cannot be linked to the batch. Record the item/code and evidence gap. Do not infer identity from matching names or phones and do not recommend automatic re-import.
- **Appears consistent:** batch counters reconcile, intended items have matching Person/provenance, merge targets are coherent, source references agree, and an exact workbook fingerprint/source row is available. This is a confidence assessment, not a guarantee that historical source data itself was correct.

Do not classify a counter residual alone as a confirmed missing person. A matching code may have existed before import; a duplicate code may represent a duplicated row or two distinct people; a later manual data change may explain a current mismatch. Reconcile every flagged case against source rows, audit chronology, and independently documented church decisions.

## Current evidence gaps and next steps

- No actual church database snapshot or historical migration batch records were available in the repository.
- No original workbook binary is present; only documentation references `26_STATE_OF_THE_FLOCK_Master_Sheet_YDE_5168.xlsx` and describes the 33 source tabs.
- Old batch/source records predate workbook fingerprints, and their workbook identity cannot be reconstructed from worksheet/row alone.
- Available Git history has one committed migration-service revision; obtain the deployed application version/build metadata before applying its exact eligibility/counter semantics to every batch.
- Actual historic audit metadata and per-item import outcomes may be incomplete; the old schema has no immutable item-to-person import result ledger.

Before historical import, obtain an authorized read-only snapshot and the exact historical workbook copy, run the script there, and manually reconcile all high-risk rows. No historical data audit or import is claimed by this preparation.
