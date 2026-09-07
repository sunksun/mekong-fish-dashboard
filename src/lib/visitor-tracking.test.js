import test from 'node:test';
import assert from 'node:assert/strict';
import {
  VISITOR_COOKIE_MAX_AGE,
  hashVisitorId,
  isValidVisitorId,
  resolveVisitorId,
} from './visitor-tracking.js';

const VISITOR_ID = '550e8400-e29b-41d4-a716-446655440000';

test('accepts only UUID v4 visitor identifiers', () => {
  assert.equal(isValidVisitorId(VISITOR_ID), true);
  assert.equal(isValidVisitorId('not-an-id'), false);
  assert.equal(isValidVisitorId('550e8400-e29b-11d4-a716-446655440000'), false);
});

test('keeps a valid visitor ID and replaces an invalid one', () => {
  assert.equal(resolveVisitorId(VISITOR_ID), VISITOR_ID);
  assert.equal(isValidVisitorId(resolveVisitorId('invalid')), true);
});

test('hashes the visitor ID deterministically without storing the raw ID', () => {
  const hash = hashVisitorId(VISITOR_ID);
  assert.equal(hash, hashVisitorId(VISITOR_ID));
  assert.equal(hash.length, 64);
  assert.equal(hash.includes(VISITOR_ID), false);
});

test('visitor cookie lasts one year', () => {
  assert.equal(VISITOR_COOKIE_MAX_AGE, 31_536_000);
});
