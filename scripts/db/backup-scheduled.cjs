#!/usr/bin/env node
const { main: backup } = require('./backup.cjs');
const { main: checkFreshness } = require('./backup-status.cjs');
const { notifyBackupFailure } = require('./backup.cjs');

async function main() {
  await backup();
  await checkFreshness();
}

if (require.main === module) {
  main().catch(async (error) => {
    const diagnostic = error?.isUserSafe ? error.message : error?.message || 'operation failed';
    process.stderr.write(`Scheduled backup job failed: ${diagnostic}\n`);
    await notifyBackupFailure();
    process.exitCode = 1;
  });
}

module.exports = { main };
