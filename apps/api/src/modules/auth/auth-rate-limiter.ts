import { createHash } from 'crypto';

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

export class AuthRateLimiter {
  private readonly buckets = new Map<string, RateLimitBucket>();
  private operations = 0;

  consume(scope: string, key: string, limit: number, windowMs: number, now = Date.now()): { allowed: boolean; retryAfterSeconds: number } {
    const hashedKey = createHash('sha256').update(`${scope}\0${key}`).digest('hex');
    let bucket = this.buckets.get(hashedKey);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      this.buckets.set(hashedKey, bucket);
    }
    bucket.count++;
    this.operations++;

    if (this.operations % 256 === 0 || this.buckets.size > 50_000) {
      for (const [entryKey, entry] of this.buckets) if (entry.resetAt <= now) this.buckets.delete(entryKey);
      while (this.buckets.size > 50_000) {
        const oldest = this.buckets.keys().next().value;
        if (!oldest) break;
        this.buckets.delete(oldest);
      }
    }

    return {
      allowed: bucket.count <= limit,
      retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
    };
  }
}
