import * as XLSX from 'xlsx';
import { RawPersonRecord } from './types';

export interface GovernorMapping {
  areaLabel: string;
  governorDisplayName: string;
  serviceLabel: string;
}

/**
 * Reads the "FULL GOVERNOR / UNIT SCOPE" table from the START HERE sheet
 * (header row located dynamically by searching for the literal header
 * "Governor / Unit" — never hardcoded to a row number, so this survives
 * the workbook being lightly re-arranged). This is the same authoritative
 * mapping used throughout the Phase 0 data dictionary.
 */
export function readGovernorMapping(workbook: XLSX.WorkBook): GovernorMapping[] {
  const sheet = workbook.Sheets['START HERE'];
  if (!sheet) throw new Error('START HERE sheet not found in workbook.');

  const rows: unknown[][] = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: null });

  const headerRowIndex = rows.findIndex(
    (row) => row[0] === 'Area' && row[1] === 'Governor / Unit' && row[2] === 'Service',
  );
  if (headerRowIndex === -1) {
    throw new Error('Could not locate the "Area / Governor / Unit / Service" header row in START HERE.');
  }

  const mapping: GovernorMapping[] = [];
  for (let i = headerRowIndex + 1; i < rows.length; i++) {
    const row = rows[i];
    const areaLabel = row[0];
    const governorDisplayName = row[1];
    const serviceLabel = row[2];
    if (!areaLabel && !governorDisplayName) break; // end of the mapping block
    if (typeof areaLabel === 'string' && typeof governorDisplayName === 'string' && typeof serviceLabel === 'string') {
      mapping.push({ areaLabel, governorDisplayName, serviceLabel });
    }
  }
  return mapping;
}

/**
 * Reads one governor worksheet's person rows. Column layout is fixed and
 * verified against the actual workbook (row 3 = headers, row 4+ = data;
 * columns 1-5 = Person ID / Full Name / Bacenta Group / Phone / First
 * Timer?) — confirmed directly against the source file, not assumed.
 *
 * A row is skipped only if it has neither a Person ID nor a Full Name —
 * this is the "ready row" template padding every governor tab carries
 * (per the Phase 0 data dictionary, §2), not a real person. Every row
 * that IS read carries its exact worksheet name + row number forward.
 */
export function readGovernorSheet(
  workbook: XLSX.WorkBook,
  mapping: GovernorMapping,
): RawPersonRecord[] {
  const sheet = workbook.Sheets[mapping.governorDisplayName];
  if (!sheet) {
    throw new Error(`Worksheet "${mapping.governorDisplayName}" not found (declared in START HERE mapping).`);
  }

  const rows: unknown[][] = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: null, raw: true });
  const records: RawPersonRecord[] = [];

  // Data starts at spreadsheet row 4, which is index 3 in the 0-indexed array.
  for (let i = 3; i < rows.length; i++) {
    const row = rows[i];
    if (!row) continue;
    const rowNumber = i + 1; // convert back to 1-indexed spreadsheet row number

    const stfCodeRaw = normalizeCell(row[0]);
    const fullNameRaw = normalizeCell(row[1]);
    const bacentaGroupRaw = normalizeCell(row[2]);
    const phoneRaw = normalizeCell(row[3]);
    const isFirstTimerRaw = normalizeCell(row[4]);

    const isReadyRowPadding = !stfCodeRaw && !fullNameRaw;
    if (isReadyRowPadding) continue;

    records.push({
      source: { worksheet: mapping.governorDisplayName, rowNumber },
      stfCodeRaw,
      fullNameRaw,
      bacentaGroupRaw,
      phoneRaw,
      isFirstTimerRaw,
      governorDisplayName: mapping.governorDisplayName,
      areaLabel: mapping.areaLabel,
      serviceLabel: mapping.serviceLabel,
    });
  }

  return records;
}

function normalizeCell(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const str = String(value).trim();
  return str.length === 0 ? null : str;
}

/**
 * Full ingest: every governor worksheet declared in START HERE, in
 * declaration order. Throws (does not silently skip) if a declared
 * worksheet is missing — a missing worksheet is a workbook-integrity
 * problem the operator needs to know about, not something to paper over.
 */
export function ingestAllGovernorSheets(workbook: XLSX.WorkBook): {
  mapping: GovernorMapping[];
  records: RawPersonRecord[];
} {
  const mapping = readGovernorMapping(workbook);
  const records = mapping.flatMap((m) => readGovernorSheet(workbook, m));
  return { mapping, records };
}
