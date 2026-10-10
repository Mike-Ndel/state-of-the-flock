import * as XLSX from 'xlsx';
import { ingestAllGovernorSheets } from './ingest';
import { normalizeAll } from './normalize';
import { validateAll } from './validate';
import { classifyAll } from './classify';
import { buildReport } from './report';
import { MigrationBatchReport } from './types';

/**
 * Runs the full read-only pipeline (INGEST -> NORMALIZE -> VALIDATE ->
 * DETECT -> CLASSIFY -> REPORT) against a workbook file path and returns
 * the reconciliation report. This function never writes to the workbook
 * and never touches a database — it is the dry-run entry point.
 *
 * Approving/importing records is a deliberately SEPARATE step (handled by
 * the NestJS MigrationModule, which persists a MigrationBatch + review
 * items via Prisma and only imports records a human has left at
 * MIGRATION_READY/CONFIRMED) — this function only produces the report.
 */
export function runDryRun(filePath: string): {
  report: MigrationBatchReport;
  classifiedRecords: ReturnType<typeof classifyAll>['records'];
} {
  const workbook = XLSX.readFile(filePath, { cellDates: true });
  const { records: rawRecords } = ingestAllGovernorSheets(workbook);

  const normalized = normalizeAll(rawRecords);
  const validated = validateAll(normalized);
  const classification = classifyAll(validated);

  const report = buildReport(filePath, classification);

  return { report, classifiedRecords: classification.records };
}

export * from './types';
export * from './ingest';
export * from './normalize';
export * from './validate';
export * from './detect';
export * from './classify';
export * from './id-generation';
export * from './report';
