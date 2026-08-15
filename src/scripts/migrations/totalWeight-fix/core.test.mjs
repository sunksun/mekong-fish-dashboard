import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeRecordFix,
  buildUpdatePayload,
  reconcileFishItems,
  nearlyEqual,
  percentile,
  parseStoredTotal,
} from './core.mjs';

// Helper to build a record like Firestore stores.
function rec({ fishList, fishData, totalWeight, totalValue } = {}) {
  const data = {};
  if (fishList !== undefined) data.fishList = fishList;
  if (fishData !== undefined) data.fishData = fishData;
  if (totalWeight !== undefined) data.totalWeight = totalWeight;
  if (totalValue !== undefined) data.totalValue = totalValue;
  return data;
}

test('detects drifted totalWeight/totalValue (manual edit form) and corrects from fishList', () => {
  // fishList sums to 15 kg / 900 บาท, but a manually-typed totalWeight/totalValue drifted.
  const data = rec({
    fishList: [
      { name: 'ปลาช่อน', weight: 10, price: 50 }, // 500
      { name: 'ปลาดุก', weight: 5, price: 80 },    // 400
    ],
    totalWeight: 999, // stale manual entry
    totalValue: 1,     // stale manual entry
  });
  const fix = computeRecordFix(data);
  assert.equal(fix.changed, true);
  assert.equal(fix.weightChanged, true);
  assert.equal(fix.valueChanged, true);
  assert.equal(fix.newTotalWeight, 15);
  assert.equal(fix.newTotalValue, 900);
  assert.equal(fix.deltaWeight, 15 - 999);
  assert.equal(fix.deltaValue, 900 - 1);

  const upd = buildUpdatePayload(fix);
  assert.equal(upd.totalWeight, 15);
  assert.equal(upd.totalValue, 900);
});

test('idempotent: an already-correct record yields no change / empty payload', () => {
  const data = rec({
    fishList: [{ name: 'ปลาบึก', weight: 8, price: 100 }],
    totalWeight: 8,
    totalValue: 800,
  });
  const fix = computeRecordFix(data);
  assert.equal(fix.changed, false);
  assert.deepEqual(buildUpdatePayload(fix), {});
});

test('a second run after apply is a no-op (re-running computeRecordFix on the corrected doc)', () => {
  const original = rec({
    fishList: [{ name: 'a', weight: 10, price: 50 }],
    totalWeight: 999,
    totalValue: 1,
  });
  const firstFix = computeRecordFix(original);
  const corrected = { ...original, ...buildUpdatePayload(firstFix) };
  const secondFix = computeRecordFix(corrected);
  assert.equal(secondFix.changed, false);
  assert.deepEqual(buildUpdatePayload(secondFix), {});
});

test('malformed weight string (e.g. "0.0.6") does not throw, contributes 0, and is flagged', () => {
  const data = rec({
    fishList: [{ name: 'ปลานิล', weight: '0.0.6', price: 50 }],
    totalWeight: 5,
    totalValue: 250,
  });
  assert.doesNotThrow(() => computeRecordFix(data));
  const fix = computeRecordFix(data);
  assert.equal(fix.newTotalWeight, 0);
  assert.equal(fix.newTotalValue, 0); // fishItemValue also treats non-finite weight as 0
  assert.equal(fix.changed, true);
  assert.ok(fix.edgeFlags.some((f) => f.type === 'unparseable-weight'));
});

test('double-decimal-point weight strings are flagged as unparseable ("0.0.6", "0.1.5")', () => {
  for (const bad of ['0.0.6', '0.1.5']) {
    const data = rec({ fishList: [{ name: 'x', weight: bad, price: 10 }] });
    const fix = computeRecordFix(data);
    assert.ok(
      fix.edgeFlags.some((f) => f.type === 'unparseable-weight'),
      `expected ${JSON.stringify(bad)} to be flagged as unparseable-weight`,
    );
  }
});

test('non-numeric weight string ("abc") is flagged as unparseable', () => {
  const data = rec({ fishList: [{ name: 'x', weight: 'abc', price: 10 }] });
  const fix = computeRecordFix(data);
  assert.ok(fix.edgeFlags.some((f) => f.type === 'unparseable-weight'));
});

test('trailing/leading-zero-formatted weight strings are NOT false-positive flagged', () => {
  // These are all well-formed decimal numbers — just formatted with extra zeros.
  // A naive String(parseFloat(x)) === x round-trip check incorrectly flags these
  // (e.g. String(parseFloat("1.20")) === "1.2" !== "1.20"), which was BUG 1.
  const wellFormed = ['1.20', '1.00', '0.50', '0.40', '0.60', '0.80', '0.20', '0.70', '10', '0.5', '-1.20'];
  for (const val of wellFormed) {
    const data = rec({ fishList: [{ name: 'x', weight: val, price: 10 }] });
    const fix = computeRecordFix(data);
    assert.ok(
      !fix.edgeFlags.some((f) => f.type === 'unparseable-weight'),
      `expected ${JSON.stringify(val)} to NOT be flagged as unparseable-weight`,
    );
    // negative weights are excluded from computeFishListTotals' notion of "the
    // record's total weight" only insofar as the shared formula treats them —
    // here we just confirm the parsed value used matches parseFloat(val), i.e.
    // the string was NOT silently zeroed like a malformed one would be.
    assert.equal(fix.newTotalWeight, parseFloat(val));
  }
});

test('numeric (non-string) weight values are never flagged, regardless of value', () => {
  const data = rec({ fishList: [{ name: 'x', weight: 1.2, price: 10 }, { name: 'y', weight: 0, price: 10 }] });
  const fix = computeRecordFix(data);
  assert.ok(!fix.edgeFlags.some((f) => f.type === 'unparseable-weight'));
});

// ── "ไม่ทราบชนิดปลา" (unidentified catch) heuristic ──────────────────────
// Confirmed intentional mobile-app flow (record PUqRiD3cvfoG6OS4IOlw:
// source=mobile_app, recordedBy.role=researcher, totalWeight="4.5",
// fishList/fishData both empty): a fisher can log only a total weight with no
// per-species breakdown when they don't know what they caught. No dedicated
// schema field marks this — empty items + positive totalWeight is the only
// heuristic available, and this migration must SKIP (not zero) totalWeight
// for these records rather than destroying real reported data.

test('unidentified catch: empty fishList/fishData + positive totalWeight → SKIPPED, not zeroed', () => {
  const data = rec({ fishList: [], fishData: [], totalWeight: 4.5, totalValue: 0 });
  const fix = computeRecordFix(data);
  assert.equal(fix.weightChanged, false); // NOT flagged as changed — totalWeight left alone
  assert.equal(fix.changed, false);       // totalValue already 0 matches newTotalValue=0, no change either
  assert.deepEqual(buildUpdatePayload(fix), {}); // nothing written for this record
  // still logged for transparency, but as "skipped intentionally", not "needs human review"
  const flag = fix.edgeFlags.find((f) => f.type === 'unidentified-catch-skipped');
  assert.ok(flag, 'expected an unidentified-catch-skipped edge flag');
  assert.match(flag.detail, /SKIPPED/);
  assert.ok(!fix.edgeFlags.some((f) => f.type === 'no-fish-items-but-totalWeight-nonzero'));
});

test('unidentified catch heuristic does NOT suppress a genuinely anomalous totalValue', () => {
  // Even when totalWeight matches the unidentified-catch pattern (skipped),
  // a non-zero totalValue with zero fish items is still suspicious on its own
  // (no species identified → no price → totalValue should be 0) and must
  // still be flagged/correctable, not silently hidden under the weight skip.
  const data = rec({ fishList: [], fishData: [], totalWeight: 4.5, totalValue: 1000 });
  const fix = computeRecordFix(data);
  assert.equal(fix.weightChanged, false); // totalWeight still skipped
  assert.equal(fix.valueChanged, true);   // totalValue anomaly still caught
  assert.equal(fix.changed, true);
  assert.ok(fix.edgeFlags.some((f) => f.type === 'unidentified-catch-skipped'));
  assert.ok(fix.edgeFlags.some((f) => f.type === 'no-fish-items-but-totalValue-nonzero'));
  const upd = buildUpdatePayload(fix);
  assert.ok(!('totalWeight' in upd)); // weight not touched
  assert.equal(upd.totalValue, 0);    // value corrected
});

test('empty fishList/fishData with totalWeight already 0: nothing to flag or fix', () => {
  const data = rec({ fishList: [], fishData: [], totalWeight: 0, totalValue: 0 });
  const fix = computeRecordFix(data);
  assert.equal(fix.changed, false);
  assert.deepEqual(buildUpdatePayload(fix), {});
  // not the unidentified-catch case (weight isn't positive) and not suspicious either
  assert.ok(!fix.edgeFlags.some((f) => f.type === 'unidentified-catch-skipped'));
  assert.ok(!fix.edgeFlags.some((f) => f.type === 'no-fish-items-but-totalWeight-nonzero'));
});

test('empty fishList/fishData with NEGATIVE totalWeight: still flagged as suspicious, NOT skipped', () => {
  // Negative weight has no legitimate business explanation regardless of
  // whether species were identified — must not be swept into the
  // unidentified-catch heuristic, which only covers POSITIVE weight.
  const data = rec({ fishList: [], fishData: [], totalWeight: -5, totalValue: 0 });
  const fix = computeRecordFix(data);
  assert.equal(fix.weightChanged, true); // still eligible for correction (zeroing)
  assert.equal(fix.changed, true);
  assert.ok(!fix.edgeFlags.some((f) => f.type === 'unidentified-catch-skipped'));
  assert.ok(fix.edgeFlags.some((f) => f.type === 'no-fish-items-but-totalWeight-nonzero'));
  const upd = buildUpdatePayload(fix);
  assert.equal(upd.totalWeight, 0); // corrected as usual — negative weight is never legitimate
});

// ── Blank stored totalWeight/totalValue ("" / null) ─────────────────────────
// Confirmed on production record mFa9w1sBvs9NQEf64XZQ: totalWeight stored as
// "" (empty string) with a real, non-empty fishList (3 items, weights
// 0.7/"0..6"/1.2 → 1.9kg once the malformed item is treated as 0). JS quirk:
// Number("") === 0 and Number(null) === 0 (NOT NaN) — verified directly with
// `node -e 'console.log(Number(""))'` → 0. A naive Number(data.totalWeight)
// would treat "" as "the record legitimately had totalWeight=0 already",
// which is a different claim than "this field was never filled in".

test('parseStoredTotal: distinguishes absent vs blank vs real value', () => {
  assert.deepEqual(parseStoredTotal(undefined), { present: false, blank: false, value: undefined });
  assert.deepEqual(parseStoredTotal(''), { present: true, blank: true, value: undefined });
  assert.deepEqual(parseStoredTotal('   '), { present: true, blank: true, value: undefined });
  assert.deepEqual(parseStoredTotal(null), { present: true, blank: true, value: undefined });
  assert.deepEqual(parseStoredTotal(0), { present: true, blank: false, value: 0 });
  assert.deepEqual(parseStoredTotal('0'), { present: true, blank: false, value: 0 });
  assert.deepEqual(parseStoredTotal(4.5), { present: true, blank: false, value: 4.5 });
});

test('JS quirk sanity check: Number("") and Number(null) are 0, not NaN (verifies the bug premise)', () => {
  assert.equal(Number(''), 0);
  assert.equal(Number(null), 0);
  assert.ok(Number.isFinite(Number('')));
  assert.ok(Number.isFinite(Number(null)));
});

test('totalWeight="" with a real fishList: treated as "no old value", gets filled in (not skipped, not left as fake 0)', () => {
  // Mirrors the real production record: fishList sums to a real positive
  // weight, but the stored totalWeight field is blank.
  const data = rec({
    fishList: [
      { name: 'a', weight: '0.7', price: '0' },
      { name: 'b', weight: '0..6', price: '0' }, // malformed, still flagged separately
      { name: 'c', weight: '1.2', price: '0' },
    ],
    totalWeight: '',
  });
  const fix = computeRecordFix(data);
  assert.equal(fix.oldTotalWeight, undefined); // NOT coerced to a fake 0
  assert.equal(fix.newTotalWeight, 1.9);        // 0.7 + 0 (malformed) + 1.2
  assert.equal(fix.weightChanged, true);        // blank field with a real fishList total → must be filled in
  assert.equal(fix.deltaWeight, null);          // no meaningful "old value" to diff against
  assert.equal(buildUpdatePayload(fix).totalWeight, 1.9); // gets written
  // the malformed weight item is still independently flagged
  assert.ok(fix.edgeFlags.some((f) => f.type === 'unparseable-weight'));
});

test('totalWeight=null behaves identically to totalWeight="" (both are "blank")', () => {
  const data = rec({ fishList: [{ name: 'a', weight: 5, price: 10 }], totalWeight: null });
  const fix = computeRecordFix(data);
  assert.equal(fix.oldTotalWeight, undefined);
  assert.equal(fix.newTotalWeight, 5);
  assert.equal(fix.weightChanged, true);
  assert.equal(buildUpdatePayload(fix).totalWeight, 5);
});

test('totalWeight="" but fishList/fishData also empty: nothing to fill in, not written', () => {
  // Blank field + no fish items → recomputed total is 0 too. Filling in an
  // explicit 0 the doc never asked for isn't useful; leave it alone.
  const data = rec({ fishList: [], fishData: [], totalWeight: '' });
  const fix = computeRecordFix(data);
  assert.equal(fix.weightChanged, false);
  assert.deepEqual(buildUpdatePayload(fix), {});
  // not the unidentified-catch case either — no real old value to test > 0
  assert.ok(!fix.edgeFlags.some((f) => f.type === 'unidentified-catch-skipped'));
});

test('totalWeight="" does NOT trigger the unidentified-catch heuristic (heuristic requires a real positive old value)', () => {
  // The unidentified-catch skip is specifically for records whose totalWeight
  // holds a real reported number with empty fishList. A blank field with
  // empty fishList has no old value to preserve, so it's just a no-op (tested
  // above), not routed through the unidentified-catch skip path.
  const data = rec({ fishList: [], fishData: [], totalWeight: '' });
  const fix = computeRecordFix(data);
  assert.ok(!fix.edgeFlags.some((f) => f.type === 'unidentified-catch-skipped'));
});

test('totalValue="" with a real fishList/price: filled in the same way as totalWeight', () => {
  const data = rec({
    fishList: [{ name: 'a', weight: 10, price: 50 }],
    totalWeight: 10,
    totalValue: '',
  });
  const fix = computeRecordFix(data);
  assert.equal(fix.oldTotalValue, undefined);
  assert.equal(fix.newTotalValue, 500);
  assert.equal(fix.valueChanged, true);
  assert.equal(buildUpdatePayload(fix).totalValue, 500);
});

test('does not fabricate a field that is truly absent (undefined) vs blank ("") — different treatment confirmed', () => {
  // A doc that predates the totalWeight field entirely (key never written)
  // must still never get the field invented — this is the pre-existing
  // "never fabricate" rule and must not regress now that blank-string
  // handling was added.
  const absentData = rec({ fishList: [{ name: 'a', weight: 10, price: 50 }] }); // no totalWeight key at all
  const absentFix = computeRecordFix(absentData);
  assert.equal(absentFix.weightChanged, false);
  assert.deepEqual(buildUpdatePayload(absentFix), {});

  const blankData = rec({ fishList: [{ name: 'a', weight: 10, price: 50 }], totalWeight: '' });
  const blankFix = computeRecordFix(blankData);
  assert.equal(blankFix.weightChanged, true); // blank IS filled in, unlike absent
  assert.equal(buildUpdatePayload(blankFix).totalWeight, 10);
});

test('missing fishList and fishData entirely (fields absent) behaves the same as empty arrays', () => {
  const data = rec({ totalWeight: 10, totalValue: 500 });
  assert.doesNotThrow(() => computeRecordFix(data));
  const fix = computeRecordFix(data);
  assert.equal(fix.newTotalWeight, 0);
  assert.equal(fix.itemCount, 0);
});

test('falls back to fishData element fields when fishList is absent (older doc shape)', () => {
  const data = rec({
    fishData: [
      { species: 'ปลาช่อน', weight: 10, price: 50 },
      { species: 'ปลาดุก', weight: 5, price: 80 },
    ],
    totalWeight: 999,
    totalValue: 1,
  });
  const fix = computeRecordFix(data);
  assert.equal(fix.itemCount, 2);
  assert.equal(fix.newTotalWeight, 15);
  assert.equal(fix.newTotalValue, 900);
});

test('fishList takes priority over fishData when both present with different weights', () => {
  const data = rec({
    fishList: [{ name: 'a', weight: 10, price: 50 }],   // authoritative: weight=10
    fishData: [{ species: 'a', weight: 999, price: 50 }], // stale/mismatched, ignored
    totalWeight: 999,
    totalValue: 49950,
  });
  const fix = computeRecordFix(data);
  assert.equal(fix.newTotalWeight, 10);
  assert.equal(fix.newTotalValue, 500);
});

test('reconcileFishItems: prefers fishList weight/price, falls back to fishData per-index', () => {
  const data = rec({
    fishList: [{ weight: 10 }, {}], // second item has no weight in fishList
    fishData: [{ weight: 999 }, { weight: 5, price: 20 }],
  });
  const items = reconcileFishItems(data);
  assert.equal(items.length, 2);
  assert.equal(items[0].weight, 10);   // fishList wins for item 0
  assert.equal(items[1].weight, 5);    // fishData fallback for item 1 (fishList[1].weight undefined)
  assert.equal(items[1].price, 20);
});

test('price=0 fish (eaten at home) contributes weight but not value', () => {
  const data = rec({
    fishList: [{ name: 'ปลาซิว', weight: 2, price: 0 }],
    totalWeight: 2,
    totalValue: 0,
  });
  const fix = computeRecordFix(data);
  assert.equal(fix.changed, false); // already correct
  assert.equal(fix.newTotalWeight, 2);
  assert.equal(fix.newTotalValue, 0);
});

test('does not invent totalWeight/totalValue when the doc never stored them', () => {
  const data = rec({ fishList: [{ name: 'a', weight: 10, price: 50 }] });
  const fix = computeRecordFix(data);
  // oldTotalWeight/oldTotalValue are undefined → weightChanged/valueChanged stay false
  // (never fabricate a field the doc never had)
  assert.equal(fix.weightChanged, false);
  assert.equal(fix.valueChanged, false);
  const upd = buildUpdatePayload(fix);
  assert.deepEqual(upd, {});
});

test('nearlyEqual treats both-missing as equal and one-missing as unequal', () => {
  assert.equal(nearlyEqual(undefined, NaN), true);
  assert.equal(nearlyEqual(5, undefined), false);
  assert.equal(nearlyEqual(5.001, 5.002), true);
  assert.equal(nearlyEqual(5, 5.5), false);
});

test('multi-fish record sums correctly and matches computeFishListTotals directly', () => {
  const fishList = [
    { name: 'a', weight: 10, price: 50 },  // 500
    { name: 'b', weight: 4, price: 20 },   // 80
    { name: 'c', weight: 2.5, price: 0 },  // eaten at home
  ];
  const data = rec({ fishList, totalWeight: 0, totalValue: 0 });
  const fix = computeRecordFix(data);
  assert.equal(fix.newTotalWeight, 16.5);
  assert.equal(fix.newTotalValue, 580);
});

test('this migration never touches fishData[].estimatedValue (separate scope from estimatedValue-fix)', () => {
  const data = rec({
    fishList: [{ name: 'a', weight: 10, price: 50 }],
    fishData: [{ species: 'a', weight: 10, price: 50, estimatedValue: 999999 /* deliberately wrong */ }],
    totalWeight: 999,
    totalValue: 1,
  });
  const fix = computeRecordFix(data);
  const upd = buildUpdatePayload(fix);
  assert.ok(!('fishData' in upd)); // estimatedValue-fix's concern, not this migration's
  assert.equal(upd.totalWeight, 10);
  assert.equal(upd.totalValue, 500);
});

// ── percentile() — BUG 2 regression: p25 (and others) must never be NaN ────

test('percentile: normal-sized array (10+ elements) returns a finite number at every quartile', () => {
  const values = [0.01, 0.02, 0.03, 0.05, 0.10, 0.10, 0.15, 0.20, 0.30, 0.50, 1.00, 1.50];
  for (const p of [25, 50, 75, 90]) {
    const result = percentile(values, p);
    assert.ok(Number.isFinite(result), `p${p} should be finite, got ${result}`);
  }
});

test('percentile: small arrays (1-3 elements) never return NaN', () => {
  assert.equal(percentile([5], 25), 5);
  assert.equal(percentile([5], 50), 5);
  assert.equal(percentile([5], 90), 5);
  const two = [1, 2];
  for (const p of [25, 50, 75, 90]) assert.ok(Number.isFinite(percentile(two, p)));
  const three = [1, 2, 3];
  for (const p of [25, 50, 75, 90]) assert.ok(Number.isFinite(percentile(three, p)));
});

test('percentile: duplicate values in the array do not break indexing', () => {
  const values = [1, 1, 1, 1, 1, 1, 1, 1, 1, 1];
  for (const p of [25, 50, 75, 90]) assert.equal(percentile(values, p), 1);
});

test('percentile: empty array returns 0, not NaN', () => {
  assert.equal(percentile([], 25), 0);
  assert.equal(percentile([], 50), 0);
});

test('percentile: BUG 2 regression — a stray NaN in the input never produces a NaN result', () => {
  // Simulates a record whose stored totalWeight was non-numeric, producing a
  // NaN delta that used to get pushed into the distribution array unfiltered.
  const values = [0.01, 0.02, 0.03, 0.05, 0.10, NaN, 0.15, 0.20, 0.30, 0.50, 1.00, 1.50, 598.00];
  for (const p of [25, 50, 75, 90]) {
    const result = percentile(values, p);
    assert.ok(Number.isFinite(result), `p${p} should be finite even with a NaN in the input, got ${result}`);
  }
});

test('percentile: array of only non-finite values returns 0, not NaN', () => {
  assert.equal(percentile([NaN, NaN, Infinity, -Infinity], 25), 0);
});

test('percentile: does not mutate the input array (order-independent for callers)', () => {
  const values = [5, 1, 3, 2, 4];
  const copy = [...values];
  percentile(values, 50);
  assert.deepEqual(values, copy);
});
