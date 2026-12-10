const test = require('node:test');
const assert = require('node:assert/strict');
const { createCipheriv, randomBytes } = require('node:crypto');
const { mkdtemp, readFile, rm, writeFile, utimes, stat } = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {
  MAGIC,
  decryptBackup,
  getEncryptionKey,
  parseDatabaseUrl,
  runTool,
  validateRestoreTarget,
  verifyDestinationIdentity,
} = require('./common.cjs');
const { cleanupPartialOutput, encryptPgDump, getRetentionDays, main: backupMain, notifyBackupFailure, parseS3Destination, pruneLocalBackups } = require('./backup.cjs');
const { assessBackupFreshness, getMaxAgeHours } = require('./backup-status.cjs');
const { restore, verify } = require('./restore.cjs');

const TEST_KEY = '11'.repeat(32);

async function createEncryptedFile(directory, plaintext, keyText = TEST_KEY) {
  const key = getEncryptionKey(keyText);
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const filename = path.join(directory, 'synthetic.dump.enc');
  await writeFile(filename, Buffer.concat([MAGIC, nonce, encrypted, cipher.getAuthTag()]), { flag: 'wx', mode: 0o600 });
  return filename;
}

test('encryption keys must be supplied and exactly 32 bytes in hex', () => {
  assert.throws(() => getEncryptionKey(''), /BACKUP_ENCRYPTION_KEY is required/);
  assert.throws(() => getEncryptionKey('1234'), /64 hexadecimal characters/);
  assert.equal(getEncryptionKey(TEST_KEY).length, 32);
});

test('database URL parser keeps passwords out of command arguments', () => {
  process.env.STF_BACKUP_TEST_SECRET = 'must-not-be-inherited';
  const connection = parseDatabaseUrl('postgresql://backup_user:synthetic%40password@db.test:5433/stf_test_restore?sslmode=require', 'DATABASE_URL');
  assert.equal(connection.host, 'db.test');
  assert.equal(connection.database, 'stf_test_restore');
  assert.ok(!connection.args.some((arg) => arg.includes('synthetic')));
  assert.equal(connection.env.PGPASSWORD, 'synthetic@password');
  assert.equal(connection.env.PGSSLMODE, 'require');
  assert.equal(connection.env.STF_BACKUP_TEST_SECRET, undefined);
  delete process.env.STF_BACKUP_TEST_SECRET;
});

test('encrypted backups decrypt only with a valid authenticated key', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'stf-backup-unit-'));
  try {
    const encrypted = await createEncryptedFile(directory, Buffer.from('synthetic PostgreSQL archive bytes'));
    const clear = path.join(directory, 'clear.dump');
    await decryptBackup(encrypted, clear, getEncryptionKey(TEST_KEY));
    assert.equal(await readFile(clear, 'utf8'), 'synthetic PostgreSQL archive bytes');

    const badClear = path.join(directory, 'bad-clear.dump');
    await assert.rejects(() => decryptBackup(encrypted, badClear, getEncryptionKey('22'.repeat(32))), /decryption\/authentication failed/);
    await assert.rejects(() => readFile(badClear), { code: 'ENOENT' });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('restore target requires explicit non-production environment and restore-specific database name', () => {
  const common = {
    RESTORE_DATABASE_URL: 'postgresql://tester:pw@127.0.0.1:5432/stf_backup_test_restore',
    RESTORE_TARGET_ENVIRONMENT: 'test',
    NODE_ENV: 'test',
    RESTORE_EXPECTED_HOST: '127.0.0.1',
    RESTORE_EXPECTED_PORT: '5432',
    RESTORE_EXPECTED_DATABASE: 'stf_backup_test_restore',
    RESTORE_EXPECTED_USER: 'tester',
    RESTORE_EXPECTED_SERVER_ADDRESS: '127.0.0.1',
    RESTORE_EXPECTED_SERVER_PORT: '5432',
  };
  assert.equal(validateRestoreTarget(common).database, 'stf_backup_test_restore');
  assert.throws(() => validateRestoreTarget({ ...common, RESTORE_TARGET_ENVIRONMENT: 'production' }), /local, test, staging, or recovery/);
  assert.throws(() => validateRestoreTarget({ ...common, RESTORE_DATABASE_URL: 'postgresql://u:p@prod-db.example/restore_test' }), /approved destination identity/);
  assert.throws(() => validateRestoreTarget({ ...common, RESTORE_DATABASE_URL: 'postgresql://u:p@127.0.0.1/stf_restore_test', RESTORE_EXPECTED_DATABASE: 'stf_restore_test', RESTORE_EXPECTED_USER: 'u', DATABASE_URL: 'postgresql://u:p@127.0.0.1/stf_restore_test' }), /matches DATABASE_URL/);
  assert.throws(() => validateRestoreTarget({ ...common, RESTORE_DATABASE_URL: undefined }), /RESTORE_DATABASE_URL is required/);
  assert.throws(() => validateRestoreTarget({ ...common, RESTORE_EXPECTED_DATABASE: 'some-other-database' }), /approved destination identity/);
  assert.throws(() => validateRestoreTarget({ ...common, RESTORE_EXPECTED_SERVER_ADDRESS: undefined }), /RESTORE_EXPECTED_HOST/);
  assert.throws(() => validateRestoreTarget({ ...common, RESTORE_TARGET_ENVIRONMENT: 'recovery' }), /RESTORE_RECOVERY_APPROVED=YES/);
  assert.equal(validateRestoreTarget({ ...common, RESTORE_TARGET_ENVIRONMENT: 'recovery', RESTORE_DATABASE_URL: 'postgresql://tester:pw@recovery.internal:5432/church-recovery', RESTORE_EXPECTED_HOST: 'recovery.internal', RESTORE_EXPECTED_DATABASE: 'church-recovery', RESTORE_EXPECTED_SERVER_ADDRESS: '10.20.30.40', RESTORE_RECOVERY_APPROVED: 'YES' }).database, 'church-recovery');
});

test('restore verifies the connected database, user, server address, and server port against the approved identity', async () => {
  const target = validateRestoreTarget({
    RESTORE_DATABASE_URL: 'postgresql://tester:pw@127.0.0.1:5432/stf_backup_test_restore',
    RESTORE_TARGET_ENVIRONMENT: 'test', NODE_ENV: 'test',
    RESTORE_EXPECTED_HOST: '127.0.0.1', RESTORE_EXPECTED_PORT: '5432',
    RESTORE_EXPECTED_DATABASE: 'stf_backup_test_restore', RESTORE_EXPECTED_USER: 'tester',
    RESTORE_EXPECTED_SERVER_ADDRESS: '127.0.0.1', RESTORE_EXPECTED_SERVER_PORT: '5432',
  });
  const calls = [];
  const run = async (command, args, options) => { calls.push({ command, args, options }); return 'stf_backup_test_restore\ttester\t127.0.0.1\t5432'; };
  assert.equal(await verifyDestinationIdentity(target, run), true);
  assert.equal(calls.length, 1);
  assert.ok(calls[0].args.includes('-c'));
  assert.equal(calls[0].args.join(' ').includes('pw'), false);

  await assert.rejects(() => verifyDestinationIdentity(target, async () => 'stf_backup_test_restore\ttester\t10.0.0.9\t5432'), /does not match the explicitly approved destination/);
  await assert.rejects(() => verifyDestinationIdentity(target, async () => 'custom-prod-db\ttester\t127.0.0.1\t5432'), /does not match the explicitly approved destination/);
});

test('backup fails clearly when required database credentials are absent', async () => {
  await assert.rejects(() => backupMain({}), /DATABASE_URL is required/);
});

test('missing native tools produce a clear failure without printing environment credentials', async () => {
  await assert.rejects(() => runTool('stf-no-such-pg-tool-987654', []), /Required tool .* was not found/);
  const directory = await mkdtemp(path.join(os.tmpdir(), 'stf-backup-tool-'));
  try {
    await assert.rejects(() => encryptPgDump({
      connection: parseDatabaseUrl('postgresql://u:p@127.0.0.1/stf_test', 'DATABASE_URL'),
      outputPath: path.join(directory, 'never-created.dump.enc'),
      key: getEncryptionKey(TEST_KEY),
      pgDumpPath: 'not-used',
    }), /Required tool .* was not found/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('failed exclusive creation never removes a pre-existing backup path', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'stf-backup-exclusive-'));
  try {
    const existing = path.join(directory, 'existing.dump.enc');
    await writeFile(existing, 'pre-existing-encrypted-backup', { flag: 'wx' });
    await cleanupPartialOutput(existing, false);
    assert.equal(await readFile(existing, 'utf8'), 'pre-existing-encrypted-backup');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('S3-compatible storage requires explicit HTTPS endpoint and credentials', () => {
  assert.throws(() => parseS3Destination({ BACKUP_S3_URI: 's3://test-bucket/stf' }), /BACKUP_S3_ENDPOINT is required/);
  const parsed = parseS3Destination({
    BACKUP_S3_URI: 's3://stf-test/backups',
    BACKUP_S3_ENDPOINT: 'https://storage.example.invalid',
    AWS_ACCESS_KEY_ID: 'synthetic-access',
    AWS_SECRET_ACCESS_KEY: 'synthetic-secret',
    AWS_DEFAULT_REGION: 'test-region-1',
  });
  assert.equal(parsed.bucket, 'stf-test');
  assert.equal(parsed.prefix, 'backups');
  assert.equal(parsed.endpoint, 'https://storage.example.invalid');
});

test('retention defaults to 30 days and prunes only expired STF encrypted backup files', async () => {
  assert.equal(getRetentionDays({}), 30);
  assert.equal(getRetentionDays({ BACKUP_RETENTION_DAYS: '45' }), 45);
  assert.throws(() => getRetentionDays({ BACKUP_RETENTION_DAYS: '0' }), /whole number/);
  const directory = await mkdtemp(path.join(os.tmpdir(), 'stf-backup-retention-'));
  try {
    const expired = path.join(directory, 'stf-postgres-old.dump.enc');
    const recent = path.join(directory, 'stf-postgres-recent.dump.enc');
    const unrelated = path.join(directory, 'notes.txt');
    await Promise.all([writeFile(expired, 'synthetic'), writeFile(recent, 'synthetic'), writeFile(unrelated, 'keep')]);
    const now = Date.now();
    await utimes(expired, new Date(now - 31 * 24 * 60 * 60 * 1000), new Date(now - 31 * 24 * 60 * 60 * 1000));
    await utimes(recent, new Date(now - 2 * 24 * 60 * 60 * 1000), new Date(now - 2 * 24 * 60 * 60 * 1000));
    assert.equal(await pruneLocalBackups(directory, 30, new Date(now)), 1);
    await assert.rejects(() => stat(expired), { code: 'ENOENT' });
    assert.ok((await stat(recent)).isFile());
    assert.ok((await stat(unrelated)).isFile());
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('freshness checks flag missing and stale backups, with a 26-hour default', () => {
  assert.equal(getMaxAgeHours({}), 26);
  assert.equal(getMaxAgeHours({ BACKUP_MAX_AGE_HOURS: '48' }), 48);
  assert.deepEqual(assessBackupFreshness(null, 26, Date.now()), { fresh: false, ageHours: null });
  const now = Date.parse('2026-12-10T00:00:00Z');
  assert.equal(assessBackupFreshness('2026-12-09T23:00:00Z', 26, now).fresh, true);
  assert.equal(assessBackupFreshness('2026-12-08T21:00:00Z', 26, now).fresh, false);
  assert.throws(() => getMaxAgeHours({ BACKUP_MAX_AGE_HOURS: '0' }), /whole number/);
});

test('failure webhook payload is generic and does not include the webhook secret', async () => {
  const priorWebhook = process.env.BACKUP_ALERT_WEBHOOK_URL;
  const priorFetch = global.fetch;
  const secret = 'synthetic-alert-secret';
  let request;
  process.env.BACKUP_ALERT_WEBHOOK_URL = `https://alerts.example.invalid/hook/${secret}`;
  global.fetch = async (url, options) => { request = { url, options }; return { ok: true }; };
  try {
    assert.equal(await notifyBackupFailure(), true);
    assert.match(String(request.url), new RegExp(secret));
    assert.equal(JSON.stringify(JSON.parse(request.options.body)).includes(secret), false);
    assert.deepEqual(JSON.parse(request.options.body), {
      service: 'stf-database-backup',
      status: 'failure',
      message: 'The scheduled PostgreSQL backup or freshness check failed.',
    });
  } finally {
    global.fetch = priorFetch;
    if (priorWebhook === undefined) delete process.env.BACKUP_ALERT_WEBHOOK_URL;
    else process.env.BACKUP_ALERT_WEBHOOK_URL = priorWebhook;
  }
});

test('restore refuses without explicit confirmation or when launched as production', async () => {
  await assert.rejects(() => restore('backup.dump.enc', false), /--confirm-restore/);
  const priorEnv = { ...process.env };
  try {
    process.env.NODE_ENV = 'production';
    process.env.RESTORE_DATABASE_URL = 'postgresql://u:p@127.0.0.1/stf_restore_test';
    process.env.RESTORE_TARGET_ENVIRONMENT = 'test';
    await assert.rejects(() => restore('backup.dump.enc', true), /disabled when NODE_ENV=production/);
  } finally {
    for (const key of ['NODE_ENV', 'RESTORE_DATABASE_URL', 'RESTORE_TARGET_ENVIRONMENT']) {
      if (priorEnv[key] === undefined) delete process.env[key];
      else process.env[key] = priorEnv[key];
    }
  }
});

test('verify mode rejects an invalid encrypted backup without database access', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'stf-backup-invalid-'));
  const priorKey = process.env.BACKUP_ENCRYPTION_KEY;
  try {
    const file = path.join(directory, 'invalid.dump.enc');
    await writeFile(file, 'not-an-encrypted-backup');
    process.env.BACKUP_ENCRYPTION_KEY = TEST_KEY;
    await assert.rejects(() => verify(file), /empty or truncated|format is invalid or unsupported/);
  } finally {
    if (priorKey === undefined) delete process.env.BACKUP_ENCRYPTION_KEY;
    else process.env.BACKUP_ENCRYPTION_KEY = priorKey;
    await rm(directory, { recursive: true, force: true });
  }
});
