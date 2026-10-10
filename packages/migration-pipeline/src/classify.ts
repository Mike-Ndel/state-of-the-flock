import {
  ValidatedPersonRecord,
  ClassifiedPersonRecord,
  BacentaCandidatePair,
  DuplicateSignal,
} from './types';
import { detectExactDuplicates, detectSharedPhones, detectBacentaCandidatePairs } from './detect';
import { generateApprovedIds, IdGenerationResult } from './id-generation';

function recordKey(r: ValidatedPersonRecord): string {
  return `${r.source.worksheet}:${r.source.rowNumber}`;
}

function bacentaComboIsNeedsReview(
  r: ValidatedPersonRecord,
  needsReviewCombos: Set<string>,
): boolean {
  if (!r.bacentaGroupNormalized) return false;
  return needsReviewCombos.has(`${r.bacentaGroupNormalized}::${r.governorDisplayName}`);
}

export interface ClassificationResult {
  records: ClassifiedPersonRecord[];
  bacentaCandidatePairs: BacentaCandidatePair[];
  idGeneration: IdGenerationResult;
}

/**
 * Priority order, most-restrictive first — a record gets exactly ONE
 * final status, chosen by the first rule it matches:
 *
 *   1. #REF! error row               -> UNRESOLVED (never deleted, held)
 *   2. Literal "null" ID              -> CONFIRMED (only if it's one of
 *                                        the approved 6 AND ID generation
 *                                        succeeded) or NEEDS_REVIEW
 *                                        (if the count/assumptions no
 *                                        longer hold)
 *   3. Other missing/invalid ID       -> NEEDS_REVIEW (unexpected —
 *                                        not covered by any prior approval)
 *   4. Missing Full Name              -> NEEDS_REVIEW
 *   5. Exact name+governor+bacenta
 *      duplicate                      -> DUPLICATE_CANDIDATE
 *   6. Shared phone with another
 *      record                         -> DUPLICATE_CANDIDATE
 *   7. Bacenta is part of an
 *      unresolved near-duplicate pair -> NEEDS_REVIEW
 *   8. Otherwise                      -> MIGRATION_READY
 *
 * CONFIRMED bacenta pairs (Damas, Ekounu/Ekounou) never reach rule 7 for
 * their members — they simply proceed as normal, exactly as approved.
 */
export function classifyAll(records: ValidatedPersonRecord[]): ClassificationResult {
  const exactDuplicateSignals = detectExactDuplicates(records);
  const sharedPhoneSignals = detectSharedPhones(records);
  const bacentaCandidatePairs = detectBacentaCandidatePairs(records);
  const idGeneration = generateApprovedIds(records);

  const needsReviewCombos = new Set<string>();
  for (const pair of bacentaCandidatePairs) {
    if (pair.status !== 'NEEDS_REVIEW') continue;
    needsReviewCombos.add(`${pair.bacentaA.name}::${pair.bacentaA.governorDisplayName}`);
    needsReviewCombos.add(`${pair.bacentaB.name}::${pair.bacentaB.governorDisplayName}`);
  }

  const generatedByKey = new Map(idGeneration.entries.map((e) => [e.personRecordKey, e]));

  const classified: ClassifiedPersonRecord[] = records.map((r) => {
    const key = recordKey(r);
    const duplicateSignals: DuplicateSignal[] = [];
    const exact = exactDuplicateSignals.get(key);
    const shared = sharedPhoneSignals.get(key);
    if (exact) duplicateSignals.push(exact);
    if (shared) duplicateSignals.push(shared);

    let status: ClassifiedPersonRecord['status'];
    const statusReasons: string[] = [];
    let generatedStfCode: string | undefined;

    if (r.issues.some((i) => i.code === 'REF_ERROR_ROW')) {
      status = 'UNRESOLVED';
      statusReasons.push('Person ID is a #REF! formula error — held pending recoverability review, not deleted.');
    } else if (r.issues.some((i) => i.code === 'LITERAL_NULL_STF_CODE')) {
      const generated = generatedByKey.get(key);
      if (generated) {
        status = 'CONFIRMED';
        generatedStfCode = generated.generatedCode;
        statusReasons.push(
          `One of the 6 owner-approved missing-ID records. Assigned ${generated.generatedCode} per the approved sequential-generation strategy.`,
        );
      } else {
        status = 'NEEDS_REVIEW';
        statusReasons.push(
          idGeneration.discrepancy ??
            'Literal "null" Person ID found outside the previously approved 6-record set — needs manual review.',
        );
      }
    } else if (r.issues.some((i) => i.code === 'MISSING_STF_CODE' || i.code === 'INVALID_STF_CODE_FORMAT')) {
      status = 'NEEDS_REVIEW';
      statusReasons.push('Person ID is missing or does not match the STF-##### format — not previously accounted for.');
    } else if (r.issues.some((i) => i.code === 'MISSING_FULL_NAME')) {
      status = 'NEEDS_REVIEW';
      statusReasons.push('Full Name is blank.');
    } else if (exact) {
      status = 'DUPLICATE_CANDIDATE';
      statusReasons.push(exact.detail);
    } else if (shared) {
      status = 'DUPLICATE_CANDIDATE';
      statusReasons.push(shared.detail);
    } else if (bacentaComboIsNeedsReview(r, needsReviewCombos)) {
      status = 'NEEDS_REVIEW';
      statusReasons.push(
        `Bacenta "${r.bacentaGroupNormalized}" under ${r.governorDisplayName} is part of an unresolved near-duplicate pairing.`,
      );
    } else {
      status = 'MIGRATION_READY';
    }

    return { ...r, recordKey: key, status, statusReasons, duplicateSignals, generatedStfCode };
  });

  return { records: classified, bacentaCandidatePairs, idGeneration };
}
