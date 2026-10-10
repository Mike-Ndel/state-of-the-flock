import { generateApprovedIds } from '../id-generation';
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

function sixNullRecords(maxExistingSuffix = 4145) {
  const validOne = rec({ stfCodeRaw: `STF-${String(maxExistingSuffix).padStart(5, '0')}` });
  const nulls = Array.from({ length: 6 }, (_, i) =>
    rec({
      source: { worksheet: 'Vera', rowNumber: 100 + i },
      stfCodeRaw: 'null',
      fullNameRaw: `Princewill ${i}`,
      bacentaGroupRaw: 'Marché TKC',
      governorDisplayName: 'Vera',
    }),
  );
  return [validOne, ...nulls];
}

describe('generateApprovedIds', () => {
  it('generates exactly STF-04146 through STF-04151 when there are exactly 6 null-ID records and max existing is 04145 (the approved plan)', () => {
    const result = generateApprovedIds(sixNullRecords(4145));
    expect(result.discrepancy).toBeNull();
    expect(result.entries.map((e) => e.generatedCode)).toEqual([
      'STF-04146',
      'STF-04147',
      'STF-04148',
      'STF-04149',
      'STF-04150',
      'STF-04151',
    ]);
  });

  it('preserves worksheet/row/original-value traceability for every generated ID', () => {
    const result = generateApprovedIds(sixNullRecords());
    expect(result.entries[0]).toMatchObject({
      sourceWorksheet: 'Vera',
      sourceBacentaGroup: 'Marché TKC',
      originalIdValue: 'null',
    });
  });

  it('flags a discrepancy and generates NOTHING if there are more than 6 null-ID records', () => {
    const records = sixNullRecords();
    records.push(
      rec({ source: { worksheet: 'Esther', rowNumber: 5 }, stfCodeRaw: 'null', governorDisplayName: 'Esther' }),
    );
    const result = generateApprovedIds(records);
    expect(result.discrepancy).toContain('Expected exactly 6');
    expect(result.entries).toHaveLength(0);
  });

  it('flags a discrepancy and generates NOTHING if there are fewer than 6 null-ID records', () => {
    const records = sixNullRecords().slice(0, 4);
    const result = generateApprovedIds(records);
    expect(result.discrepancy).toContain('Expected exactly 6');
    expect(result.entries).toHaveLength(0);
  });

  it('starts from a different base and flags a discrepancy if the workbook maximum has changed since approval', () => {
    const result = generateApprovedIds(sixNullRecords(5000));
    expect(result.discrepancy).toContain('workbook has changed since the Phase 0 reconciliation was approved');
    expect(result.entries[0].generatedCode).toBe('STF-05001');
  });

  it('is deterministic — sorted by worksheet then row number, so re-running against an unchanged workbook assigns the same codes', () => {
    const shuffled = sixNullRecords(4145);
    const validOne = shuffled[0];
    const nulls = shuffled.slice(1).reverse();
    const result1 = generateApprovedIds([validOne, ...nulls]);
    const result2 = generateApprovedIds(shuffled);
    expect(result1.entries.map((e) => e.personRecordKey)).toEqual(result2.entries.map((e) => e.personRecordKey));
  });
});
