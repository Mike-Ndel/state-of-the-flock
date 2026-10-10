import { validateRecord } from '../validate';
import { normalizeRecord } from '../normalize';
import { RawPersonRecord } from '../types';

function normalized(overrides: Partial<RawPersonRecord> = {}) {
  return normalizeRecord({
    source: { worksheet: 'Vera', rowNumber: 100 },
    stfCodeRaw: 'STF-01234',
    fullNameRaw: 'Test Person',
    bacentaGroupRaw: 'Marché TKC',
    phoneRaw: null,
    isFirstTimerRaw: null,
    governorDisplayName: 'Vera',
    areaLabel: 'Area 2',
    serviceLabel: 'EXPERIENCE',
    ...overrides,
  });
}

describe('validateRecord', () => {
  it('flags no issues for a clean, valid record', () => {
    const result = validateRecord(normalized());
    expect(result.issues).toHaveLength(0);
  });

  it('flags REF_ERROR_ROW for a literal #REF! Person ID', () => {
    const result = validateRecord(normalized({ stfCodeRaw: '#REF!' }));
    expect(result.issues.map((i) => i.code)).toContain('REF_ERROR_ROW');
  });

  it('flags LITERAL_NULL_STF_CODE for the literal string "null"', () => {
    const result = validateRecord(normalized({ stfCodeRaw: 'null' }));
    expect(result.issues.map((i) => i.code)).toContain('LITERAL_NULL_STF_CODE');
  });

  it('flags MISSING_STF_CODE when the cell is genuinely blank', () => {
    const result = validateRecord(normalized({ stfCodeRaw: null }));
    expect(result.issues.map((i) => i.code)).toContain('MISSING_STF_CODE');
  });

  it('flags INVALID_STF_CODE_FORMAT for a malformed but non-blank ID', () => {
    const result = validateRecord(normalized({ stfCodeRaw: 'STF-123' }));
    expect(result.issues.map((i) => i.code)).toContain('INVALID_STF_CODE_FORMAT');
  });

  it('flags MISSING_FULL_NAME when the name is blank', () => {
    const result = validateRecord(normalized({ fullNameRaw: null }));
    expect(result.issues.map((i) => i.code)).toContain('MISSING_FULL_NAME');
  });

  it('can flag multiple issues on the same record', () => {
    const result = validateRecord(normalized({ stfCodeRaw: null, fullNameRaw: null }));
    expect(result.issues.map((i) => i.code).sort()).toEqual(['MISSING_FULL_NAME', 'MISSING_STF_CODE']);
  });
});
