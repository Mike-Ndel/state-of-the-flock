#!/usr/bin/env node
const { readdir, stat } = require('node:fs/promises');
const path = require('node:path');
const { getToolEnvironment, getToolPath, runTool } = require('./common.cjs');
const { notifyBackupFailure, parseS3Destination } = require('./backup.cjs');

function getMaxAgeHours(env = process.env) {
  const raw = env.BACKUP_MAX_AGE_HOURS ?? '26';
  if (!/^\d+$/.test(raw) || Number(raw) < 1 || Number(raw) > 8760) {
    throw new Error('BACKUP_MAX_AGE_HOURS must be a whole number from 1 to 8760.');
  }
  return Number(raw);
}

function assessBackupFreshness(lastModified, maxAgeHours = 26, now = Date.now()) {
  if (!lastModified) return { fresh: false, ageHours: null };
  const timestamp = new Date(lastModified).getTime();
  if (!Number.isFinite(timestamp) || timestamp > now + 5 * 60 * 1000) return { fresh: false, ageHours: null };
  const ageHours = Math.max(0, (now - timestamp) / (60 * 60 * 1000));
  return { fresh: ageHours <= maxAgeHours, ageHours };
}

async function latestLocalBackup(directory, now = Date.now()) {
  if (!directory?.trim()) throw new Error('BACKUP_DIR is required when checking local backup freshness.');
  const entries = await readdir(directory, { withFileTypes: true });
  let newest = null;
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.startsWith('stf-postgres-') || !entry.name.endsWith('.dump.enc')) continue;
    const info = await stat(path.join(directory, entry.name));
    if (info.isFile() && (!newest || info.mtimeMs > newest)) newest = info.mtimeMs;
  }
  return newest === null ? null : new Date(Math.min(newest, now)).toISOString();
}

async function latestRemoteBackup(env = process.env) {
  const destination = parseS3Destination(env);
  if (!destination) throw new Error('BACKUP_S3_URI is required for remote freshness checks.');
  const aws = getToolPath('AWS_CLI_PATH', 'aws');
  const prefix = destination.prefix ? `${destination.prefix}/` : '';
  const childEnv = getToolEnvironment({
    AWS_ACCESS_KEY_ID: destination.accessKey,
    AWS_SECRET_ACCESS_KEY: destination.secretKey,
    AWS_DEFAULT_REGION: destination.region,
    AWS_EC2_METADATA_DISABLED: 'true',
  });
  if (destination.sessionToken) childEnv.AWS_SESSION_TOKEN = destination.sessionToken;
  const output = await runTool(aws, [
    's3api', 'list-objects-v2',
    '--bucket', destination.bucket,
    '--prefix', prefix,
    '--query', "Contents[?ends_with(Key, '.dump.enc')].LastModified",
    '--output', 'text',
    '--endpoint-url', destination.endpoint,
    '--region', destination.region,
    '--no-cli-pager',
  ], { env: childEnv, captureStdout: true });
  const dates = output.split(/\s+/).filter((value) => value && value !== 'None').map((value) => new Date(value).getTime()).filter(Number.isFinite);
  return dates.length ? new Date(Math.max(...dates)).toISOString() : null;
}

async function checkBackupFreshness(env = process.env, now = Date.now()) {
  const maxAgeHours = getMaxAgeHours(env);
  const lastModified = env.BACKUP_S3_URI
    ? await latestRemoteBackup(env)
    : await latestLocalBackup(env.BACKUP_DIR, now);
  const result = assessBackupFreshness(lastModified, maxAgeHours, now);
  if (!result.fresh) throw new Error(result.ageHours === null
    ? 'No encrypted backup object was found in the configured destination.'
    : `The latest encrypted backup is older than the configured ${maxAgeHours}-hour limit.`);
  return { ...result, lastModified, maxAgeHours };
}

async function main(env = process.env) {
  const result = await checkBackupFreshness(env);
  process.stdout.write(`Backup freshness check passed: latest encrypted backup is ${result.ageHours.toFixed(1)} hours old.\n`);
}

if (require.main === module) {
  main().catch(async (error) => {
    const diagnostic = error?.isUserSafe ? error.message : error?.message || 'operation failed';
    process.stderr.write(`Backup freshness check failed: ${diagnostic}\n`);
    await notifyBackupFailure();
    process.exitCode = 1;
  });
}

module.exports = { assessBackupFreshness, checkBackupFreshness, getMaxAgeHours, latestLocalBackup, latestRemoteBackup, main };
