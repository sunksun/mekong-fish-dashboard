import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fishItemValue } from './fish-value.js';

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
