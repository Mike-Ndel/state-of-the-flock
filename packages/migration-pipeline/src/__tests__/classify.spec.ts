import { classifyAll } from '../classify';
import { normalizeRecord } from '../normalize';
import { validateRecord } from '../validate';
import { RawPersonRecord } from '../types';

function rec(overrides: Partial<RawPersonRecord>) {
  return validateRecord(
    normalizeRecord({
      source: { worksheet: 'X', rowNumber: 1 },
      stfCodeRaw: 'STF-00001',
      fullNameRaw: 'Person',
      bacentaGroupRaw: 'Bacenta',
      phoneRaw: null,
      isFirstTimerRaw: null,
      governorDisplayName: 'Governor',
      areaLabel: 'Area 1',
      serviceLabel: 'EXPERIENCE',
      ...overrides,
    }),
  );
}

describe('classifyAll — end-to-end priority and the never-import-ambiguous guarantee', () => {
  it('classifies a clean record as MIGRATION_READY', () => {
    const { records } = classifyAll([rec({ source: { worksheet: 'V', rowNumber: 1 } })]);
    expect(records[0].status).toBe('MIGRATION_READY');
  });

  it('#REF! rows are UNRESOLVED even if every other field looks fine', () => {
    const { records } = classifyAll([rec({ source: { worksheet: 'V', rowNumber: 1 }, stfCodeRaw: '#REF!' })]);
    expect(records[0].status).toBe('UNRESOLVED');
  });

  it('Damas (Noella) and Damas (Ps Samuel) members are MIGRATION_READY, never NEEDS_REVIEW — the core regression guarantee', () => {
    const noellaPerson = rec({
      source: { worksheet: 'Noella', rowNumber: 10 },
      governorDisplayName: 'Noella',
      bacentaGroupRaw: 'Damas',
      fullNameRaw: 'Person One',
    });
    const samuelPerson = rec({
      source: { worksheet: 'Ps Samuel', rowNumber: 20 },
      governorDisplayName: 'Ps Samuel',
      bacentaGroupRaw: 'Damas',
      fullNameRaw: 'Person Two',
    });
    const { records } = classifyAll([noellaPerson, samuelPerson]);
    expect(records.map((r) => r.status)).toEqual(['MIGRATION_READY', 'MIGRATION_READY']);
  });

  it('Ekounu (Ruth) and Ekounou (Annie Grace) members are both MIGRATION_READY without ever being equated', () => {
    const ruthPerson = rec({ source: { worksheet: 'Ruth', rowNumber: 5 }, governorDisplayName: 'Ruth', bacentaGroupRaw: 'Ekounu' });
    const agPerson = rec({ source: { worksheet: 'Annie Grace', rowNumber: 5 }, governorDisplayName: 'Annie Grace', bacentaGroupRaw: 'Ekounou' });
    const { records } = classifyAll([ruthPerson, agPerson]);
    expect(records.map((r) => r.status)).toEqual(['MIGRATION_READY', 'MIGRATION_READY']);
  });

  it('a coincidental same-name-different-governor bacenta (NOT Damas/Ekounou) blocks its members at NEEDS_REVIEW', () => {
    const a = rec({ source: { worksheet: 'GovA', rowNumber: 1 }, governorDisplayName: 'GovA', bacentaGroupRaw: 'Grace Chapel' });
    const b = rec({ source: { worksheet: 'GovB', rowNumber: 1 }, governorDisplayName: 'GovB', bacentaGroupRaw: 'Grace Chapel' });
    const { records } = classifyAll([a, b]);
    expect(records.every((r) => r.status === 'NEEDS_REVIEW')).toBe(true);
  });

  it('exact-duplicate people are DUPLICATE_CANDIDATE, not silently merged', () => {
    const a = rec({ source: { worksheet: 'Ps Marcel', rowNumber: 4 }, fullNameRaw: 'Diana', bacentaGroupRaw: 'Camp Sonel', governorDisplayName: 'Ps Marcel' });
    const b = rec({ source: { worksheet: 'Ps Marcel', rowNumber: 9 }, fullNameRaw: 'Diana', bacentaGroupRaw: 'Camp Sonel', governorDisplayName: 'Ps Marcel' });
    const { records } = classifyAll([a, b]);
    expect(records.every((r) => r.status === 'DUPLICATE_CANDIDATE')).toBe(true);
  });

  it('the approved 6 null-ID records become CONFIRMED with a generated code attached', () => {
    const validOne = rec({ source: { worksheet: 'A', rowNumber: 1 }, stfCodeRaw: 'STF-04145' });
    const nulls = Array.from({ length: 6 }, (_, i) =>
      rec({
        source: { worksheet: 'Vera', rowNumber: 100 + i },
        stfCodeRaw: 'null',
        governorDisplayName: 'Vera',
        bacentaGroupRaw: 'Marché TKC',
      }),
    );
    const { records } = classifyAll([validOne, ...nulls]);
    const generated = records.filter((r) => r.stfCodeRaw === 'null');
    expect(generated.every((r) => r.status === 'CONFIRMED')).toBe(true);
    expect(generated.map((r) => r.generatedStfCode).sort()).toEqual([
      'STF-04146', 'STF-04147', 'STF-04148', 'STF-04149', 'STF-04150', 'STF-04151',
    ]);
  });

  it('a 7th "null" record (unexpected) sends ALL null-ID records to NEEDS_REVIEW rather than guessing which 6 are the approved ones', () => {
    const nulls = Array.from({ length: 7 }, (_, i) =>
      rec({ source: { worksheet: 'Vera', rowNumber: 100 + i }, stfCodeRaw: 'null', governorDisplayName: 'Vera' }),
    );
    const { records } = classifyAll(nulls);
    expect(records.every((r) => r.status === 'NEEDS_REVIEW')).toBe(true);
    expect(records.every((r) => r.generatedStfCode === undefined)).toBe(true);
  });

  it('NEEDS_REVIEW/DUPLICATE_CANDIDATE/UNRESOLVED are never silently reclassified as MIGRATION_READY or CONFIRMED', () => {
    const records = [
      rec({ source: { worksheet: 'A', rowNumber: 1 }, stfCodeRaw: '#REF!' }),
      rec({ source: { worksheet: 'A', rowNumber: 2 }, fullNameRaw: null }),
    ];
    const { records: classified } = classifyAll(records);
    const readyOrConfirmed = classified.filter((r) => r.status === 'MIGRATION_READY' || r.status === 'CONFIRMED');
    expect(readyOrConfirmed).toHaveLength(0);
  });
});
