import { ValidatedPersonRecord, DuplicateSignal, BacentaCandidatePair } from './types';
import { bacentaFuzzyKey } from './normalize';

function recordKey(r: ValidatedPersonRecord): string {
  return `${r.source.worksheet}:${r.source.rowNumber}`;
}

/**
 * Per the approved Phase 0 reconciliation: these are the ONLY bacenta
 * identities pre-confirmed by the church owner as genuinely distinct.
 *
 * Each entry is one exact (name, governor) identity — NOT a shared name
 * across two governors. This matters because real-data verification
 * during pipeline build showed the two sides of "Ekounou" are NOT
 * spelled identically: Ruth's bacenta is "Ekounu" (4 people), Annie
 * Grace's is "Ekounou" (71 people, plus one stray row also spelled
 * "Ekounu" — see below). A single shared-name design would either miss
 * this pairing entirely or, worse, silently treat the stray "Ekounu" row
 * under Annie Grace as confirmed when it is actually an unresolved
 * anomaly (it doesn't match Annie Grace's own confirmed spelling).
 *
 * A bacenta candidate pair is CONFIRMED only when BOTH sides
 * independently match one of these exact (name, governor) tuples — this
 * is what correctly leaves an off-spelling row (like the stray "Ekounu"
 * under Annie Grace) at NEEDS_REVIEW instead of silently confirming it.
 */
export const KNOWN_CONFIRMED_BACENTA_IDENTITIES: { name: string; governorDisplayName: string }[] = [
  { name: 'Damas', governorDisplayName: 'Noella' },
  { name: 'Damas', governorDisplayName: 'Ps Samuel' },
  { name: 'Ekounu', governorDisplayName: 'Ruth' },
  { name: 'Ekounou', governorDisplayName: 'Annie Grace' },
];

function isKnownConfirmedIdentity(name: string, governorDisplayName: string): boolean {
  return KNOWN_CONFIRMED_BACENTA_IDENTITIES.some(
    (k) => k.name === name && k.governorDisplayName === governorDisplayName,
  );
}

/** Exact (Full Name + Governor + Bacenta) triple matches — the 10 pairs found in the Phase 0 report. */
export function detectExactDuplicates(
  records: ValidatedPersonRecord[],
): Map<string, DuplicateSignal> {
  const groups = new Map<string, ValidatedPersonRecord[]>();
  for (const r of records) {
    if (!r.fullNameNormalized || !r.bacentaGroupNormalized) continue;
    const key = `${r.fullNameNormalized}::${r.governorDisplayName}::${r.bacentaGroupNormalized}`;
    const arr = groups.get(key) ?? [];
    arr.push(r);
    groups.set(key, arr);
  }

  const signals = new Map<string, DuplicateSignal>();
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const keys = group.map(recordKey);
    for (const r of group) {
      signals.set(recordKey(r), {
        type: 'EXACT_NAME_GOVERNOR_BACENTA',
        withRecordKeys: keys.filter((k) => k !== recordKey(r)),
        confidence: 'HIGH',
        detail: `${group.length} records share the exact same Full Name, Governor, and Bacenta.`,
      });
    }
  }
  return signals;
}

/**
 * Shared phone numbers. Confidence is HIGH only when the full name ALSO
 * matches (a strong signal of the same person entered twice under two
 * governors) — LOW otherwise (most plausibly a shared household phone).
 * Confidence is a PRIORITY/SORT signal for the review queue, never an
 * auto-resolution shortcut — every match still lands as
 * DUPLICATE_CANDIDATE regardless of confidence tier.
 */
export function detectSharedPhones(records: ValidatedPersonRecord[]): Map<string, DuplicateSignal> {
  const groups = new Map<string, ValidatedPersonRecord[]>();
  for (const r of records) {
    if (!r.phoneNormalized) continue;
    const arr = groups.get(r.phoneNormalized) ?? [];
    arr.push(r);
    groups.set(r.phoneNormalized, arr);
  }

  const signals = new Map<string, DuplicateSignal>();
  for (const [phone, group] of groups.entries()) {
    if (group.length < 2) continue;
    const distinctNames = new Set(group.map((r) => r.fullNameNormalized));
    const distinctGovernors = new Set(group.map((r) => r.governorDisplayName));
    const highConfidence = distinctNames.size === 1 && distinctGovernors.size > 1;
    const keys = group.map(recordKey);
    for (const r of group) {
      signals.set(recordKey(r), {
        type: 'SHARED_PHONE',
        withRecordKeys: keys.filter((k) => k !== recordKey(r)),
        confidence: highConfidence ? 'HIGH' : 'LOW',
        detail: `Phone ${phone} is shared by ${group.length} records across ${distinctGovernors.size} governor unit(s).`,
      });
    }
  }
  return signals;
}

/**
 * Bacenta near-duplicate / same-name-different-governor detection. Uses
 * bacentaFuzzyKey purely as a SIMILARITY SIGNAL to group candidates for
 * human review — never as proof that two bacentas are the same or
 * different. The only pairs classified CONFIRMED are the two explicitly
 * pre-approved by the church owner; every other fuzzy-matched group is
 * NEEDS_REVIEW.
 */
export function detectBacentaCandidatePairs(records: ValidatedPersonRecord[]): BacentaCandidatePair[] {
  const distinctCombos = new Map<string, { name: string; governorDisplayName: string }>();
  for (const r of records) {
    if (!r.bacentaGroupNormalized) continue;
    const key = `${r.bacentaGroupNormalized}::${r.governorDisplayName}`;
    if (!distinctCombos.has(key)) {
      distinctCombos.set(key, { name: r.bacentaGroupNormalized, governorDisplayName: r.governorDisplayName });
    }
  }

  const fuzzyGroups = new Map<string, { name: string; governorDisplayName: string }[]>();
  for (const combo of distinctCombos.values()) {
    const fkey = bacentaFuzzyKey(combo.name);
    const arr = fuzzyGroups.get(fkey) ?? [];
    arr.push(combo);
    fuzzyGroups.set(fkey, arr);
  }

  const pairs: BacentaCandidatePair[] = [];
  for (const [fkey, combos] of fuzzyGroups.entries()) {
    if (combos.length < 2) continue;

    for (let i = 0; i < combos.length; i++) {
      for (let j = i + 1; j < combos.length; j++) {
        const a = combos[i];
        const b = combos[j];

        const isKnownConfirmed =
          isKnownConfirmedIdentity(a.name, a.governorDisplayName) &&
          isKnownConfirmedIdentity(b.name, b.governorDisplayName);

        pairs.push({
          bacentaA: { name: a.name, governorDisplayName: a.governorDisplayName },
          bacentaB: { name: b.name, governorDisplayName: b.governorDisplayName },
          normalizedKey: fkey,
          isKnownConfirmedDistinct: isKnownConfirmed,
          status: isKnownConfirmed ? 'CONFIRMED' : 'NEEDS_REVIEW',
        });
      }
    }
  }

  return pairs;
}
