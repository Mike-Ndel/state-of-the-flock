const { spawn } = require('node:child_process');
const { createDecipheriv, randomBytes } = require('node:crypto');
const { createReadStream, createWriteStream } = require('node:fs');
const { open, mkdtemp, rm, stat } = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { pipeline } = require('node:stream/promises');
const { isIP } = require('node:net');

const MAGIC = Buffer.from('STFBACK1');
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const HEADER_BYTES = MAGIC.length + NONCE_BYTES;

function fail(message) {
  const error = new Error(message);
  error.isUserSafe = true;
  throw error;
}

function getEncryptionKey(value = process.env.BACKUP_ENCRYPTION_KEY) {
  if (!value) fail('BACKUP_ENCRYPTION_KEY is required (32-byte key encoded as 64 hexadecimal characters).');
  if (!/^[0-9a-fA-F]{64}$/.test(value)) {
    fail('BACKUP_ENCRYPTION_KEY must be exactly 64 hexadecimal characters (32 bytes).');
  }
  return Buffer.from(value, 'hex');
}

function parseDatabaseUrl(raw, variableName) {
  if (!raw) fail(`${variableName} is required.`);
  let url;
  try {
    url = new URL(raw);
  } catch {
    fail(`${variableName} must be a valid PostgreSQL connection URL.`);
  }
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) {
    fail(`${variableName} must use the PostgreSQL protocol.`);
  }
  const database = decodeURIComponent(url.pathname.replace(/^\//, ''));
  const username = decodeURIComponent(url.username);
  const password = decodeURIComponent(url.password);
  if (!url.hostname || !database || !username || !password) {
    fail(`${variableName} must include a host, database name, username, and password.`);
  }

  const host = url.hostname.replace(/^\[|\]$/g, '');
  const port = url.port || '5432';
  const childEnv = getToolEnvironment({ PGPASSWORD: password });
  const libpqEnv = {
    sslmode: 'PGSSLMODE',
    sslrootcert: 'PGSSLROOTCERT',
    sslcert: 'PGSSLCERT',
    sslkey: 'PGSSLKEY',
    connect_timeout: 'PGCONNECT_TIMEOUT',
    application_name: 'PGAPPNAME',
  };
  for (const [queryName, envName] of Object.entries(libpqEnv)) {
    const value = url.searchParams.get(queryName);
    if (value) childEnv[envName] = value;
  }

  return {
    host,
    port,
    database,
    username,
    args: ['--host', host, '--port', port, '--username', username, '--dbname', database, '--no-password'],
    env: childEnv,
  };
}

function getToolEnvironment(overrides = {}) {
  const allowedNames = new Set(['path', 'systemroot', 'windir', 'tmp', 'temp', 'home', 'userprofile', 'appdata']);
  const environment = {};
  for (const [name, value] of Object.entries(process.env)) {
    if (allowedNames.has(name.toLowerCase())) environment[name] = value;
  }
  return { ...environment, ...overrides };
}

function getToolPath(envName, defaultName) {
  return process.env[envName] || defaultName;
}

function runTool(command, args, options = {}) {
  const { env = getToolEnvironment(), captureStdout = false, stdin } = options;
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(command, args, {
        env,
        stdio: [stdin ? 'pipe' : 'ignore', captureStdout ? 'pipe' : 'ignore', 'ignore'],
        windowsHide: true,
      });
    } catch {
      reject(new Error(`Could not start required command '${path.basename(command)}'.`));
      return;
    }

    const chunks = [];
    let stdoutBytes = 0;
    if (captureStdout && child.stdout) {
      child.stdout.on('data', (chunk) => {
        stdoutBytes += chunk.length;
        if (stdoutBytes > 64 * 1024) {
          child.kill();
          reject(new Error(`Command '${path.basename(command)}' returned more than the allowed output.`));
          return;
        }
        chunks.push(chunk);
      });
    }
    if (stdin && child.stdin) stdin.pipe(child.stdin);

    child.once('error', (error) => {
      if (error.code === 'ENOENT') {
        reject(new Error(`Required tool '${path.basename(command)}' was not found. Install it or set its *_PATH environment variable.`));
      } else {
        reject(new Error(`Could not start required tool '${path.basename(command)}'.`));
      }
    });
    child.once('close', (code) => {
      if (code !== 0) {
        reject(new Error(`Command '${path.basename(command)}' failed with exit code ${code ?? 'unknown'}.`));
      } else {
        resolve(captureStdout ? Buffer.concat(chunks).toString('utf8').trim() : undefined);
      }
    });
  });
}

async function decryptBackup(encryptedPath, destinationPath, key) {
  let inputHandle;
  try {
    inputHandle = await open(encryptedPath, 'r');
    const info = await inputHandle.stat();
    if (info.size <= HEADER_BYTES + TAG_BYTES) fail('Encrypted backup is empty or truncated.');

    const header = Buffer.alloc(HEADER_BYTES);
    const headerRead = await inputHandle.read(header, 0, HEADER_BYTES, 0);
    const tag = Buffer.alloc(TAG_BYTES);
    const tagRead = await inputHandle.read(tag, 0, TAG_BYTES, info.size - TAG_BYTES);
    if (headerRead.bytesRead !== HEADER_BYTES || tagRead.bytesRead !== TAG_BYTES || !header.subarray(0, MAGIC.length).equals(MAGIC)) {
      fail('Encrypted backup format is invalid or unsupported.');
    }

    const nonce = header.subarray(MAGIC.length);
    const decipher = createDecipheriv('aes-256-gcm', key, nonce);
    decipher.setAuthTag(tag);
    const ciphertext = createReadStream(encryptedPath, {
      start: HEADER_BYTES,
      end: info.size - TAG_BYTES - 1,
    });
    const output = createWriteStream(destinationPath, { flags: 'wx', mode: 0o600 });
    await pipeline(ciphertext, decipher, output);
    return destinationPath;
  } catch (error) {
    await rm(destinationPath, { force: true }).catch(() => {});
    if (error?.isUserSafe) throw error;
    fail('Backup decryption/authentication failed. Check the key and file integrity.');
  } finally {
    await inputHandle?.close().catch(() => {});
  }
}

async function withDecryptedBackup(encryptedPath, callback) {
  const key = getEncryptionKey();
  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'stf-backup-'));
  const clearPath = path.join(tempDir, 'database.dump');
  try {
    await decryptBackup(encryptedPath, clearPath, key);
    return await callback(clearPath);
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
}

async function isFile(pathname) {
  try {
    return (await stat(pathname)).isFile();
  } catch {
    return false;
  }
}

function createBackupName(now = new Date()) {
  const timestamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  return `stf-postgres-${timestamp}-${randomBytes(8).toString('hex')}.dump.enc`;
}

function validateRestoreTarget(env = process.env) {
  if (env.NODE_ENV === 'production') fail('Restore commands are disabled when NODE_ENV=production.');
  if (!env.RESTORE_DATABASE_URL) fail('RESTORE_DATABASE_URL is required; the restore tool never defaults to DATABASE_URL.');
  const environment = env.RESTORE_TARGET_ENVIRONMENT?.toLowerCase();
  if (!['local', 'test', 'staging', 'recovery'].includes(environment)) {
    fail('Set RESTORE_TARGET_ENVIRONMENT explicitly to local, test, staging, or recovery. Production is never an allowed restore target.');
  }
  if (environment === 'recovery' && env.RESTORE_RECOVERY_APPROVED !== 'YES') {
    fail('Recovery restores require RESTORE_RECOVERY_APPROVED=YES after destination approval.');
  }

  const target = parseDatabaseUrl(env.RESTORE_DATABASE_URL, 'RESTORE_DATABASE_URL');
  const expected = {
    host: env.RESTORE_EXPECTED_HOST,
    port: env.RESTORE_EXPECTED_PORT,
    database: env.RESTORE_EXPECTED_DATABASE,
    username: env.RESTORE_EXPECTED_USER,
    serverAddress: env.RESTORE_EXPECTED_SERVER_ADDRESS,
    serverPort: env.RESTORE_EXPECTED_SERVER_PORT,
  };
  if (Object.values(expected).some((value) => !value)) {
    fail('Set RESTORE_EXPECTED_HOST, RESTORE_EXPECTED_PORT, RESTORE_EXPECTED_DATABASE, RESTORE_EXPECTED_USER, RESTORE_EXPECTED_SERVER_ADDRESS, and RESTORE_EXPECTED_SERVER_PORT to the approved destination identity.');
  }
  if (expected.host.toLowerCase() !== target.host.toLowerCase()
    || expected.port !== target.port
    || expected.database !== target.database
    || expected.username !== target.username
    || !/^\d{1,5}$/.test(expected.serverPort)
    || Number(expected.serverPort) < 1 || Number(expected.serverPort) > 65535
    || isIP(expected.serverAddress) === 0) {
    fail('Restore connection does not match the explicitly approved destination identity.');
  }
  const productionPattern = /prod|production|live/i;
  if (productionPattern.test(target.host) || productionPattern.test(target.database)) {
    fail('Restore target appears to be production; refusing to continue.');
  }
  const safeNamePattern = environment === 'staging' ? /staging/i : environment === 'test' ? /test/i : environment === 'local' ? /local/i : /recovery/i;
  if (environment !== 'recovery' && !safeNamePattern.test(target.database)) {
    fail('Restore database name must contain the explicitly selected local, test, or staging environment marker.');
  }

  if (env.DATABASE_URL) {
    const current = parseDatabaseUrl(env.DATABASE_URL, 'DATABASE_URL');
    if (current.host.toLowerCase() === target.host.toLowerCase()
      && current.port === target.port
      && current.database.toLowerCase() === target.database.toLowerCase()) {
      fail('Restore destination matches DATABASE_URL; refusing to restore over the configured application database.');
    }
  }
  return { ...target, expectedIdentity: expected };
}

async function verifyDestinationIdentity(target, run = runTool) {
  const query = `SELECT current_database(), current_user, COALESCE(inet_server_addr()::text, ''), COALESCE(inet_server_port()::text, '');`;
  const output = await run(getToolPath('PSQL_PATH', 'psql'), [
    ...target.args,
    '-X', '-qAt', '-F', '\t', '-v', 'ON_ERROR_STOP=1', '-c', query,
  ], { env: target.env, captureStdout: true });
  const [database, username, serverAddress, serverPort] = output.split('\t');
  const expected = target.expectedIdentity;
  if (!expected || database !== expected.database || username !== expected.username
    || serverAddress !== expected.serverAddress || serverPort !== expected.serverPort) {
    fail('Connected PostgreSQL server identity does not match the explicitly approved destination.');
  }
  return true;
}

async function makeTempDirectory() {
  return mkdtemp(path.join(os.tmpdir(), 'stf-restore-'));
}

module.exports = {
  HEADER_BYTES,
  MAGIC,
  TAG_BYTES,
  createBackupName,
  decryptBackup,
  getEncryptionKey,
  getToolEnvironment,
  getToolPath,
  isFile,
  makeTempDirectory,
  parseDatabaseUrl,
  runTool,
  validateRestoreTarget,
  verifyDestinationIdentity,
  withDecryptedBackup,
};
