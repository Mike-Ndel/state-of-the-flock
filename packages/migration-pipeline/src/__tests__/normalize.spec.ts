import { normalizeRecord, bacentaFuzzyKey } from '../normalize';
import { RawPersonRecord } from '../types';

function fixture(overrides: Partial<RawPersonRecord> = {}): RawPersonRecord {
  return {
    source: { worksheet: 'Ps Marcel', rowNumber: 4 },
    stfCodeRaw: 'STF-03893',
    fullNameRaw: '  Brighter  ',
    bacentaGroupRaw: '  Camp Sonel ',
    phoneRaw: '650-582-463',
    isFirstTimerRaw: null,
    governorDisplayName: 'Ps Marcel',
    areaLabel: 'Area 1',
    serviceLabel: 'JES',
    ...overrides,
  };
}

describe('normalizeRecord — formatting only, never reinterpretation', () => {
  it('trims whitespace from name and bacenta without changing the words themselves', () => {
    const result = normalizeRecord(fixture());
    expect(result.fullNameNormalized).toBe('Brighter');
    expect(result.bacentaGroupNormalized).toBe('Camp Sonel');
  });

  it('strips non-digit characters from phone, preserving the digits exactly', () => {
    const result = normalizeRecord(fixture({ phoneRaw: '650-582-463' }));
    expect(result.phoneNormalized).toBe('650582463');
  });

  it('never touches stfCodeRaw — ID generation/validation is a separate, gated stage', () => {
    const result = normalizeRecord(fixture({ stfCodeRaw: 'null' }));
    expect(result.stfCodeRaw).toBe('null');
  });

  it('produces null (not empty string) for blank fields', () => {
    const result = normalizeRecord(fixture({ fullNameRaw: null, phoneRaw: null }));
    expect(result.fullNameNormalized).toBeNull();
    expect(result.phoneNormalized).toBeNull();
  });
});

describe('bacentaFuzzyKey — similarity signal only, documented as non-authoritative', () => {
  it('treats "/" and "~" as equivalent separators', () => {
    expect(bacentaFuzzyKey('Abenga / Vera')).toBe(bacentaFuzzyKey('Abenga~ Vera'));
  });

  it('is case-insensitive', () => {
    expect(bacentaFuzzyKey('Bless Bacenta')).toBe(bacentaFuzzyKey('Bless bacenta'));
  });

  it('catches slash-vs-no-separator variants (real "Tropicana / Wolfie" vs "Tropicana Wolfie" pattern)', () => {
    expect(bacentaFuzzyKey('Tropicana / Wolfie')).toBe(bacentaFuzzyKey('Tropicana Wolfie'));
  });

  it('preserves digits, so "Damas 1" and "Damas 2" remain distinct keys', () => {
    expect(bacentaFuzzyKey('Damas 1')).not.toBe(bacentaFuzzyKey('Damas 2'));
    expect(bacentaFuzzyKey('Damas 1')).not.toBe(bacentaFuzzyKey('Damas'));
  });
});
