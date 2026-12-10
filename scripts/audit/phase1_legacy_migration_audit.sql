-- STF Phase 1 historical migration audit (read-only, PostgreSQL / psql).
-- Run only on an independently restored snapshot with a SELECT-only role.
-- This script has a target-name/role guard and opens a READ ONLY transaction.
-- It performs no DDL or DML and does not infer identity from names or phones.

\set ON_ERROR_STOP on

\if :{?audit_database}
\else
  \echo 'Required psql variable missing: audit_database. Stopping.'
  \quit 3
\endif
\if :{?audit_role}
\else
  \echo 'Required psql variable missing: audit_role. Stopping.'
  \quit 3
\endif

SELECT current_database() = :'audit_database'
   AND current_user = :'audit_role' AS audit_target_ok
\gset
\if :audit_target_ok
  \echo 'Read-only audit target guard passed.'
\else
  \echo 'Database or role does not match the explicitly supplied audit target. Stopping.'
  \quit 3
\endif
\conninfo

BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '60s';
SET LOCAL lock_timeout = '5s';

SELECT '01_BATCH_SUMMARY_AND_IMPORT_AUDIT_EVENTS' AS audit_section;
WITH person_items AS (
  SELECT
    i."batchId" AS batch_id,
    i.id AS item_id,
    i."recordType" AS record_type,
    i.status::text AS item_status,
    i.resolution,
    COALESCE(i."candidateData"->>'generatedStfCode', i."candidateData"->>'stfCodeRaw') AS stf_code,
    CASE
      WHEN i.resolution IN ('REJECT', 'MERGE') THEN false
      WHEN i.resolution IN ('APPROVE', 'KEEP_SEPARATE') THEN true
      ELSE i.status::text IN ('MIGRATION_READY', 'CONFIRMED')
    END AS old_code_eligible
  FROM migration_review_items AS i
), item_counts AS (
  SELECT
    batch_id,
    count(*) AS all_items,
    count(*) FILTER (WHERE record_type = 'PERSON') AS person_items,
    count(*) FILTER (WHERE record_type = 'BACENTA_PAIR') AS bacenta_pair_items,
    count(*) FILTER (WHERE record_type = 'PERSON' AND old_code_eligible) AS old_code_eligible_items,
    count(*) FILTER (
      WHERE record_type = 'PERSON' AND NOT old_code_eligible AND resolution IS NULL
    ) AS unresolved_unapproved_person_items,
    count(*) FILTER (WHERE record_type = 'PERSON' AND resolution = 'REJECT') AS explicitly_rejected_items,
    count(*) FILTER (WHERE record_type = 'PERSON' AND resolution LIKE 'MERGE:%') AS keyed_merge_items,
    count(*) FILTER (
      WHERE record_type = 'PERSON' AND old_code_eligible AND (stf_code IS NULL OR stf_code = '')
    ) AS old_missing_code_skip_candidates,
    count(*) FILTER (
      WHERE record_type = 'PERSON' AND old_code_eligible
        AND stf_code IS NOT NULL AND stf_code <> ''
        AND stf_code !~ '^STF-[0-9]{5}$'
    ) AS old_nonempty_invalid_code_candidates
  FROM person_items
  GROUP BY batch_id
), batch_events AS (
  SELECT
    l."entityId" AS batch_id,
    count(*) FILTER (WHERE l.action = 'MIGRATION_DRY_RUN_STARTED') AS dry_run_events,
    count(*) FILTER (WHERE l.action = 'MIGRATION_IMPORT_COMPLETED') AS completed_events,
    count(*) FILTER (WHERE l.action = 'MIGRATION_IMPORT_PARTIAL') AS partial_events,
    count(*) FILTER (WHERE l.action = 'MIGRATION_IMPORT_FAILED') AS failed_events,
    jsonb_agg(
      jsonb_build_object(
        'eventId', l.id,
        'action', l.action,
        'createdCount', l.metadata->>'createdCount',
        'skippedExistingCount', l.metadata->>'skippedExistingCount',
        'eligibleCount', l.metadata->>'eligibleCount',
        'rejectedCount', l.metadata->>'rejectedCount',
        'mergedCount', l.metadata->>'mergedCount',
        'invalidCount', l.metadata->>'invalidCount',
        'unresolvedCount', l.metadata->>'unresolvedCount',
        'createdAt', l."createdAt"
      ) ORDER BY l."createdAt", l.id
    ) FILTER (WHERE l.action LIKE 'MIGRATION_IMPORT_%') AS import_events
  FROM audit_logs AS l
  WHERE l."entityType" = 'MigrationBatch'
    AND l.action IN (
      'MIGRATION_DRY_RUN_STARTED',
      'MIGRATION_IMPORT_COMPLETED',
      'MIGRATION_IMPORT_PARTIAL',
      'MIGRATION_IMPORT_FAILED'
    )
  GROUP BY l."entityId"
)
SELECT
  b.id AS batch_id,
  b.status AS batch_status,
  b."startedAt",
  b."completedAt",
  b."sourceFile",
  to_jsonb(b)->>'sourceFingerprint' AS source_fingerprint_if_available,
  COALESCE(ic.all_items, 0) AS all_items,
  COALESCE(ic.person_items, 0) AS person_items,
  COALESCE(ic.bacenta_pair_items, 0) AS bacenta_pair_items,
  COALESCE(ic.old_code_eligible_items, 0) AS old_code_eligible_items,
  COALESCE(ic.unresolved_unapproved_person_items, 0) AS unresolved_unapproved_person_items,
  COALESCE(ic.explicitly_rejected_items, 0) AS explicitly_rejected_items,
  COALESCE(ic.keyed_merge_items, 0) AS keyed_merge_items,
  COALESCE(ic.old_missing_code_skip_candidates, 0) AS old_missing_code_skip_candidates,
  COALESCE(ic.old_nonempty_invalid_code_candidates, 0) AS old_nonempty_invalid_code_candidates,
  COALESCE(be.dry_run_events, 0) AS dry_run_events,
  COALESCE(be.completed_events, 0) AS completed_events,
  COALESCE(be.partial_events, 0) AS partial_events,
  COALESCE(be.failed_events, 0) AS failed_events,
  be.import_events
FROM migration_batches AS b
LEFT JOIN item_counts AS ic ON ic.batch_id = b.id
LEFT JOIN batch_events AS be ON be.batch_id = b.id
ORDER BY b."startedAt", b.id;

SELECT '02_IMPORTED_BATCHES_WITH_UNRESOLVED_OR_UNPROCESSED_PERSON_ITEMS' AS audit_section;
WITH item_state AS (
  SELECT
    b.id AS batch_id,
    b.status AS batch_status,
    i.id AS item_id,
    i.status::text AS item_status,
    i.resolution,
    i."sourceRef"->>'recordKey' AS record_key,
    i."sourceRef"->>'worksheet' AS item_worksheet,
    i."sourceRef"->>'rowNumber' AS item_row,
    i."candidateData"->'source'->>'worksheet' AS candidate_worksheet,
    i."candidateData"->'source'->>'rowNumber' AS candidate_row,
    CASE
      WHEN i.resolution IN ('REJECT', 'MERGE') THEN false
      WHEN i.resolution IN ('APPROVE', 'KEEP_SEPARATE') THEN true
      ELSE i.status::text IN ('MIGRATION_READY', 'CONFIRMED')
    END AS old_code_eligible
  FROM migration_batches AS b
  JOIN migration_review_items AS i ON i."batchId" = b.id
  WHERE b.status = 'IMPORTED' AND i."recordType" = 'PERSON'
)
SELECT
  batch_id,
  count(*) AS unresolved_or_unprocessed_person_items,
  jsonb_agg(jsonb_build_object(
    'itemId', item_id,
    'recordKey', record_key,
    'itemStatus', item_status,
    'resolution', resolution,
    'itemWorksheet', item_worksheet,
    'itemRow', item_row,
    'candidateWorksheet', candidate_worksheet,
    'candidateRow', candidate_row
  ) ORDER BY item_id) AS items
FROM item_state
WHERE batch_status = 'IMPORTED'
  AND resolution IS DISTINCT FROM 'REJECT'
  AND NOT old_code_eligible
GROUP BY batch_id
ORDER BY batch_id;

SELECT '03_IMPORTED_PERSON_ITEM_PROVENANCE_AND_CODE_FLAGS' AS audit_section;
WITH item_base AS (
  SELECT
    b.id AS batch_id,
    b.status AS batch_status,
    to_jsonb(b)->>'sourceFingerprint' AS batch_fingerprint,
    i.id AS item_id,
    i.status::text AS item_status,
    i.resolution,
    i."sourceRef" AS item_source_ref,
    i."candidateData" AS candidate,
    COALESCE(i."candidateData"->>'generatedStfCode', i."candidateData"->>'stfCodeRaw') AS stf_code,
    CASE
      WHEN i.resolution IN ('REJECT', 'MERGE') THEN false
      WHEN i.resolution IN ('APPROVE', 'KEEP_SEPARATE') THEN true
      ELSE i.status::text IN ('MIGRATION_READY', 'CONFIRMED')
    END AS old_code_eligible
  FROM migration_batches AS b
  JOIN migration_review_items AS i ON i."batchId" = b.id
  WHERE b.status = 'IMPORTED' AND i."recordType" = 'PERSON'
), duplicate_codes AS (
  SELECT batch_id, stf_code, count(*) AS item_count,
    array_agg(item_id ORDER BY item_id) AS item_ids
  FROM item_base
  WHERE old_code_eligible AND stf_code IS NOT NULL AND stf_code <> ''
  GROUP BY batch_id, stf_code
  HAVING count(*) > 1
), compared AS (
  SELECT
    i.*,
    p.id AS person_id,
    p."stfCode" AS person_stf_code,
    msr.id AS source_ref_id,
    msr.worksheet AS person_source_worksheet,
    msr."rowNumber" AS person_source_row,
    to_jsonb(msr)->>'sourceFingerprint' AS person_source_fingerprint,
    bac.name AS person_bacenta,
    gov."displayName" AS person_governor,
    ar.name AS person_area,
    svc.name AS person_service,
    d.item_count AS duplicate_code_item_count,
    d.item_ids AS duplicate_code_item_ids,
    (i.item_source_ref->>'worksheet' = i.candidate->'source'->>'worksheet'
      AND i.item_source_ref->>'rowNumber' = i.candidate->'source'->>'rowNumber'
      AND i.item_source_ref->>'recordKey' = i.candidate->>'recordKey') AS item_source_json_matches_candidate,
    (msr.worksheet = i.candidate->'source'->>'worksheet'
      AND msr."rowNumber"::text = i.candidate->'source'->>'rowNumber') AS person_source_row_matches_candidate,
    (i.batch_fingerprint IS NOT NULL
      AND i.batch_fingerprint = to_jsonb(msr)->>'sourceFingerprint') AS workbook_fingerprint_matches,
    (
      p."fullName" IS NOT DISTINCT FROM i.candidate->>'fullNameNormalized'
      AND p.phone IS NOT DISTINCT FROM i.candidate->>'phoneNormalized'
      AND p."isFirstTimer" = (i.candidate->>'isFirstTimerRaw' = 'First Timer')
      AND bac.name IS NOT DISTINCT FROM i.candidate->>'bacentaGroupNormalized'
      AND gov."displayName" IS NOT DISTINCT FROM i.candidate->>'governorDisplayName'
      AND ar.name IS NOT DISTINCT FROM i.candidate->>'areaLabel'
      AND svc.name IS NOT DISTINCT FROM i.candidate->>'serviceLabel'
    ) AS stored_fields_match_candidate
  FROM item_base AS i
  LEFT JOIN people AS p ON p."stfCode" = i.stf_code AND i.stf_code IS NOT NULL AND i.stf_code <> ''
  LEFT JOIN migration_source_refs AS msr ON msr."personId" = p.id
  LEFT JOIN bacentas AS bac ON bac.id = p."bacentaId"
  LEFT JOIN governors AS gov ON gov.id = bac."governorId"
  LEFT JOIN areas AS ar ON ar.id = gov."areaId"
  LEFT JOIN services AS svc ON svc.id = gov."serviceId"
  LEFT JOIN duplicate_codes AS d ON d.batch_id = i.batch_id AND d.stf_code = i.stf_code
)
SELECT
  batch_id,
  item_id,
  item_status,
  resolution,
  old_code_eligible,
  stf_code,
  candidate->'source'->>'worksheet' AS candidate_worksheet,
  candidate->'source'->>'rowNumber' AS candidate_row,
  item_source_ref->>'worksheet' AS item_worksheet,
  item_source_ref->>'rowNumber' AS item_row,
  person_id,
  person_stf_code,
  source_ref_id,
  person_source_worksheet,
  person_source_row,
  batch_fingerprint IS NOT NULL AS batch_fingerprint_present,
  person_source_fingerprint IS NOT NULL AS person_fingerprint_present,
  workbook_fingerprint_matches,
  item_source_json_matches_candidate,
  person_source_row_matches_candidate,
  stored_fields_match_candidate,
  duplicate_code_item_count,
  duplicate_code_item_ids,
  array_remove(ARRAY[
    CASE WHEN old_code_eligible AND (stf_code IS NULL OR stf_code = '') THEN 'OLD_MISSING_CODE_SKIP_CANDIDATE' END,
    CASE WHEN old_code_eligible AND stf_code IS NOT NULL AND stf_code <> ''
      AND stf_code !~ '^STF-[0-9]{5}$' THEN 'OLD_NONEMPTY_INVALID_CODE_CANDIDATE' END,
    CASE WHEN duplicate_code_item_count IS NOT NULL THEN 'DUPLICATE_STF_CODE_WITHIN_BATCH' END,
    CASE WHEN resolution LIKE 'MERGE:%' AND old_code_eligible THEN 'MERGE_SOURCE_WAS_OLD_CODE_ELIGIBLE' END,
    CASE WHEN person_id IS NULL AND old_code_eligible AND stf_code IS NOT NULL AND stf_code <> ''
      THEN 'ELIGIBLE_CODE_HAS_NO_CURRENT_PERSON' END,
    CASE WHEN person_id IS NOT NULL AND source_ref_id IS NULL
      THEN 'CODE_EXISTS_BUT_PERSON_HAS_NO_SOURCE_REFERENCE' END,
    CASE WHEN NOT COALESCE(item_source_json_matches_candidate, false)
      THEN 'ITEM_SOURCE_JSON_INCONSISTENT' END,
    CASE WHEN person_id IS NOT NULL AND source_ref_id IS NOT NULL
      AND NOT COALESCE(person_source_row_matches_candidate, false)
      THEN 'PERSON_SOURCE_ROW_DIFFERS_FROM_CANDIDATE' END,
    CASE WHEN person_id IS NOT NULL AND source_ref_id IS NOT NULL
      AND NOT COALESCE(workbook_fingerprint_matches, false)
      THEN 'WORKBOOK_IDENTITY_UNVERIFIED' END,
    CASE WHEN person_id IS NOT NULL AND source_ref_id IS NOT NULL
      AND NOT COALESCE(stored_fields_match_candidate, false)
      THEN 'STORED_FIELDS_DIFFER_FROM_CANDIDATE' END
  ], NULL::text) AS audit_flags
FROM compared
WHERE (old_code_eligible AND (stf_code IS NULL OR stf_code = ''))
   OR (old_code_eligible AND stf_code IS NOT NULL AND stf_code <> '' AND stf_code !~ '^STF-[0-9]{5}$')
   OR duplicate_code_item_count IS NOT NULL
   OR (resolution LIKE 'MERGE:%' AND old_code_eligible)
   OR (person_id IS NULL AND old_code_eligible AND stf_code IS NOT NULL AND stf_code <> '')
   OR (person_id IS NOT NULL AND source_ref_id IS NULL)
   OR NOT COALESCE(item_source_json_matches_candidate, false)
   OR (person_id IS NOT NULL AND source_ref_id IS NOT NULL AND NOT COALESCE(person_source_row_matches_candidate, false))
   OR (person_id IS NOT NULL AND source_ref_id IS NOT NULL AND NOT COALESCE(workbook_fingerprint_matches, false))
   OR (person_id IS NOT NULL AND source_ref_id IS NOT NULL AND NOT COALESCE(stored_fields_match_candidate, false))
ORDER BY batch_id, item_id;

SELECT '04_MERGE_TARGET_RECONCILIATION' AS audit_section;
WITH merge_sources AS (
  SELECT
    b.id AS batch_id,
    b.status AS batch_status,
    i.id AS source_item_id,
    i.status::text AS source_status,
    i.resolution,
    CASE WHEN left(i.resolution, 6) = 'MERGE:' THEN substring(i.resolution FROM 7) END AS target_record_key,
    COALESCE(i."candidateData"->>'generatedStfCode', i."candidateData"->>'stfCodeRaw') AS source_stf_code,
    CASE
      WHEN i.resolution IN ('REJECT', 'MERGE') THEN false
      WHEN i.resolution IN ('APPROVE', 'KEEP_SEPARATE') THEN true
      ELSE i.status::text IN ('MIGRATION_READY', 'CONFIRMED')
    END AS old_code_eligible
  FROM migration_batches AS b
  JOIN migration_review_items AS i ON i."batchId" = b.id
  WHERE b.status = 'IMPORTED' AND i."recordType" = 'PERSON'
    AND (i.resolution = 'MERGE' OR i.resolution LIKE 'MERGE:%')
), matches AS (
  SELECT
    m.*,
    count(t.id) AS target_item_count,
    array_agg(t.id ORDER BY t.id) FILTER (WHERE t.id IS NOT NULL) AS target_item_ids,
    array_agg(t.status::text ORDER BY t.id) FILTER (WHERE t.id IS NOT NULL) AS target_statuses,
    array_agg(t.resolution ORDER BY t.id) FILTER (WHERE t.id IS NOT NULL) AS target_resolutions,
    array_agg(COALESCE(t."candidateData"->>'generatedStfCode', t."candidateData"->>'stfCodeRaw') ORDER BY t.id)
      FILTER (WHERE t.id IS NOT NULL) AS target_stf_codes
  FROM merge_sources AS m
  LEFT JOIN migration_review_items AS t
    ON t."batchId" = m.batch_id
   AND t."recordType" = 'PERSON'
   AND t."sourceRef"->>'recordKey' = m.target_record_key
  GROUP BY m.batch_id, m.batch_status, m.source_item_id, m.source_status, m.resolution,
    m.target_record_key, m.source_stf_code, m.old_code_eligible
)
SELECT
  batch_id,
  batch_status,
  source_item_id,
  source_status,
  resolution,
  source_stf_code,
  old_code_eligible,
  target_record_key,
  target_item_count,
  target_item_ids,
  target_statuses,
  target_resolutions,
  target_stf_codes,
  CASE
    WHEN resolution = 'MERGE' THEN 'MERGE_WITHOUT_TARGET_KEY'
    WHEN target_item_count = 0 THEN 'TARGET_MISSING'
    WHEN target_item_count > 1 THEN 'TARGET_AMBIGUOUS'
    WHEN target_resolutions[1] = 'REJECT' OR target_resolutions[1] LIKE 'MERGE:%' THEN 'TARGET_REJECTED_OR_MERGED'
    WHEN old_code_eligible THEN 'OLD_IMPLEMENTATION_COULD_IMPORT_MERGE_SOURCE'
    ELSE 'REVIEW_TARGET_AND_SOURCE'
  END AS audit_flag
FROM matches
ORDER BY batch_id, source_item_id;

SELECT '05_OLD_IMPORT_COUNTER_RECONCILIATION' AS audit_section;
SELECT
  b.id AS batch_id,
  b.status AS current_batch_status,
  l.id AS audit_event_id,
  l.action,
  l."createdAt" AS event_created_at,
  l.metadata->>'eligibleCount' AS eligible_count,
  l.metadata->>'createdCount' AS created_count,
  l.metadata->>'skippedExistingCount' AS skipped_existing_count,
  CASE
    WHEN l.metadata->>'eligibleCount' ~ '^[0-9]+$'
     AND l.metadata->>'createdCount' ~ '^[0-9]+$'
     AND l.metadata->>'skippedExistingCount' ~ '^[0-9]+$'
    THEN (l.metadata->>'eligibleCount')::bigint
       - (l.metadata->>'createdCount')::bigint
       - (l.metadata->>'skippedExistingCount')::bigint
  END AS counter_residual_missing_code_skip_candidate,
  l.metadata->>'rejectedCount' AS rejected_count_if_recorded,
  l.metadata->>'mergedCount' AS merged_count_if_recorded,
  l.metadata->>'invalidCount' AS invalid_count_if_recorded,
  l.metadata->>'unresolvedCount' AS unresolved_count_if_recorded
FROM migration_batches AS b
JOIN audit_logs AS l
  ON l."entityType" = 'MigrationBatch'
 AND l."entityId" = b.id
 AND l.action IN ('MIGRATION_IMPORT_COMPLETED', 'MIGRATION_IMPORT_PARTIAL', 'MIGRATION_IMPORT_FAILED')
ORDER BY b.id, l."createdAt", l.id;

SELECT '06_IMPORTED_ITEM_RESOLUTION_AUDIT_DRIFT' AS audit_section;
WITH latest_item_resolution_event AS (
  SELECT DISTINCT ON (l."entityId")
    l."entityId" AS item_id,
    l.id AS event_id,
    l."createdAt" AS event_created_at,
    CASE l.metadata->>'resolution'
      WHEN 'MERGE' THEN 'MERGE:' || COALESCE(l.metadata->>'mergeIntoRecordKey', '')
      ELSE l.metadata->>'resolution'
    END AS logged_resolution
  FROM audit_logs AS l
  WHERE l."entityType" = 'MigrationReviewItem'
    AND l.action = 'MIGRATION_ITEM_RESOLVED'
  ORDER BY l."entityId", l."createdAt" DESC, l.id DESC
)
SELECT
  b.id AS batch_id,
  i.id AS item_id,
  i.resolution AS current_resolution,
  e.logged_resolution,
  e.event_id AS latest_resolution_event_id,
  e.event_created_at
FROM migration_batches AS b
JOIN migration_review_items AS i ON i."batchId" = b.id
LEFT JOIN latest_item_resolution_event AS e ON e.item_id = i.id
WHERE b.status = 'IMPORTED'
  AND i."recordType" = 'PERSON'
  AND i.resolution IS DISTINCT FROM e.logged_resolution
ORDER BY b.id, i.id;

COMMIT;
