import { ClassifiedPersonRecord, MigrationBatchReport, MigrationStatus } from './types';
import { ClassificationResult } from './classify';

const ALL_STATUSES: MigrationStatus[] = [
  'MIGRATION_READY',
  'CONFIRMED',
  'NEEDS_REVIEW',
  'DUPLICATE_CANDIDATE',
  'DATA_CONFLICT',
  'UNRESOLVED',
];

export function buildReport(
  sourceFile: string,
  classification: ClassificationResult,
  dataConflicts: { description: string; detail: string }[] = [],
): MigrationBatchReport {
  const { records, bacentaCandidatePairs, idGeneration } = classification;

  const countsByStatus = Object.fromEntries(ALL_STATUSES.map((s) => [s, 0])) as Record<MigrationStatus, number>;
  const countsByWorksheet: Record<string, number> = {};

  for (const r of records) {
    countsByStatus[r.status]++;
    countsByWorksheet[r.source.worksheet] = (countsByWorksheet[r.source.worksheet] ?? 0) + 1;
  }

  const duplicateCandidates = records.filter((r: ClassifiedPersonRecord) => r.status === 'DUPLICATE_CANDIDATE');
  const unresolvedRecords = records.filter((r: ClassifiedPersonRecord) => r.status === 'UNRESOLVED');

  const sharedPhoneGroupsMap = new Map<string, { recordKeys: Set<string>; confidence: 'HIGH' | 'LOW' }>();
  for (const r of records) {
    for (const sig of r.duplicateSignals) {
      if (sig.type !== 'SHARED_PHONE') continue;
      const phone = r.phoneNormalized!;
      const existing = sharedPhoneGroupsMap.get(phone) ?? { recordKeys: new Set(), confidence: sig.confidence };
      existing.recordKeys.add(r.recordKey);
      for (const k of sig.withRecordKeys) existing.recordKeys.add(k);
      if (sig.confidence === 'HIGH') existing.confidence = 'HIGH';
      sharedPhoneGroupsMap.set(phone, existing);
    }
  }
  const sharedPhoneGroups = Array.from(sharedPhoneGroupsMap.entries()).map(([phone, v]) => ({
    phone,
    recordKeys: Array.from(v.recordKeys),
    confidence: v.confidence,
  }));

  const generatedIds = idGeneration.entries;
  if (idGeneration.discrepancy) {
    dataConflicts = [
      ...dataConflicts,
      { description: 'ID generation discrepancy', detail: idGeneration.discrepancy },
    ];
  }

  return {
    generatedAt: new Date().toISOString(),
    sourceFile,
    totalRecordsDiscovered: records.length,
    countsByStatus,
    countsByWorksheet,
    duplicateCandidates,
    sharedPhoneGroups,
    bacentaCandidatePairs,
    dataConflicts,
    unresolvedRecords,
    generatedIds,
  };
}
