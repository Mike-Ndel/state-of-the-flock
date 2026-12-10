import { AuthRateLimiter } from './auth-rate-limiter';

describe('AuthRateLimiter', () => {
  it('limits a hashed key for a fixed window and resets after expiry', () => {
    const limiter = new AuthRateLimiter();
    expect(limiter.consume('login', 'synthetic-id', 2, 1000, 1000).allowed).toBe(true);
    expect(limiter.consume('login', 'synthetic-id', 2, 1000, 1001).allowed).toBe(true);
    expect(limiter.consume('login', 'synthetic-id', 2, 1000, 1002)).toMatchObject({ allowed: false, retryAfterSeconds: 1 });
    expect(limiter.consume('login', 'synthetic-id', 2, 1000, 2001).allowed).toBe(true);
  });
});
