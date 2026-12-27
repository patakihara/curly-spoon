import { describe, expect, it } from 'vitest';
import { RateLimiter } from './rateLimit.js';

describe('the rate limit on the sign-in routes', () => {
  it('blocks the request once the max is exceeded, with a retryAfterMs', () => {
    const limiter = new RateLimiter({ windowMs: 1000, max: 2 });
    const now = 0;
    limiter.consume('203.0.113.9', now);
    limiter.consume('203.0.113.9', now);
    const result = limiter.consume('203.0.113.9', now);
    expect(result.allowed).toBe(false);
    expect(result.retryAfterMs).toBe(1000);
  });

  it('resets once the window elapses', () => {
    const limiter = new RateLimiter({ windowMs: 1000, max: 1 });
    limiter.consume('203.0.113.9', 0);
    expect(limiter.consume('203.0.113.9', 500).allowed).toBe(false);
    expect(limiter.consume('203.0.113.9', 1001).allowed).toBe(true);
  });

  it('tracks distinct keys independently', () => {
    const limiter = new RateLimiter({ windowMs: 1000, max: 1 });
    expect(limiter.consume('a', 0).allowed).toBe(true);
    expect(limiter.consume('b', 0).allowed).toBe(true);
    expect(limiter.consume('a', 0).allowed).toBe(false);
  });
});
