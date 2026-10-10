import { ValidatedPersonRecord, IdGenerationLogEntry } from './types';

const STF_CODE_PATTERN = /^STF-(\d{5})$/;

export interface IdGenerationResult {
  entries: IdGenerationLogEntry[];
  discrepancy: string | null; // non-null means the approved-6 assumption did not hold — STOP and surface this
}

/**
 * Implements the approved Phase 0 §F strategy exactly:
 *  - Only records with a literal "null" Person ID are eligible.
 *  - New codes are allocated starting immediately after the highest
 *    EXISTING VALID STF-##### code found in THIS read of the workbook —
 *    never into a gap in the sequence.
 *  - This function does NOT assume the count is 6 or that the resulting
 *    codes are STF-04146..04151 — it recomputes both live and reports a
 *    discrepancy if reality no longer matches the previously approved
 *    numbers, per the instruction to stop and explain rather than
 *    silently proceed.
 */
export function generateApprovedIds(records: ValidatedPersonRecord[]): IdGenerationResult {
  const literalNullRecords = records.filter(
    (r) => r.stfCodeRaw !== null && r.stfCodeRaw.toLowerCase() === 'null',
  );

  const validCodes = records
    .map((r) => r.stfCodeRaw)
    .filter((c): c is string => c !== null && STF_CODE_PATTERN.test(c));

  const maxExisting = validCodes.reduce((max, code) => {
    const match = code.match(STF_CODE_PATTERN)!;
    const num = parseInt(match[1], 10);
    return Math.max(max, num);
  }, 0);

  let discrepancy: string | null = null;
  if (literalNullRecords.length !== 6) {
    discrepancy =
      `Expected exactly 6 records with a literal "null" Person ID (per the approved Phase 0 reconciliation), ` +
      `but found ${literalNullRecords.length} in this workbook read. No IDs have been auto-generated — ` +
      `these records are left for manual review instead.`;
    return { entries: [], discrepancy };
  }

  // Deterministic order: worksheet name, then row number — so re-running
  // against an unchanged workbook always assigns the same codes to the
  // same rows.
  const sorted = [...literalNullRecords].sort((a, b) => {
    if (a.source.worksheet !== b.source.worksheet) {
      return a.source.worksheet.localeCompare(b.source.worksheet);
    }
    return a.source.rowNumber - b.source.rowNumber;
  });

  const entries: IdGenerationLogEntry[] = sorted.map((r, i) => {
    const num = maxExisting + 1 + i;
    const code = `STF-${String(num).padStart(5, '0')}`;
    return {
      personRecordKey: `${r.source.worksheet}:${r.source.rowNumber}`,
      generatedCode: code,
      sourceWorksheet: r.source.worksheet,
      sourceBacentaGroup: r.bacentaGroupNormalized ?? '',
      sourceRowReference: String(r.source.rowNumber),
      originalIdValue: r.stfCodeRaw ?? '',
    };
  });

  const expectedFirst = 'STF-04146';
  if (entries[0]?.generatedCode !== expectedFirst) {
    discrepancy =
      `The approved plan expected generated IDs to start at ${expectedFirst} (max existing ID + 1 = 04145 + 1), ` +
      `but this workbook read computed a maximum existing valid ID of ${maxExisting}, so generation would start ` +
      `at STF-${String(maxExisting + 1).padStart(5, '0')} instead. This means the workbook has changed since the ` +
      `Phase 0 reconciliation was approved — STOP and confirm the new range before proceeding.`;
  }

  // Verify uniqueness against every code actually seen in this read —
  // this is the "recheck against the latest workbook" requirement.
  const usedCodes = new Set(validCodes);
  const collision = entries.find((e) => usedCodes.has(e.generatedCode));
  if (collision) {
    discrepancy =
      (discrepancy ? discrepancy + ' ALSO: ' : '') +
      `Generated code ${collision.generatedCode} already exists elsewhere in the current workbook — collision detected, generation aborted.`;
    return { entries: [], discrepancy };
  }

  return { entries, discrepancy };
}
