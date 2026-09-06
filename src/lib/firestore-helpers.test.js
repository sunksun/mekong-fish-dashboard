import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getFishCount } from './firestore-helpers.js';

test('getFishCount preserves an explicit zero instead of inventing one fish', () => {
  assert.equal(getFishCount({ count: 0 }), 0);
  assert.equal(getFishCount({ count: '0' }), 0);
});

test('getFishCount supports decimal strings and the quantity fallback', () => {
  assert.equal(getFishCount({ count: '2.5' }), 2.5);
  assert.equal(getFishCount({ quantity: '4' }), 4);
});

test('getFishCount defaults a missing or invalid count to one', () => {
  assert.equal(getFishCount({}), 1);
  assert.equal(getFishCount({ count: 'invalid' }), 1);
});
