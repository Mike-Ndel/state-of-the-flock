const DEVELOPMENT_JWT_SECRET = 'dev-only-insecure-secret-change-me';
const DEVELOPMENT_BOOTSTRAP_EMAIL = 'admin@firstlovechurch.local';
const DEVELOPMENT_BOOTSTRAP_PASSWORD = 'ChangeMe!12345';
const MIN_PRODUCTION_JWT_SECRET_LENGTH = 32;
const MIN_PRODUCTION_BOOTSTRAP_PASSWORD_LENGTH = 16;

type Environment = Record<string, string | undefined>;

function isProduction(env: Environment): boolean {
  return env.NODE_ENV === 'production';
}

export function getJwtAccessSecret(env: Environment = process.env): string {
  const configured = env.JWT_ACCESS_SECRET?.trim();

  if (!isProduction(env)) {
    return configured || DEVELOPMENT_JWT_SECRET;
  }

  if (!configured || configured === DEVELOPMENT_JWT_SECRET || configured.length < MIN_PRODUCTION_JWT_SECRET_LENGTH) {
    throw new Error('Production requires a strong JWT_ACCESS_SECRET of at least 32 characters.');
  }

  return configured;
}

export function getBootstrapAdminCredentials(env: Environment = process.env): { email: string; password: string } {
  const email = env.BOOTSTRAP_ADMIN_EMAIL?.trim();
  const password = env.BOOTSTRAP_ADMIN_PASSWORD;

  if (!isProduction(env)) {
    return {
      email: email || DEVELOPMENT_BOOTSTRAP_EMAIL,
      password: password || DEVELOPMENT_BOOTSTRAP_PASSWORD,
    };
  }

  if (!email || !password || email === DEVELOPMENT_BOOTSTRAP_EMAIL || password === DEVELOPMENT_BOOTSTRAP_PASSWORD || password.length < MIN_PRODUCTION_BOOTSTRAP_PASSWORD_LENGTH) {
    throw new Error('Production bootstrap requires an explicit administrator email and password of at least 16 characters.');
  }

  return { email, password };
}
