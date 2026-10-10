import { detectExactDuplicates, detectSharedPhones, detectBacentaCandidatePairs } from '../detect';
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

describe('detectExactDuplicates', () => {
  it('flags two records sharing full name + governor + bacenta', () => {
    const a = rec({ source: { worksheet: 'Ps Marcel', rowNumber: 4 }, fullNameRaw: 'Diana', bacentaGroupRaw: 'Camp Sonel', governorDisplayName: 'Ps Marcel' });
    const b = rec({ source: { worksheet: 'Ps Marcel', rowNumber: 9 }, fullNameRaw: 'Diana', bacentaGroupRaw: 'Camp Sonel', governorDisplayName: 'Ps Marcel' });
    const signals = detectExactDuplicates([a, b]);
    expect(signals.size).toBe(2);
    expect(signals.get('Ps Marcel:4')?.confidence).toBe('HIGH');
  });

  it('does not flag two people with the same name in different bacentas', () => {
    const a = rec({ source: { worksheet: 'Ps Marcel', rowNumber: 4 }, fullNameRaw: 'Diana', bacentaGroupRaw: 'Camp Sonel' });
    const b = rec({ source: { worksheet: 'Ps Marcel', rowNumber: 9 }, fullNameRaw: 'Diana', bacentaGroupRaw: 'Other Bacenta' });
    expect(detectExactDuplicates([a, b]).size).toBe(0);
  });
});

describe('detectSharedPhones', () => {
  it('marks HIGH confidence when same name + different governor share a phone (the John Tabe pattern)', () => {
    const a = rec({ source: { worksheet: 'Ps Mercedes', rowNumber: 10 }, fullNameRaw: 'John Tabe', governorDisplayName: 'Ps Mercedes', phoneRaw: '677128130' });
    const b = rec({ source: { worksheet: 'Bongeh', rowNumber: 20 }, fullNameRaw: 'John Tabe', governorDisplayName: 'Bongeh', phoneRaw: '677128130' });
    const signals = detectSharedPhones([a, b]);
    expect(signals.get('Ps Mercedes:10')?.confidence).toBe('HIGH');
  });

  it('marks LOW confidence when different names share a phone (plausible shared household phone)', () => {
    const a = rec({ source: { worksheet: 'Vera', rowNumber: 1 }, fullNameRaw: 'Person A', phoneRaw: '650582463' });
    const b = rec({ source: { worksheet: 'Vera', rowNumber: 2 }, fullNameRaw: 'Person B', phoneRaw: '650582463' });
    const signals = detectSharedPhones([a, b]);
    expect(signals.get('Vera:1')?.confidence).toBe('LOW');
  });

  it('never auto-resolves — every match becomes a DUPLICATE_CANDIDATE signal regardless of confidence tier', () => {
    const a = rec({ source: { worksheet: 'Vera', rowNumber: 1 }, phoneRaw: '650582463' });
    const b = rec({ source: { worksheet: 'Vera', rowNumber: 2 }, phoneRaw: '650582463' });
    const signals = detectSharedPhones([a, b]);
    expect(signals.size).toBe(2);
  });
});

describe('detectBacentaCandidatePairs — Damas/Ekounu(ou) regression fixtures', () => {
  it('classifies Damas (Noella) vs Damas (Ps Samuel) as CONFIRMED, never NEEDS_REVIEW', () => {
    const a = rec({ governorDisplayName: 'Noella', bacentaGroupRaw: 'Damas' });
    const b = rec({ governorDisplayName: 'Ps Samuel', bacentaGroupRaw: 'Damas' });
    const pairs = detectBacentaCandidatePairs([a, b]);
    expect(pairs).toHaveLength(1);
    expect(pairs[0].status).toBe('CONFIRMED');
    expect(pairs[0].isKnownConfirmedDistinct).toBe(true);
  });

  it('"Ekounu" (Ruth) and "Ekounou" (Annie Grace) never even form a candidate pair — they are spelled differently enough that no near-duplicate signal is raised, which is correct: there is no real collision risk between the two confirmed spellings', () => {
    const a = rec({ governorDisplayName: 'Ruth', bacentaGroupRaw: 'Ekounu' });
    const b = rec({ governorDisplayName: 'Annie Grace', bacentaGroupRaw: 'Ekounou' });
    const pairs = detectBacentaCandidatePairs([a, b]);
    expect(pairs).toHaveLength(0);
  });

  it('does NOT confirm a stray "Ekounu"-spelled row under Annie Grace, whose own confirmed spelling is "Ekounou" — this is a real anomaly found in the source data and must stay NEEDS_REVIEW', () => {
    const ruthRecord = rec({ governorDisplayName: 'Ruth', bacentaGroupRaw: 'Ekounu' });
    const strayAnnieGraceRecord = rec({ governorDisplayName: 'Annie Grace', bacentaGroupRaw: 'Ekounu' });
    const pairs = detectBacentaCandidatePairs([ruthRecord, strayAnnieGraceRecord]);
    expect(pairs[0].status).toBe('NEEDS_REVIEW');
    expect(pairs[0].isKnownConfirmedDistinct).toBe(false);
  });

  it('does NOT auto-confirm a coincidental same-name-different-governor pair that is not Damas/Ekounou', () => {
    const a = rec({ governorDisplayName: 'Some Governor', bacentaGroupRaw: 'Grace Chapel' });
    const b = rec({ governorDisplayName: 'Other Governor', bacentaGroupRaw: 'Grace Chapel' });
    const pairs = detectBacentaCandidatePairs([a, b]);
    expect(pairs[0].status).toBe('NEEDS_REVIEW');
    expect(pairs[0].isKnownConfirmedDistinct).toBe(false);
  });

  it('flags a punctuation/case near-duplicate under the SAME governor as NEEDS_REVIEW (the "Bless Bacenta" vs "Bless bacenta" pattern)', () => {
    const a = rec({ governorDisplayName: 'Clifford', bacentaGroupRaw: 'Bless Bacenta' });
    const b = rec({ governorDisplayName: 'Clifford', bacentaGroupRaw: 'Bless bacenta' });
    const pairs = detectBacentaCandidatePairs([a, b]);
    expect(pairs[0].status).toBe('NEEDS_REVIEW');
  });

  it('catches a slash-vs-no-separator variant too (the real "Tropicana / Wolfie" vs "Tropicana Wolfie" pattern)', () => {
    const a = rec({ governorDisplayName: 'Esther', bacentaGroupRaw: 'Tropicana / Wolfie' });
    const b = rec({ governorDisplayName: 'Esther', bacentaGroupRaw: 'Tropicana Wolfie' });
    const pairs = detectBacentaCandidatePairs([a, b]);
    expect(pairs).toHaveLength(1);
    expect(pairs[0].status).toBe('NEEDS_REVIEW');
  });

  it('does NOT flag "Damas 1" and "Damas 2" as near-duplicates of each other or of bare "Damas" — digits are meaningful (the real Noella sub-grouping pattern)', () => {
    const bare = rec({ governorDisplayName: 'Noella', bacentaGroupRaw: 'Damas' });
    const one = rec({ governorDisplayName: 'Noella', bacentaGroupRaw: 'Damas 1' });
    const two = rec({ governorDisplayName: 'Noella', bacentaGroupRaw: 'Damas 2' });
    const pairs = detectBacentaCandidatePairs([bare, one, two]);
    expect(pairs).toHaveLength(0);
  });

  it('does not flag two genuinely different bacenta names at all', () => {
    const a = rec({ governorDisplayName: 'Vera', bacentaGroupRaw: 'Abenga' });
    const b = rec({ governorDisplayName: 'Vera', bacentaGroupRaw: 'Marché Mendong' });
    expect(detectBacentaCandidatePairs([a, b])).toHaveLength(0);
  });
});
