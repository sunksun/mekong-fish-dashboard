import test from 'node:test';
import assert from 'node:assert/strict';
import { rateLimit, rateLimitKey, RATE_LIMITS } from './rate-limit-core.js';

// Buckets live in module scope and are shared across tests, so every test uses
// its own `key` namespace rather than trying to reset state between them.
const req = (headers = {}) => ({
  headers: { get: (name) => headers[name.toLowerCase()] ?? null },
});

test('requests are allowed up to max, then limited', () => {
  const opts = { max: 3, windowMs: 60_000, key: 'k-basic' };
  const r = req({ 'x-forwarded-for': '203.0.113.9' });
  assert.equal(rateLimit(r, opts).limited, false);
  assert.equal(rateLimit(r, opts).limited, false);
  assert.equal(rateLimit(r, opts).limited, false);
  const fourth = rateLimit(r, opts);
  assert.equal(fourth.limited, true);
  assert.ok(fourth.retryAfter > 0);
});

test('different IPs get independent buckets', () => {
  const opts = { max: 1, windowMs: 60_000, key: 'k-split' };
  assert.equal(rateLimit(req({ 'x-forwarded-for': '198.51.100.1' }), opts).limited, false);
  assert.equal(rateLimit(req({ 'x-forwarded-for': '198.51.100.2' }), opts).limited, false);
  assert.equal(rateLimit(req({ 'x-forwarded-for': '198.51.100.1' }), opts).limited, true);
});

test('x-real-ip and cf-connecting-ip are used when there is no XFF', () => {
  const opts = { max: 1, windowMs: 60_000, key: 'k-fallback' };
  assert.equal(rateLimit(req({ 'x-real-ip': '192.0.2.7' }), opts).limited, false);
  assert.equal(rateLimit(req({ 'x-real-ip': '192.0.2.7' }), opts).limited, true);
  assert.equal(rateLimit(req({ 'cf-connecting-ip': '192.0.2.8' }), opts).limited, false);
});

// The IP limit is best-effort by nature: X-Forwarded-For is caller-controlled,
// so rotating it hands out a fresh bucket. This test pins that known weakness so
// nobody mistakes the IP limit for the real cap — see the per-uid test below.
test('rotating X-Forwarded-For escapes the IP bucket (documented weakness)', () => {
  const opts = { max: 1, windowMs: 60_000, key: 'k-spoof' };
  assert.equal(rateLimit(req({ 'x-forwarded-for': '203.0.113.1' }), opts).limited, false);
  assert.equal(rateLimit(req({ 'x-forwarded-for': '203.0.113.1' }), opts).limited, true);
  assert.equal(rateLimit(req({ 'x-forwarded-for': '203.0.113.2' }), opts).limited, false);
});

test('TRUSTED_PROXY_HOPS picks the IP the proxy appended, not the client-supplied one', () => {
  const previous = process.env.TRUSTED_PROXY_HOPS;
  process.env.TRUSTED_PROXY_HOPS = '1';
  try {
    const opts = { max: 1, windowMs: 60_000, key: 'k-hops' };
    // `<spoofed>, <real client>, <load balancer>` — with one trusted hop the real
    // client is second from the right, so a changing left-hand value cannot mint
    // a new bucket.
    const a = req({ 'x-forwarded-for': '203.0.113.50, 198.51.100.77, 10.0.0.1' });
    const b = req({ 'x-forwarded-for': '203.0.113.99, 198.51.100.77, 10.0.0.1' });
    assert.equal(rateLimit(a, opts).limited, false);
    assert.equal(rateLimit(b, opts).limited, true, 'same real client must share the bucket');
  } finally {
    if (previous === undefined) delete process.env.TRUSTED_PROXY_HOPS;
    else process.env.TRUSTED_PROXY_HOPS = previous;
  }
});

test('per-uid quota is independent of the request headers', () => {
  const opts = { ...RATE_LIMITS.EXPENSIVE, max: 2, key: 'k-uid' };
  // Same user, every request arriving from a different forged IP.
  assert.equal(rateLimitKey('uid-abc', opts).limited, false);
  assert.equal(rateLimitKey('uid-abc', opts).limited, false);
  assert.equal(rateLimitKey('uid-abc', opts).limited, true);
  // A different account is unaffected.
  assert.equal(rateLimitKey('uid-xyz', opts).limited, false);
});

test('a missing identifier falls back to a shared bucket rather than throwing', () => {
  const opts = { max: 1, windowMs: 60_000, key: 'k-null' };
  assert.equal(rateLimitKey(undefined, opts).limited, false);
  assert.equal(rateLimitKey(null, opts).limited, true);
});

test('the window slides: entries older than windowMs stop counting', async () => {
  const opts = { max: 1, windowMs: 40, key: 'k-window' };
  assert.equal(rateLimitKey('uid-window', opts).limited, false);
  assert.equal(rateLimitKey('uid-window', opts).limited, true);
  await new Promise(r => setTimeout(r, 60));
  assert.equal(rateLimitKey('uid-window', opts).limited, false);
});

test('EXPENSIVE preset is 10 requests per minute', () => {
  assert.deepEqual(RATE_LIMITS.EXPENSIVE, { max: 10, windowMs: 60_000 });
});
