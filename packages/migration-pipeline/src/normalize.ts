import { NormalizedPersonRecord, RawPersonRecord } from './types';

/**
 * Formatting-only transformations. This stage NEVER:
 *  - merges or drops a record
 *  - reinterprets an ambiguous name/phone as something else
 *  - assigns a missing Person ID (that is the ID-generation stage, gated
 *    on the approved 6-record list only — see id-generation.ts)
 *  - "fixes" a bacenta name to match another one
 *
 * It only trims whitespace and strips non-digit characters from phone
 * numbers so that duplicate-phone detection isn't defeated by cosmetic
 * formatting differences (spaces, dashes) — the underlying phone VALUE
 * is not changed in meaning, just its representation.
 */
export function normalizeRecord(raw: RawPersonRecord): NormalizedPersonRecord {
  return {
    ...raw,
    fullNameNormalized: raw.fullNameRaw ? raw.fullNameRaw.replace(/\s+/g, ' ').trim() : null,
    phoneNormalized: raw.phoneRaw ? raw.phoneRaw.replace(/[^\d]/g, '') || null : null,
    bacentaGroupNormalized: raw.bacentaGroupRaw ? raw.bacentaGroupRaw.replace(/\s+/g, ' ').trim() : null,
  };
}

export function normalizeAll(records: RawPersonRecord[]): NormalizedPersonRecord[] {
  return records.map(normalizeRecord);
}

/**
 * A separate, clearly-labeled key used ONLY for bacenta near-duplicate
 * DETECTION (stage 4) — never for automatic merging. Lowercases and
 * strips whitespace and separator punctuation ("/", "~", and similar)
 * entirely, so "Tropicana / Wolfie", "Tropicana~Wolfie", and "Tropicana
 * Wolfie" (no separator at all) all collapse to the same key — this is
 * the actual range of variation observed in the source data (see the
 * Phase 0 report §7.3 and the live re-verification during pipeline
 * build), not just "/" vs "~". Digits are preserved (so "Damas 1" and
 * "Damas 2" remain distinct — those are not spelling variants). This key
 * is a similarity signal, not proof of identity; classify.ts must never
 * promote a match on this key alone to CONFIRMED.
 */
export function bacentaFuzzyKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/[/~]/g, '') // separators are stripped, not just unified
    .replace(/[^a-z0-9]/g, '') // whitespace, apostrophes, punctuation stripped
    .trim();
}
