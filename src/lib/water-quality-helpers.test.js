import test from 'node:test';
import assert from 'node:assert/strict';
import { checkStandard, computeWQI, mean, pearson } from './water-quality-helpers.js';

test('MRC aquatic-life boundary checks use the documented limits', () => {
  assert.equal(checkStandard('pH', 6).level, 'pass');
  assert.equal(checkStandard('pH', 9).level, 'pass');
  assert.equal(checkStandard('dissolvedOxygen', 5).level, 'warning');
  assert.equal(checkStandard('dissolvedOxygen', 5.01).level, 'pass');
  assert.equal(checkStandard('arsenic', 0.01).level, 'pass');
  assert.equal(checkStandard('arsenic', 0.011).level, 'warning');
  assert.equal(checkStandard('arsenic', null).level, 'unknown');
});

test('project WQI does not invent a value when every measurement is missing', () => {
  assert.equal(computeWQI({}), null);
});

test('statistics ignore null values and Pearson requires three varying pairs', () => {
  assert.equal(mean([null, 1, 3]), 2);
  assert.equal(pearson([1, 2], [2, 4]), null);
  assert.equal(pearson([1, 1, 1], [1, 2, 3]), null);
  assert.equal(pearson([1, 2, 3], [2, 4, 6]), 1);
});
