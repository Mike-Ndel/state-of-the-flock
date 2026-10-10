/**
 * Shared types for the STF Excel migration pipeline.
 *
 * These are the same six MigrationStatus values approved in the Phase 0
 * reconciliation report and encoded in the Prisma schema's
 * `MigrationStatus` enum — this file is the pure-TypeScript mirror used
 * by the pipeline stages, which run independently of Prisma/Postgres so
 * they can be unit-tested without a database.
 */
export type MigrationStatus =
  | 'MIGRATION_READY'
  | 'CONFIRMED'
  | 'NEEDS_REVIEW'
  | 'DUPLICATE_CANDIDATE'
  | 'DATA_CONFLICT'
  | 'UNRESOLVED';

export interface SourceRef {
  worksheet: string;
  rowNumber: number;
}

/** A person record as read directly off a Governor/Unit worksheet, before any interpretation. */
export interface RawPersonRecord {
  source: SourceRef;
  stfCodeRaw: string | null; // literal cell value — may be "STF-#####", "null" (string), or blank
  fullNameRaw: string | null;
  bacentaGroupRaw: string | null;
  phoneRaw: string | null;
  isFirstTimerRaw: string | null;
  governorDisplayName: string; // the worksheet name itself
  areaLabel: string; // from START HERE mapping
  serviceLabel: string; // from START HERE mapping
}

/** After NORMALIZE: formatting-only changes (trim, phone digit-cleanup) — no interpretation. */
export interface NormalizedPersonRecord extends RawPersonRecord {
  fullNameNormalized: string | null;
  phoneNormalized: string | null;
  bacentaGroupNormalized: string | null;
}

export interface ValidationIssue {
  code:
    | 'INVALID_STF_CODE_FORMAT'
    | 'MISSING_STF_CODE'
    | 'LITERAL_NULL_STF_CODE'
    | 'MISSING_FULL_NAME'
    | 'REF_ERROR_ROW';
  detail: string;
}

export interface ValidatedPersonRecord extends NormalizedPersonRecord {
  issues: ValidationIssue[];
}

export type DuplicateSignalType =
  | 'EXACT_NAME_GOVERNOR_BACENTA'
  | 'SHARED_PHONE';

export interface DuplicateSignal {
  type: DuplicateSignalType;
  withRecordKeys: string[]; // recordKey values of the other record(s) in the group
  confidence: 'HIGH' | 'LOW';
  detail: string;
}

export interface BacentaCandidatePair {
  bacentaA: { name: string; governorDisplayName: string };
  bacentaB: { name: string; governorDisplayName: string };
  normalizedKey: string;
  isKnownConfirmedDistinct: boolean; // true for Damas, Ekounou — pre-resolved, never re-flagged
  status: 'CONFIRMED' | 'NEEDS_REVIEW';
}

export interface ClassifiedPersonRecord extends ValidatedPersonRecord {
  recordKey: string; // stable key: worksheet + rowNumber
  status: MigrationStatus;
  statusReasons: string[];
  duplicateSignals: DuplicateSignal[];
  generatedStfCode?: string; // set only for the 6 approved ID-generation cases
}

export interface IdGenerationLogEntry {
  personRecordKey: string;
  generatedCode: string;
  sourceWorksheet: string;
  sourceBacentaGroup: string;
  sourceRowReference: string;
  originalIdValue: string;
}

export interface MigrationBatchReport {
  generatedAt: string;
  sourceFile: string;
  totalRecordsDiscovered: number;
  countsByStatus: Record<MigrationStatus, number>;
  countsByWorksheet: Record<string, number>;
  duplicateCandidates: ClassifiedPersonRecord[];
  sharedPhoneGroups: { phone: string; recordKeys: string[]; confidence: 'HIGH' | 'LOW' }[];
  bacentaCandidatePairs: BacentaCandidatePair[];
  dataConflicts: { description: string; detail: string }[];
  unresolvedRecords: ClassifiedPersonRecord[];
  generatedIds: IdGenerationLogEntry[];
}
