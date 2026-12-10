import { getTrustedProxyHops, getTrustedWebOrigin } from './web-origin';

describe('trusted web origin and proxy configuration', () => {
  it('uses local development origin only outside production', () => {
    expect(getTrustedWebOrigin({ NODE_ENV: 'development' } as NodeJS.ProcessEnv)).toBe('http://localhost:3000');
    expect(() => getTrustedWebOrigin({ NODE_ENV: 'production' } as NodeJS.ProcessEnv)).toThrow('explicitly configured');
  });

  it('requires one exact HTTPS production origin', () => {
    expect(getTrustedWebOrigin({ NODE_ENV: 'production', WEB_ORIGIN: 'https://web.church.example' } as NodeJS.ProcessEnv)).toBe('https://web.church.example');
    expect(() => getTrustedWebOrigin({ NODE_ENV: 'production', WEB_ORIGIN: 'http://web.church.example' } as NodeJS.ProcessEnv)).toThrow('HTTPS');
    expect(() => getTrustedWebOrigin({ NODE_ENV: 'production', WEB_ORIGIN: 'https://web.church.example/path' } as NodeJS.ProcessEnv)).toThrow('exact origin');
    expect(() => getTrustedWebOrigin({ NODE_ENV: 'production', WEB_ORIGIN: '*' } as NodeJS.ProcessEnv)).toThrow('valid exact origin');
  });

  it('does not trust forwarded addresses unless a bounded hop count is configured', () => {
    expect(getTrustedProxyHops({} as NodeJS.ProcessEnv)).toBe(0);
    expect(getTrustedProxyHops({ TRUST_PROXY_HOPS: '1' } as NodeJS.ProcessEnv)).toBe(1);
    expect(() => getTrustedProxyHops({ TRUST_PROXY_HOPS: 'true' } as NodeJS.ProcessEnv)).toThrow('non-negative integer');
    expect(() => getTrustedProxyHops({ TRUST_PROXY_HOPS: '11' } as NodeJS.ProcessEnv)).toThrow('between 0 and 10');
  });
});
