#!/usr/bin/env node
const { spawn } = require('node:child_process');
const { createCipheriv, randomBytes } = require('node:crypto');
const { createWriteStream } = require('node:fs');
const { mkdir, readdir, rm, stat, lstat } = require('node:fs/promises');
const path = require('node:path');
const { once } = require('node:events');
const { pipeline } = require('node:stream/promises');
const {
  MAGIC,
  createBackupName,
  getEncryptionKey,
  getToolEnvironment,
  getToolPath,
  isFile,
  parseDatabaseUrl,
  runTool,
  withDecryptedBackup,
} = require('./common.cjs');

function required(value, name) {
  if (!value?.trim()) throw new Error(`${name} is required.`);
  return value.trim();
}

function getRetentionDays(env = process.env) {
  const raw = env.BACKUP_RETENTION_DAYS ?? '30';
  if (!/^\d+$/.test(raw) || Number(raw) < 1 || Number(raw) > 3650) {
    throw new Error('BACKUP_RETENTION_DAYS must be a whole number from 1 to 3650.');
  }
  return Number(raw);
}

async function pruneLocalBackups(directory, retentionDays = getRetentionDays(), now = new Date()) {
  const cutoff = now.getTime() - retentionDays * 24 * 60 * 60 * 1000;
  const entries = await readdir(directory, { withFileTypes: true });
  let removed = 0;
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.startsWith('stf-postgres-') || !entry.name.endsWith('.dump.enc')) continue;
    const pathname = path.join(directory, entry.name);
    const info = await lstat(pathname);
    if (info.isFile() && info.mtimeMs < cutoff) {
      await rm(pathname);
      removed++;
    }
  }
  return removed;
}

async function notifyBackupFailure() {
  const webhook = process.env.BACKUP_ALERT_WEBHOOK_URL;
  if (!webhook) return false;
  let destination;
  try {
    destination = new URL(webhook);
  } catch {
    process.stderr.write('Backup alert delivery failed: webhook URL configuration is invalid.\n');
    return false;
  }
  if (destination.protocol !== 'https:' || destination.username || destination.password) {
    process.stderr.write('Backup alert delivery failed: webhook must be HTTPS and cannot embed credentials.\n');
    return false;
  }
  try {
    const response = await fetch(destination, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ service: 'stf-database-backup', status: 'failure', message: 'The scheduled PostgreSQL backup or freshness check failed.' }),
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error('not-ok');
    return true;
  } catch {
    process.stderr.write('Backup alert delivery failed; inspect the configured notification channel.\n');
    return false;
  }
}

async function cleanupPartialOutput(outputPath, createdByThisProcess) {
  if (createdByThisProcess) await rm(outputPath, { force: true }).catch(() => {});
}

function parseS3Destination(env) {
  if (!env.BACKUP_S3_URI) return null;
  const endpointRaw = required(env.BACKUP_S3_ENDPOINT, 'BACKUP_S3_ENDPOINT');
  const accessKey = required(env.AWS_ACCESS_KEY_ID, 'AWS_ACCESS_KEY_ID');
  const secretKey = required(env.AWS_SECRET_ACCESS_KEY, 'AWS_SECRET_ACCESS_KEY');
  const region = required(env.AWS_DEFAULT_REGION, 'AWS_DEFAULT_REGION');
  let endpoint;
  let destination;
  try {
    endpoint = new URL(endpointRaw);
    destination = new URL(env.BACKUP_S3_URI);
  } catch {
    throw new Error('BACKUP_S3_ENDPOINT and BACKUP_S3_URI must be valid URLs.');
  }
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
    throw new Error('BACKUP_S3_ENDPOINT must be an HTTPS endpoint without embedded credentials, query, or fragment.');
  }
  if (destination.protocol !== 's3:' || !destination.hostname || destination.search || destination.hash) {
    throw new Error('BACKUP_S3_URI must use s3://bucket/optional-prefix.');
  }
  const prefix = destination.pathname.replace(/^\/+|\/+$/g, '');
  return { accessKey, secretKey, bucket: destination.hostname, endpoint: endpoint.toString().replace(/\/$/, ''), prefix, region, sessionToken: env.AWS_SESSION_TOKEN };
}

async function encryptPgDump({ connection, outputPath, key, pgDumpPath = getToolPath('PG_DUMP_PATH', 'pg_dump') }) {
  const pgDump = pgDumpPath;
  const child = spawn(pgDump, [
    ...connection.args,
    '--format=custom',
    '--compress=9',
    '--no-owner',
    '--no-privileges',
  ], { env: connection.env, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });

  let spawnError;
  child.once('error', (error) => { spawnError = error; });
  const exitPromise = new Promise((resolve) => child.once('close', (code, signal) => resolve({ code, signal })));
  let output;
  let outputCreated = false;
  try {
    await once(child, 'spawn');
    const nonce = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, nonce);
    output = createWriteStream(outputPath, { flags: 'wx', mode: 0o600 });
    output.once('open', () => { outputCreated = true; });
    await once(output, 'open');
    await new Promise((resolve, reject) => output.write(Buffer.concat([MAGIC, nonce]), (error) => error ? reject(error) : resolve()));
    await pipeline(child.stdout, cipher, output, { end: false });

    const result = await exitPromise;
    if (result.code !== 0) {
      throw new Error(`pg_dump failed with exit code ${result.code ?? result.signal ?? 'unknown'}. Check database access and permissions.`);
    }
    await new Promise((resolve, reject) => output.write(cipher.getAuthTag(), (error) => error ? reject(error) : resolve()));
    output.end();
    await once(output, 'finish');
  } catch (error) {
    child.kill();
    output?.destroy();
    await exitPromise;
    await cleanupPartialOutput(outputPath, outputCreated);
    if (spawnError?.code === 'ENOENT') {
      throw new Error(`Required tool '${path.basename(pgDump)}' was not found. Install PostgreSQL client tools or set PG_DUMP_PATH.`);
    }
    if (error?.code === 'ENOENT') {
      throw new Error(`Required tool '${path.basename(pgDump)}' was not found. Install PostgreSQL client tools or set PG_DUMP_PATH.`);
    }
    throw error;
  }
}

async function verifyArchive(encryptedPath, pgRestore) {
  await withDecryptedBackup(encryptedPath, async (clearPath) => {
    await runTool(pgRestore, ['--list', clearPath]);
  });
}

async function uploadS3(localPath, filename, destination) {
  const bytes = (await stat(localPath)).size;
  if (bytes > 5 * 1024 ** 3) {
    throw new Error('S3 PutObject upload is limited to 5 GiB. This backup needs a separately configured multipart uploader.');
  }
  const aws = getToolPath('AWS_CLI_PATH', 'aws');
  const key = [destination.prefix, filename].filter(Boolean).join('/');
  const env = getToolEnvironment({
    AWS_ACCESS_KEY_ID: destination.accessKey,
    AWS_SECRET_ACCESS_KEY: destination.secretKey,
    AWS_DEFAULT_REGION: destination.region,
    AWS_EC2_METADATA_DISABLED: 'true',
  });
  if (destination.sessionToken) env.AWS_SESSION_TOKEN = destination.sessionToken;
  await runTool(aws, [
    's3api', 'put-object',
    '--bucket', destination.bucket,
    '--key', key,
    '--body', localPath,
    '--if-none-match', '*',
    '--endpoint-url', destination.endpoint,
    '--region', destination.region,
    '--no-cli-pager',
    '--output', 'json',
  ], { env });
  return `s3://${destination.bucket}/${key}`;
}

async function main(env = process.env) {
  const databaseUrl = required(env.DATABASE_URL, 'DATABASE_URL');
  const backupDirectory = required(env.BACKUP_DIR, 'BACKUP_DIR');
  const key = getEncryptionKey(env.BACKUP_ENCRYPTION_KEY);
  const connection = parseDatabaseUrl(databaseUrl, 'DATABASE_URL');
  const s3 = parseS3Destination(env);
  const pgRestore = getToolPath('PG_RESTORE_PATH', 'pg_restore');

  await mkdir(backupDirectory, { recursive: true });
  const fullPath = path.resolve(backupDirectory, createBackupName());
  try {
    await encryptPgDump({ connection, outputPath: fullPath, key });
    if (!(await isFile(fullPath)) || (await stat(fullPath)).size <= 36) {
      throw new Error('pg_dump produced an empty backup.');
    }
    await verifyArchive(fullPath, pgRestore);
    let remote = null;
    if (s3) remote = await uploadS3(fullPath, path.basename(fullPath), s3);
    const prunedCount = await pruneLocalBackups(backupDirectory, getRetentionDays(env));
    process.stdout.write(`Backup verified: ${fullPath}\n`);
    if (remote) process.stdout.write(`Encrypted backup uploaded: ${remote}\n`);
    else process.stdout.write('No S3 destination configured; encrypted backup remains in BACKUP_DIR.\n');
    process.stdout.write(`Local retention: ${getRetentionDays(env)} days; removed ${prunedCount} expired encrypted backup(s).\n`);
  } catch (error) {
    if (await isFile(fullPath)) process.stderr.write(`Encrypted local file retained for recovery: ${fullPath}\n`);
    throw error;
  }
}

if (require.main === module) {
  main().catch((error) => {
    process.stderr.write(`Backup failed: ${error.isUserSafe ? error.message : (error.message || 'operation failed')}\n`);
    notifyBackupFailure().finally(() => { process.exitCode = 1; });
  });
}

module.exports = { cleanupPartialOutput, encryptPgDump, getRetentionDays, main, notifyBackupFailure, parseS3Destination, pruneLocalBackups, verifyArchive };
