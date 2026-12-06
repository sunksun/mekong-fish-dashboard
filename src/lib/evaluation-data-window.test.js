import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EVAL_DATA_UNTIL, withinEvalDataWindow, capExclusiveMaxDate } from './evaluation-data-window.js';
import { EVALUATION_REFERENCE } from './evaluation-gold.generated.js';

test('benchmark data window matches the Gold cutoff and caps chat aggregation', () => {
  if (process.env.EVAL_DATA_UNTIL) return; // explicitly overridden
  assert.equal(EVAL_DATA_UNTIL, EVALUATION_REFERENCE.cutoff);
  assert.equal(withinEvalDataWindow('2026-11-26'), true);
  assert.equal(withinEvalDataWindow('2026-11-27'), false);
  assert.equal(withinEvalDataWindow(''), false);
  assert.equal(capExclusiveMaxDate('2027-01-01'), '2026-11-27');
  assert.equal(capExclusiveMaxDate('2026-06-01'), '2026-06-01');
  assert.equal(capExclusiveMaxDate(null), '2026-11-27');
});
