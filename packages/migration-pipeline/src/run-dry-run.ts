import { runDryRun } from './index';
import * as path from 'path';

const filePath = process.argv[2];
if (!filePath) {
  console.error('Usage: ts-node run-dry-run.ts <path-to-workbook.xlsx>');
  process.exit(1);
}

const { report, classifiedRecords } = runDryRun(filePath);

console.log('='.repeat(70));
console.log('STF EXCEL MIGRATION — DRY RUN RECONCILIATION REPORT');
console.log('='.repeat(70));
console.log(`Source file: ${report.sourceFile}`);
console.log(`Generated at: ${report.generatedAt}`);
console.log();
console.log(`TOTAL RECORDS DISCOVERED: ${report.totalRecordsDiscovered}`);
console.log();
console.log('COUNTS BY STATUS:');
for (const [status, count] of Object.entries(report.countsByStatus)) {
  console.log(`  ${status.padEnd(20)} ${count}`);
}
console.log();
console.log('COUNTS BY WORKSHEET:');
const sortedWorksheets = Object.entries(report.countsByWorksheet).sort((a, b) => a[0].localeCompare(b[0]));
for (const [ws, count] of sortedWorksheets) {
  console.log(`  ${ws.padEnd(25)} ${count}`);
}
console.log(`  ${'TOTAL'.padEnd(25)} ${sortedWorksheets.reduce((s, [, c]) => s + c, 0)}`);
console.log();
console.log(`DUPLICATE CANDIDATES (person-level): ${report.duplicateCandidates.length}`);
console.log();
console.log(`SHARED PHONE GROUPS: ${report.sharedPhoneGroups.length}`);
console.log();
console.log(`BACENTA CANDIDATE PAIRS: ${report.bacentaCandidatePairs.length}`);
for (const p of report.bacentaCandidatePairs) {
  console.log(`  ${p.status} | "${p.bacentaA.name}" (${p.bacentaA.governorDisplayName}) <-> "${p.bacentaB.name}" (${p.bacentaB.governorDisplayName})`);
}
console.log();
console.log(`DATA CONFLICTS: ${report.dataConflicts.length}`);
for (const c of report.dataConflicts) {
  console.log(`  - ${c.description}: ${c.detail}`);
}
console.log();
console.log(`UNRESOLVED RECORDS: ${report.unresolvedRecords.length}`);
console.log();
console.log(`GENERATED IDS: ${report.generatedIds.length}`);
for (const g of report.generatedIds) {
  console.log(`  ${g.generatedCode}  <-  ${g.sourceWorksheet} row ${g.sourceRowReference} (was "${g.originalIdValue}")`);
}
console.log('='.repeat(70));

const fs = require('fs');
const outPath = path.join(__dirname, '..', 'dry-run-report.json');
fs.writeFileSync(outPath, JSON.stringify({ report, recordCount: classifiedRecords.length }, null, 2));
console.log(`Full report written to ${outPath}`);
