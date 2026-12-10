#!/usr/bin/env node
const path = require('node:path');
const { rm } = require('node:fs/promises');
const {
  decryptBackup,
  getEncryptionKey,
  getToolPath,
  makeTempDirectory,
  runTool,
  validateRestoreTarget,
  verifyDestinationIdentity,
  withDecryptedBackup,
} = require('./common.cjs');

async function verify(encryptedPath) {
  if (!encryptedPath) throw new Error('Provide the path to an encrypted backup file.');
  const pgRestore = getToolPath('PG_RESTORE_PATH', 'pg_restore');
  getEncryptionKey();
  await withDecryptedBackup(path.resolve(encryptedPath), async (clearPath) => {
    await runTool(pgRestore, ['--list', clearPath]);
  });
  process.stdout.write('Backup is authenticated and readable by pg_restore. No database was changed.\n');
}

async function destinationIsEmpty(target) {
  const psql = getToolPath('PSQL_PATH', 'psql');
  const query = `SELECT CASE WHEN EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
      AND n.nspname NOT LIKE 'pg_toast%'
      AND c.relkind IN ('r', 'p', 'v', 'm', 'S', 'f', 'c')
  ) OR EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname NOT LIKE 'pg_toast%'
  ) OR EXISTS (
    SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname NOT LIKE 'pg_toast%'
  ) OR EXISTS (
    SELECT 1 FROM pg_namespace n
    WHERE n.nspname NOT IN ('pg_catalog', 'information_schema', 'public') AND n.nspname NOT LIKE 'pg_toast%'
  ) OR EXISTS (
    SELECT 1 FROM pg_extension e WHERE e.extname <> 'plpgsql'
  ) THEN 'not-empty' ELSE 'empty' END;`;
  const output = await runTool(psql, [
    ...target.args,
    '-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-c', query,
  ], { env: target.env, captureStdout: true });
  if (output !== 'empty') throw new Error('Restore destination database is not empty; restore refuses to change it.');
}

async function restore(encryptedPath, confirmed) {
  if (!confirmed) throw new Error('Restore requires the explicit --confirm-restore flag.');
  if (!encryptedPath) throw new Error('Provide the path to an encrypted backup file.');
  const target = validateRestoreTarget(process.env);
  const pgRestore = getToolPath('PG_RESTORE_PATH', 'pg_restore');
  getEncryptionKey();

  const directory = await makeTempDirectory();
  const clearPath = path.join(directory, 'database.dump');
  try {
    const absoluteBackup = path.resolve(encryptedPath);
    // Authentication and archive readability are checked before any destination query/write.
    await decryptBackup(absoluteBackup, clearPath, getEncryptionKey());
    await runTool(pgRestore, ['--list', clearPath]);
    await verifyDestinationIdentity(target);
    await destinationIsEmpty(target);
    await runTool(pgRestore, [
      ...target.args,
      '--exit-on-error',
      '--single-transaction',
      '--no-owner',
      '--no-privileges',
      clearPath,
    ], { env: target.env });
    process.stdout.write(`Restore completed into an empty ${process.env.RESTORE_TARGET_ENVIRONMENT.toLowerCase()} database.\n`);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

async function main(argv = process.argv.slice(2)) {
  const [action, ...rest] = argv;
  if (action === 'verify') {
    const backupPath = rest.find((arg) => !arg.startsWith('--'));
    return verify(backupPath);
  }
  if (action === 'restore') {
    const confirmed = rest.includes('--confirm-restore');
    const backupPath = rest.find((arg) => !arg.startsWith('--'));
    return restore(backupPath, confirmed);
  }
  throw new Error('Usage: restore.cjs verify <backup.dump.enc> | restore <backup.dump.enc> --confirm-restore');
}

if (require.main === module) {
  main().catch((error) => {
    process.stderr.write(`Backup operation failed: ${error.isUserSafe ? error.message : (error.message || 'operation failed')}\n`);
    process.exitCode = 1;
  });
}

module.exports = { destinationIsEmpty, main, restore, verify };
