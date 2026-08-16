import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeRecordFix,
  buildUpdatePayload,
  buildSpeciesPriceStats,
  nearlyEqual,
} from './core.mjs';

// Helper to build a record like Firestore stores.
function rec(fishList, fishData, totalValue) {
  const data = { fishList };
  if (fishData !== undefined) data.fishData = fishData;
  if (totalValue !== undefined) data.totalValue = totalValue;
  return data;
}

test('detects wrong estimatedValue (price×count) and corrects to price×weight', () => {
  // price 50/kg, weight 10kg, count 3. Old bug stored 50*3=150. Correct is 500.
  const data = rec(
    [{ name: 'ปลาตะเพียน', price: 50, weight: 10, count: 3 }],
    [{ species: 'ปลาตะเพียน', quantity: 3, weight: 10, estimatedValue: 150 }],
    150,
  );
  const fix = computeRecordFix(data);
  assert.equal(fix.changed, true);
  assert.equal(fix.newFishData[0].estimatedValue, 500);
  assert.equal(fix.newTotalValue, 500);
  assert.equal(fix.items[0].delta, 350);
  const upd = buildUpdatePayload(fix);
  assert.equal(upd.fishData[0].estimatedValue, 500);
  assert.equal(upd.totalValue, 500);
});

test('idempotent: an already-correct record yields no change / empty payload', () => {
  const data = rec(
    [{ name: 'ปลาช่อน', price: 80, weight: 5, count: 2 }],
    [{ species: 'ปลาช่อน', quantity: 2, weight: 5, estimatedValue: 400 }],
    400,
  );
  const fix = computeRecordFix(data);
  assert.equal(fix.changed, false);
  assert.deepEqual(buildUpdatePayload(fix), {});
});

test('price=0 (eaten at home) → estimatedValue 0, unchanged, no spurious write', () => {
  const data = rec(
    [{ name: 'ปลาซิว', price: 0, weight: 2, count: 5 }],
    [{ species: 'ปลาซิว', quantity: 5, weight: 2, estimatedValue: 0 }],
    0,
  );
  const fix = computeRecordFix(data);
  assert.equal(fix.newFishData[0].estimatedValue, 0);
  assert.equal(fix.changed, false); // was 0, stays 0
});

test('edge: weight=0 but count>0 is FLAGGED, not silently trusted', () => {
  const data = rec(
    [{ name: 'ปลาเนื้ออ่อน', price: 60, weight: 0, count: 4 }],
    [{ species: 'ปลาเนื้ออ่อน', quantity: 4, weight: 0, estimatedValue: 240 }],
    240,
  );
  const fix = computeRecordFix(data);
  assert.equal(fix.newFishData[0].estimatedValue, 0); // price×weight = 60×0
  assert.equal(fix.changed, true);                    // 240 → 0
  assert.ok(fix.edgeFlags.some((f) => f.type === 'weight-missing-but-count-positive'));
  assert.ok(fix.edgeFlags.some((f) => f.type === 'price-present-weight-absent'));
});

test('edge: weight undefined does not throw and yields 0', () => {
  const data = rec(
    [{ name: 'x', price: 30, count: 2 }],
    [{ species: 'x', quantity: 2, estimatedValue: 60 }],
  );
  assert.doesNotThrow(() => computeRecordFix(data));
  const fix = computeRecordFix(data);
  assert.equal(fix.newFishData[0].estimatedValue, 0);
});

test('coincidental match flagged when old already equals new & non-zero (maybe hand-fixed)', () => {
  const data = rec(
    [{ name: 'ปลาบึก', price: 100, weight: 8, count: 1 }],
    [{ species: 'ปลาบึก', quantity: 1, weight: 8, estimatedValue: 800 }],
    800,
  );
  const fix = computeRecordFix(data);
  assert.equal(fix.changed, false);
  assert.equal(fix.items[0].coincidentallyEqual, true);
});

test('multi-fish record sums corrected values into newTotalValue', () => {
  const data = rec(
    [
      { name: 'a', price: 50, weight: 10, count: 3 }, // 500
      { name: 'b', price: 20, weight: 4, count: 10 }, // 80
    ],
    [
      { species: 'a', quantity: 3, weight: 10, estimatedValue: 150 }, // wrong
      { species: 'b', quantity: 10, weight: 4, estimatedValue: 200 }, // wrong
    ],
    350,
  );
  const fix = computeRecordFix(data);
  assert.equal(fix.newTotalValue, 580);
  assert.equal(fix.newFishData[0].estimatedValue, 500);
  assert.equal(fix.newFishData[1].estimatedValue, 80);
});

test('does not invent totalValue when the doc never stored one', () => {
  const data = rec(
    [{ name: 'a', price: 50, weight: 10, count: 3 }],
    [{ species: 'a', quantity: 3, weight: 10, estimatedValue: 150 }],
    /* totalValue */ undefined,
  );
  const fix = computeRecordFix(data);
  const upd = buildUpdatePayload(fix);
  assert.ok('fishData' in upd);
  assert.ok(!('totalValue' in upd)); // never fabricate the field
});

test('price round-trip corruption is REPORTED (not fixed) via species median', () => {
  const records = [
    { data: rec([{ name: 'ปลานิล', price: 60, weight: 5, count: 1 }]) },
    { data: rec([{ name: 'ปลานิล', price: 62, weight: 3, count: 1 }]) },
    { data: rec([{ name: 'ปลานิล', price: 58, weight: 4, count: 1 }]) },
  ];
  const stats = buildSpeciesPriceStats(records);
  assert.ok(stats.get('ปลานิล').median >= 58 && stats.get('ปลานิล').median <= 62);

  // A record whose price collapsed to ~per-fish (e.g. 60/10 = 6) is suspicious.
  const corrupt = rec(
    [{ name: 'ปลานิล', price: 6, weight: 10, count: 10 }],
    [{ species: 'ปลานิล', quantity: 10, weight: 10, estimatedValue: 60 }],
  );
  const fix = computeRecordFix(corrupt, { speciesPriceStats: stats });
  assert.equal(fix.priceSuspects.length, 1);
  // Crucially, the migration does NOT rewrite price — only estimatedValue via weight.
  assert.equal(fix.newFishData[0].estimatedValue, 60); // 6 × 10, unchanged price
  // The corrected fishData element preserves whatever price it had; migration
  // touches estimatedValue only. (price lives in fishList, never rewritten here.)
  assert.equal(corrupt.fishList[0].price, 6); // input untouched (pure)
});

test('nearlyEqual treats both-missing as equal and one-missing as unequal', () => {
  assert.equal(nearlyEqual(undefined, NaN), true);
  assert.equal(nearlyEqual(5, undefined), false);
  assert.equal(nearlyEqual(5.001, 5.002), true);
  assert.equal(nearlyEqual(5, 5.5), false);
});
