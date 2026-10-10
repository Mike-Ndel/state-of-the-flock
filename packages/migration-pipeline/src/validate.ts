import { NormalizedPersonRecord, ValidatedPersonRecord, ValidationIssue } from './types';

const STF_CODE_PATTERN = /^STF-\d{5}$/;

export function validateRecord(record: NormalizedPersonRecord): ValidatedPersonRecord {
  const issues: ValidationIssue[] = [];

  const code = record.stfCodeRaw;

  if (code === '#REF!') {
    issues.push({
      code: 'REF_ERROR_ROW',
      detail: 'Person ID cell contains a #REF! formula error — this row is corrupted source data, not a real person.',
    });
  } else if (code === null) {
    issues.push({ code: 'MISSING_STF_CODE', detail: 'No Person ID present in this row.' });
  } else if (code.toLowerCase() === 'null') {
    issues.push({
      code: 'LITERAL_NULL_STF_CODE',
      detail: 'Person ID cell contains the literal text "null" rather than a real ID or a real blank.',
    });
  } else if (!STF_CODE_PATTERN.test(code)) {
    issues.push({
      code: 'INVALID_STF_CODE_FORMAT',
      detail: `Person ID "${code}" does not match the STF-##### format.`,
    });
  }

  if (!record.fullNameNormalized) {
    issues.push({ code: 'MISSING_FULL_NAME', detail: 'Full Name is blank.' });
  }

  return { ...record, issues };
}

export function validateAll(records: NormalizedPersonRecord[]): ValidatedPersonRecord[] {
  return records.map(validateRecord);
}
