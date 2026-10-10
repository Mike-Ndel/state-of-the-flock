import * as XLSX from 'xlsx';
import { readGovernorMapping, readGovernorSheet } from '../ingest';

function buildSyntheticWorkbook(): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();

  const startHereRows: unknown[][] = [
    ['STATE OF THE FLOCK YDE'],
    [],
    ['HOW TO USE IT'],
    [],
    ['FULL GOVERNOR / UNIT SCOPE'],
    ['Area', 'Governor / Unit', 'Service'],
    ['Area 1', 'Test Governor', 'JES'],
  ];
  const startHereSheet = XLSX.utils.aoa_to_sheet(startHereRows);
  XLSX.utils.book_append_sheet(wb, startHereSheet, 'START HERE');

  const governorRows: unknown[][] = [
    ['TEST GOVERNOR — ATTENDANCE ROSTER'],
    ['Area', 'Area 1', 'Service', 'JES'],
    ['Person ID', 'Full Name', 'Bacenta Group', 'Phone', 'First Timer?'],
    ['STF-00001', 'Real Person One', 'Camp Sonel', '650582463', null],
    ['STF-00002', 'Real Person Two', 'Camp Sonel', null, 'First Timer'],
    [null, null, null, null, null],
    [null, null, null, null, null],
  ];
  const governorSheet = XLSX.utils.aoa_to_sheet(governorRows);
  XLSX.utils.book_append_sheet(wb, governorSheet, 'Test Governor');

  return wb;
}

describe('readGovernorMapping', () => {
  it('reads the Area/Governor/Service mapping by locating the real header row, not a hardcoded row number', () => {
    const wb = buildSyntheticWorkbook();
    const mapping = readGovernorMapping(wb);
    expect(mapping).toEqual([{ areaLabel: 'Area 1', governorDisplayName: 'Test Governor', serviceLabel: 'JES' }]);
  });

  it('throws if the START HERE sheet is missing entirely, rather than silently returning an empty mapping', () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['x']]), 'Some Other Sheet');
    expect(() => readGovernorMapping(wb)).toThrow('START HERE sheet not found');
  });
});

describe('readGovernorSheet', () => {
  it('reads real person rows and preserves exact worksheet + row number provenance', () => {
    const wb = buildSyntheticWorkbook();
    const mapping = readGovernorMapping(wb);
    const records = readGovernorSheet(wb, mapping[0]);

    expect(records).toHaveLength(2);
    expect(records[0]).toMatchObject({
      source: { worksheet: 'Test Governor', rowNumber: 4 },
      stfCodeRaw: 'STF-00001',
      fullNameRaw: 'Real Person One',
      bacentaGroupRaw: 'Camp Sonel',
      phoneRaw: '650582463',
    });
    expect(records[1]).toMatchObject({
      source: { worksheet: 'Test Governor', rowNumber: 5 },
      isFirstTimerRaw: 'First Timer',
    });
  });

  it('skips "ready row" padding (no Person ID AND no Full Name) without counting it as a real person', () => {
    const wb = buildSyntheticWorkbook();
    const mapping = readGovernorMapping(wb);
    const records = readGovernorSheet(wb, mapping[0]);
    expect(records).toHaveLength(2);
  });

  it('throws if a worksheet declared in START HERE does not actually exist in the workbook', () => {
    const wb = buildSyntheticWorkbook();
    const fakeMapping = { areaLabel: 'Area 1', governorDisplayName: 'Nonexistent Governor', serviceLabel: 'JES' };
    expect(() => readGovernorSheet(wb, fakeMapping)).toThrow('not found');
  });
});
