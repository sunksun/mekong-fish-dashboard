import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fishItemValue, computeFishListTotals } from './fish-value.js';

// ── Core formula: price (บาท/กก.) × weight (กก.) ────────────────────────────
// Covers the 4 backend/lib sites that now call fishItemValue():
//   fishing-records-query.js:180, fish-data-derive.js:33,
//   landing-data/route.js:166 & :178 (fallback path).

test('normal case: price=50, weight=10, count=3 → 500 (not 150)', () => {
  const price = 50, weight = 10, count = 3;
  assert.equal(fishItemValue(price, weight), 500);
  // guard against regressing to the old price × count bug:
  assert.notEqual(fishItemValue(price, weight), price * count);
});

test('price=0 (eaten at home / no price) → 0, unchanged behaviour', () => {
  assert.equal(fishItemValue(0, 10), 0);
  assert.equal(fishItemValue('', 10), 0);
  assert.equal(fishItemValue(undefined, 10), 0);
  assert.equal(fishItemValue(null, 10), 0);
});

test('weight=0 / undefined / NaN → 0, no throw', () => {
  assert.doesNotThrow(() => fishItemValue(50, 0));
  assert.equal(fishItemValue(50, 0), 0);
  assert.equal(fishItemValue(50, undefined), 0);
  assert.equal(fishItemValue(50, NaN), 0);
  assert.equal(fishItemValue(50, 'abc'), 0);
});

test('negative inputs → 0 (mirrors aggregate guards p>0 && w>0)', () => {
  assert.equal(fishItemValue(-50, 10), 0);
  assert.equal(fishItemValue(50, -10), 0);
});

test('string numerics are parsed (matches parseFloat pattern in call sites)', () => {
  assert.equal(fishItemValue('50', '10'), 500);
  assert.equal(fishItemValue('50.5', '2'), 101);
});

test('fractional weight is respected (real per-kg semantics)', () => {
  // 1.5 kg of a 80 บาท/กก. fish = 120 บาท (count is irrelevant)
  assert.equal(fishItemValue(80, 1.5), 120);
});

// ── Round-trip coupling: page.js edit dialog (#5 save / #6 onChange / display) ─
// These replicate the three coupled formulas in
// app/(dashboard)/fishing/records/page.js after the patch:
//   display (2278):  estimatedValue / weight        → shows price-per-kg
//   onChange (2281): pricePerKg * weight            → estimatedValue
//   save (681):      estimatedValue / weight        → price
// If any of these three drifts back to `quantity`, the round-trip breaks.

// mirrors the onChange handler (page.js:2280-2282)
function estimatedValueFromInput(pricePerKg, weight) {
  return (parseFloat(pricePerKg) || 0) * (parseFloat(weight) || 0);
}
// mirrors the save reverse-derive (page.js:681)
function priceFromEstimatedValue(estimatedValue, weight) {
  return weight > 0 ? estimatedValue / weight : 0;
}
// mirrors the display value (page.js:2278)
function displayedPricePerKg(estimatedValue, weight) {
  return estimatedValue && weight ? Math.round(estimatedValue / weight) : '';
}

test('round-trip: enter 50 บาท/กก. with weight=10 → save price is 50 (per-kg), not 150/quantity', () => {
  const weight = 10, quantity = 3, enteredPricePerKg = 50;
  const estimatedValue = estimatedValueFromInput(enteredPricePerKg, weight);
  assert.equal(estimatedValue, 500); // 50 × 10 kg

  const savedPrice = priceFromEstimatedValue(estimatedValue, weight);
  assert.equal(savedPrice, 50); // recovers the per-kg price the admin typed
  // must NOT be per-fish (500/3) — the old bug:
  assert.notEqual(savedPrice, estimatedValue / quantity);

  // the value displayed back in the input also recovers the entered price:
  assert.equal(displayedPricePerKg(estimatedValue, weight), 50);
});

test('round-trip: saved price × weight reproduces estimatedValue (consistency with fishItemValue)', () => {
  const weight = 4, enteredPricePerKg = 120;
  const estimatedValue = estimatedValueFromInput(enteredPricePerKg, weight);
  const savedPrice = priceFromEstimatedValue(estimatedValue, weight);
  assert.equal(fishItemValue(savedPrice, weight), estimatedValue);
});

test('round-trip: weight=0 does not throw and yields price 0', () => {
  const estimatedValue = estimatedValueFromInput(50, 0); // 0
  assert.doesNotThrow(() => priceFromEstimatedValue(estimatedValue, 0));
  assert.equal(priceFromEstimatedValue(estimatedValue, 0), 0);
  assert.equal(displayedPricePerKg(estimatedValue, 0), '');
});

// ── computeFishListTotals: server-side totalWeight/totalValue recompute ────
// Covers the PATCH/PUT edit-drift fix (api/fishing-records/[id]/route.js) —
// totalWeight/totalValue must always be derived from fishList, never trusted
// from a client-supplied value, and must match the POST create formula
// (api/fishing-records/route.js:104-109: sum(weight) unfiltered, sum(price*weight)).

test('computeFishListTotals: sums weight and price×weight across all items', () => {
  const fishList = [
    { name: 'ปลาช่อน', weight: 10, price: 50 },   // 500
    { name: 'ปลาดุก', weight: 5, price: 80 },      // 400
  ];
  const { totalWeight, totalValue } = computeFishListTotals(fishList);
  assert.equal(totalWeight, 15);
  assert.equal(totalValue, 900);
});

test('computeFishListTotals: matches POST create formula exactly (regression)', () => {
  const fishList = [
    { name: 'a', weight: 10, price: 50 },
    { name: 'b', weight: 5, price: 80 },
    { name: 'c', weight: 2.5, price: 0 }, // eaten at home, no price
  ];
  const postTotalWeight = parseFloat(
    fishList.reduce((sum, f) => sum + (f.weight || 0), 0).toFixed(2)
  );
  const postTotalValue = parseFloat(
    fishList.reduce((sum, f) => sum + (f.weight || 0) * (f.price || 0), 0).toFixed(2)
  );
  const { totalWeight, totalValue } = computeFishListTotals(fishList);
  assert.equal(totalWeight, postTotalWeight);
  assert.equal(totalValue, postTotalValue);
});

test('computeFishListTotals: ignores name/catalog matching — sums every item unfiltered', () => {
  // Mirrors totalWeight (dashboard/records), NOT the catalog-filtered
  // fish-species/caught aggregate — a typo'd or unlisted species name still counts.
  const fishList = [
    { name: 'ชื่อปลาที่พิมพ์ผิด XYZ', weight: 3, price: 20 },
    { name: 'ไม่ระบุ', weight: 2, price: 0 },
  ];
  const { totalWeight, totalValue } = computeFishListTotals(fishList);
  assert.equal(totalWeight, 5);
  assert.equal(totalValue, 60);
});

test('computeFishListTotals: fish eaten at home (price 0) still counts toward weight, not value', () => {
  const fishList = [{ name: 'ปลาช่อน', weight: 4, price: 0 }];
  const { totalWeight, totalValue } = computeFishListTotals(fishList);
  assert.equal(totalWeight, 4);
  assert.equal(totalValue, 0);
});

test('computeFishListTotals: matches POST formula on negative/non-numeric inputs (no extra filtering)', () => {
  // totalWeight mirrors POST create's raw `f.weight || 0` sum — it does NOT
  // clamp negative weights to 0 (same as api/fishing-records/route.js:104-106).
  // totalValue uses fishItemValue, which DOES exclude non-positive price/weight.
  const fishList = [
    { name: 'a', weight: -5, price: 50 },     // negative weight → still summed as -5 (matches POST)
    { name: 'b', weight: 'abc', price: 50 },  // NaN weight → parseFloat||0 → 0
    { name: 'c', weight: 10, price: -50 },    // negative price → value excluded, weight still counts
  ];
  const { totalWeight, totalValue } = computeFishListTotals(fishList);
  assert.equal(totalWeight, 5); // -5 + 0 + 10
  assert.equal(totalValue, 0);  // no item has both positive price and weight
});

test('computeFishListTotals: empty or non-array fishList → zeros, no throw', () => {
  assert.deepEqual(computeFishListTotals([]), { totalWeight: 0, totalValue: 0 });
  assert.doesNotThrow(() => computeFishListTotals(undefined));
  assert.deepEqual(computeFishListTotals(undefined), { totalWeight: 0, totalValue: 0 });
  assert.deepEqual(computeFishListTotals(null), { totalWeight: 0, totalValue: 0 });
});

test('computeFishListTotals: client-spoofed totalWeight is irrelevant — only fishList matters', () => {
  // Simulates a malicious/stale PATCH body: client sends fishList AND a mismatched
  // totalWeight. The fix must derive totals from fishList only, ignoring body.totalWeight.
  const spoofedBody = {
    totalWeight: 99999,
    totalValue: 99999,
    fishList: [{ name: 'ปลาช่อน', weight: 10, price: 50 }],
  };
  const { totalWeight, totalValue } = computeFishListTotals(spoofedBody.fishList);
  assert.equal(totalWeight, 10);
  assert.equal(totalValue, 500);
  assert.notEqual(totalWeight, spoofedBody.totalWeight);
  assert.notEqual(totalValue, spoofedBody.totalValue);
});
