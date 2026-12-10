import { isImportEligible } from './eligibility';

describe('isImportEligible — the core "never import unreviewed" guarantee', () => {
  it('MIGRATION_READY with no resolution is eligible', () => {
    expect(isImportEligible({ status: 'MIGRATION_READY', resolution: null })).toBe(true);
  });

  it('CONFIRMED with no resolution is eligible (e.g. Damas, the 6 generated IDs)', () => {
    expect(isImportEligible({ status: 'CONFIRMED', resolution: null })).toBe(true);
  });

  it('NEEDS_REVIEW with no resolution is NOT eligible — this is the "prevent unreviewed import" case', () => {
    expect(isImportEligible({ status: 'NEEDS_REVIEW', resolution: null })).toBe(false);
  });

  it('DUPLICATE_CANDIDATE with no resolution is NOT eligible', () => {
    expect(isImportEligible({ status: 'DUPLICATE_CANDIDATE', resolution: null })).toBe(false);
  });

  it('DATA_CONFLICT with no resolution is NOT eligible', () => {
    expect(isImportEligible({ status: 'DATA_CONFLICT', resolution: null })).toBe(false);
  });

  it('UNRESOLVED (#REF! rows) with no resolution is NOT eligible, and never becomes eligible without an explicit human resolution', () => {
    expect(isImportEligible({ status: 'UNRESOLVED', resolution: null })).toBe(false);
  });

  it('a NEEDS_REVIEW item explicitly APPROVEd by a human becomes eligible', () => {
    expect(isImportEligible({ status: 'NEEDS_REVIEW', resolution: 'APPROVE' })).toBe(true);
  });

  it('a DUPLICATE_CANDIDATE explicitly KEEP_SEPARATEd (both sides are real, distinct people) becomes eligible', () => {
    expect(isImportEligible({ status: 'DUPLICATE_CANDIDATE', resolution: 'KEEP_SEPARATE' })).toBe(true);
  });

  it('a MIGRATION_READY item explicitly REJECTed by a human is NOT eligible, even though the pipeline said it was fine', () => {
    expect(isImportEligible({ status: 'MIGRATION_READY', resolution: 'REJECT' })).toBe(false);
  });

  it('a DUPLICATE_CANDIDATE explicitly MERGEd into another record is NOT eligible on its own (it does not import as a separate person)', () => {
    expect(isImportEligible({ status: 'DUPLICATE_CANDIDATE', resolution: 'MERGE' })).toBe(false);
  });

  it('a persisted MERGE:<recordKey> resolution is NOT eligible, even if the source status was MIGRATION_READY', () => {
    expect(isImportEligible({ status: 'MIGRATION_READY', resolution: 'MERGE:Governor A:12' })).toBe(false);
  });

  it('a canonical merge target is evaluated independently and still requires an eligible status or explicit approval', () => {
    expect(isImportEligible({ status: 'NEEDS_REVIEW', resolution: null })).toBe(false);
    expect(isImportEligible({ status: 'NEEDS_REVIEW', resolution: 'APPROVE' })).toBe(true);
  });

  it('a canonical target that is MIGRATION_READY remains eligible while its merged source is excluded', () => {
    expect(isImportEligible({ status: 'MIGRATION_READY', resolution: null })).toBe(true);
    expect(isImportEligible({ status: 'MIGRATION_READY', resolution: 'MERGE:Governor A:12' })).toBe(false);
  });

  it('unknown resolution values fail closed', () => {
    expect(isImportEligible({ status: 'MIGRATION_READY', resolution: 'MERGED_TO:abc' })).toBe(false);
  });

  it('REJECT always wins even if paired with a normally-eligible status (defense in depth against a bad resolution combination)', () => {
    expect(isImportEligible({ status: 'CONFIRMED', resolution: 'REJECT' })).toBe(false);
  });
});
