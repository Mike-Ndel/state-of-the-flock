export function getTrustedWebOrigin(env: NodeJS.ProcessEnv = process.env): string {
  const configured = env.WEB_ORIGIN ?? (env.NODE_ENV === 'production' ? '' : 'http://localhost:3000');
  if (!configured) throw new Error('WEB_ORIGIN must be explicitly configured in production.');

  let parsed: URL;
  try {
    parsed = new URL(configured);
  } catch {
    throw new Error('WEB_ORIGIN must be a valid exact origin.');
  }

  if (parsed.origin !== configured || parsed.username || parsed.password || parsed.pathname !== '/' || parsed.search || parsed.hash || parsed.origin === 'null') {
    throw new Error('WEB_ORIGIN must contain only one exact origin with no path or credentials.');
  }
  if (env.NODE_ENV === 'production' && parsed.protocol !== 'https:') {
    throw new Error('WEB_ORIGIN must use HTTPS in production.');
  }
  return parsed.origin;
}

export function getTrustedProxyHops(env: NodeJS.ProcessEnv = process.env): number {
  if (env.TRUST_PROXY_HOPS === undefined || env.TRUST_PROXY_HOPS === '') return 0;
  if (!/^\d+$/.test(env.TRUST_PROXY_HOPS)) throw new Error('TRUST_PROXY_HOPS must be a non-negative integer.');
  const hops = Number(env.TRUST_PROXY_HOPS);
  if (!Number.isSafeInteger(hops) || hops > 10) throw new Error('TRUST_PROXY_HOPS must be between 0 and 10.');
  return hops;
}
