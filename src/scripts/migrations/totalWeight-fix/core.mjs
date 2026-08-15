/**
 * Shared core for the totalWeight/totalValue record-level migration.
 *
 * Commit 210a1cc (deployed) made PUT/PATCH always recompute totalWeight and
 * totalValue server-side from fishList via computeFishListTotals(), rejecting
 * whatever the client sent. Before that fix, the web edit form's "น้ำหนักปลารวม"
 * input was a free-text field independent of fishList/fishData, and the server
 * accepted it verbatim (parseFloat only) — so historical docs edited through
 * that form may still carry a totalWeight/totalValue that drifted from the
 * fishList actually saved alongside it. This module computes, per record, what
 * the corrected totalWeight/totalValue should be and diffs it against what's
 * stored.
 *
 * IMPORTANT — this is a DIFFERENT field than the estimatedValue-fix migration:
 *   - estimatedValue-fix corrects fishData[].estimatedValue (per-fish economic
 *     value) and, as a side effect, totalValue derived from summing those.
 *   - This migration corrects the RECORD-LEVEL totalWeight/totalValue fields
 *     directly, using computeFishListTotals() (sum of weight unfiltered + sum
 *     of fishItemValue(price, weight) per item) — the exact same helper the
 *     server uses in api/fishing-records/[id]/route.js PUT/PATCH.
 *   - It does NOT touch fishData[].estimatedValue at all. Run estimatedValue-fix
 *     first (or independently) if that field also needs correcting on a given doc.
 *
 * Design rules honoured here (mirrors estimatedValue-fix/core.mjs):
 *   - IDEMPOTENT: re-running produces no further change.
 *   - PURE where it counts: computeRecordFix() does no I/O, does not mutate its
 *     input, so it is trivially unit-testable against seeded fixtures.
 *   - Uses the SAME computeFishListTotals() the server uses post-210a1cc — the
 *     formula cannot drift between this migration and production.
 *   - Reads fishList first (server's authoritative source); falls back to
 *     fishData element fields (weight, and price derived the same way
 *     estimatedValue-fix does) for older docs that only carry fishData.
 */

// computeFishListTotals is authored in ESM at src/lib/fish-value.js. Import it
// directly so the migration and the server share one formula.
import { computeFishListTotals, fishItemValue } from '../../../lib/fish-value.js';

export { computeFishListTotals, fishItemValue };

// Two floats are "equal" for this purpose within a small epsilon — stored values
// may have been rounded/parsed differently over time. Weight uses a smaller
// epsilon (kg, 2 decimal places) than money would need, but 0.005 works for both
// since computeFishListTotals also rounds to 2 decimals internally.
export const EPSILON = 0.005;

export function nearlyEqual(a, b, eps = EPSILON) {
  const na = Number(a);
  const nb = Number(b);
  if (!Number.isFinite(na) && !Number.isFinite(nb)) return true; // both missing/NaN
  if (!Number.isFinite(na) || !Number.isFinite(nb)) return false;
  return Math.abs(na - nb) < eps;
}

/**
 * Percentile of a numeric array (p in [0,100]). Sorts internally, so callers
 * pass the raw (unsorted) array. Non-finite entries (NaN/±Infinity) are
 * filtered out first — a single NaN sitting in the array (e.g. from a record
 * whose stored totalWeight was a non-numeric string, so its delta computed to
 * NaN) would otherwise corrupt `Array.prototype.sort`'s ordering, since the
 * default comparator `(a,b) => a-b` returns NaN when either operand is NaN,
 * which most engines treat as "equal" and leave in a comparator-dependent
 * position — silently skewing every percentile index, not just the one that
 * happens to land on it.
 *
 * @param {number[]} values
 * @param {number} p percentile in [0, 100]
 * @returns {number} the pth percentile, or 0 if no finite values are present
 */
export function percentile(values, p) {
  const finite = values.filter((v) => Number.isFinite(v));
  if (finite.length === 0) return 0;
  const sorted = [...finite].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx];
}

/**
 * Reconcile a per-item {weight, price} array from a record's fishList/fishData,
 * for feeding into computeFishListTotals(). Prefers fishList element fields;
 * falls back to the corresponding fishData element (weight, price) when
 * fishList is absent/shorter — mirrors the fallback estimatedValue-fix/core.mjs
 * already uses for price/weight/count.
 *
 * @param {object} data raw Firestore doc data (NOT mutated)
 * @returns {Array<{weight: *, price: *}>}
 */
export function reconcileFishItems(data) {
  const fishList = Array.isArray(data.fishList) ? data.fishList : [];
  const fishData = Array.isArray(data.fishData) ? data.fishData : [];
  const len = Math.max(fishList.length, fishData.length);

  const items = [];
  for (let i = 0; i < len; i++) {
    const src = fishList[i] || {};
    const dEl = fishData[i] || {};
    const weight = src.weight !== undefined ? src.weight : dEl.weight;
    const price = src.price !== undefined ? src.price : dEl.price;
    items.push({ weight, price });
  }
  return items;
}

// Firestore-stored value that is "" (empty string), null, or a whitespace-only
// string. `Number("")` and `Number(null)` both evaluate to 0 in JS (verified:
// Number("") === 0, Number(null) === 0 — a classic JS quirk, NOT NaN) — so a
// naive `data.totalWeight === undefined ? undefined : Number(data.totalWeight)`
// silently turns "the field was written but left blank" into "the field holds
// a legitimate value of 0", which is a different claim: 0 means "someone
// measured and it was zero", blank means "no measurement was ever recorded
// here". Confirmed in production on record mFa9w1sBvs9NQEf64XZQ
// (totalWeight: "" with a real, non-empty fishList worth 1.9kg) — the field
// exists (unlike a doc that predates the totalWeight field, which has
// data.totalWeight === undefined and should never be fabricated) but carries
// no real value, and should be filled in from fishList rather than either
// treated as a meaningful old 0 or left untouched like a truly-absent field.
function isBlankStoredValue(v) {
  return v === null || (typeof v === 'string' && v.trim() === '');
}

/**
 * Parse a Firestore-stored totalWeight/totalValue field into one of three
 * states, distinguishing "field absent" from "field present but blank" from
 * "field holds an actual (possibly malformed) value":
 *   - present: false  → field key doesn't exist on the doc at all (undefined).
 *     Never fabricate this field — a very old doc that predates totalWeight.
 *   - present: true, blank: true → field exists but is "", null, or
 *     whitespace-only. No real old value to compare against, but the field IS
 *     expected to hold a number — fill it in from the recomputed total.
 *   - present: true, blank: false → field holds something else (a number, a
 *     numeric string, or a malformed string). `value` is `Number(raw)`, which
 *     may be NaN for genuinely malformed input (handled the same as before).
 *
 * @param {*} raw the raw stored field value (data.totalWeight or data.totalValue)
 * @returns {{present: boolean, blank: boolean, value: number|undefined}}
 */
export function parseStoredTotal(raw) {
  if (raw === undefined) return { present: false, blank: false, value: undefined };
  if (isBlankStoredValue(raw)) return { present: true, blank: true, value: undefined };
  return { present: true, blank: false, value: Number(raw) };
}

/**
 * Compute the corrected view of a single fishingRecords document's
 * totalWeight/totalValue.
 *
 * @param {object} data the raw Firestore doc data (NOT mutated)
 * @returns {{
 *   changed: boolean,
 *   weightChanged: boolean,
 *   valueChanged: boolean,
 *   oldTotalWeight: number|undefined,
 *   newTotalWeight: number,
 *   oldTotalValue: number|undefined,
 *   newTotalValue: number,
 *   deltaWeight: number|null,
 *   deltaValue: number|null,
 *   itemCount: number,
 *   edgeFlags: Array<{type, detail}>,
 * }}
 */
export function computeRecordFix(data) {
  const items = reconcileFishItems(data);
  const { totalWeight: newTotalWeight, totalValue: newTotalValue } = computeFishListTotals(items);

  const weightField = parseStoredTotal(data.totalWeight);
  const valueField = parseStoredTotal(data.totalValue);

  // oldTotalWeight/oldTotalValue keep their historical meaning for reporting:
  // undefined = nothing to compare against (field absent OR blank — both
  // "no real old value"). A blank field's `oldTotalWeight` is deliberately
  // left undefined here (not coerced to 0) so deltaWeight reporting doesn't
  // claim a fake "was 0, now X" — see weightChanged below for the separate
  // "blank field gets filled in" write decision.
  const oldTotalWeight = weightField.present && !weightField.blank ? weightField.value : undefined;
  const oldTotalValue = valueField.present && !valueField.blank ? valueField.value : undefined;

  const edgeFlags = [];

  // "ไม่ทราบชนิดปลา" (unidentified catch) — confirmed intentional mobile-app
  // flow: the app lets a fisher log only a total weight with NO per-species
  // fishList/fishData when they don't know what they caught. There is no
  // dedicated boolean field marking this case in the schema (verified: no
  // unidentifiedCatch/unknownSpecies-style field exists in either app's
  // Firestore writes) — this is a HEURISTIC, not ground truth from a flag.
  // The heuristic: empty fishList AND fishData, but a POSITIVE stored
  // totalWeight. A positive weight with zero fish items has no other
  // legitimate explanation once this mobile flow is confirmed to exist —
  // negative weight, by contrast, is never legitimate (no business reason
  // for negative weight regardless of species-unknown status), so it is
  // deliberately NOT covered by this heuristic and still flows through the
  // ordinary "would be zeroed" edge-case path below.
  //
  // Only totalWeight is skipped by this heuristic — totalValue is left to its
  // own normal comparison. An unidentified catch has no per-species price
  // either, so its totalValue is expected to already be 0 (no change needed
  // in the common case); if a doc's totalValue is somehow still non-zero
  // despite zero fish items, that's a separate anomaly worth still catching
  // rather than silently sheltering it under the weight heuristic.
  //
  // Records matching this heuristic are EXCLUDED from this migration entirely
  // for totalWeight (skipped, not silently zeroed) because zeroing a real
  // totalWeight the fisher actually reported would destroy meaningful data.
  // This is safe to leave alone: if someone later identifies the species and
  // edits the record through the web dashboard, that PATCH request will
  // include a populated fishList, and the server (commit 210a1cc) always
  // recomputes totalWeight/totalValue from that fishList at that point — the
  // normal edit workflow self-corrects these records without migration
  // involvement.
  const isUnidentifiedCatch =
    items.length === 0 && Number.isFinite(oldTotalWeight) && oldTotalWeight > 0;

  // A blank-but-present field ("" / null / whitespace) is filled in from the
  // recomputed total whenever that total is non-zero — the field is clearly
  // meant to hold a number and currently holds nothing meaningful, so there is
  // no "old value" to preserve or compare against; the stored fishList is the
  // only source of truth available. If the recomputed total is itself 0 (e.g.
  // items.length === 0), there's nothing worth writing — leave the blank
  // field blank rather than writing an explicit 0 the doc never asked for.
  const weightBlankNeedsFill = weightField.present && weightField.blank && newTotalWeight !== 0;
  const valueBlankNeedsFill = valueField.present && valueField.blank && newTotalValue !== 0;

  const weightChanged =
    !isUnidentifiedCatch &&
    (weightBlankNeedsFill ||
      (oldTotalWeight !== undefined && !nearlyEqual(oldTotalWeight, newTotalWeight)));
  const valueChanged =
    valueBlankNeedsFill ||
    (oldTotalValue !== undefined && !nearlyEqual(oldTotalValue, newTotalValue));

  if (isUnidentifiedCatch) {
    edgeFlags.push({
      type: 'unidentified-catch-skipped',
      detail: `fishList/fishData both empty, stored totalWeight=${oldTotalWeight} → totalWeight SKIPPED, not modified. Heuristic match for the mobile app's "ไม่ทราบชนิดปลา" (unidentified catch) flow, where only a total weight is logged with no per-species breakdown. Will self-correct via the normal PATCH edit flow (210a1cc) if fishList is added later.`,
    });
  } else if (items.length === 0 && Number.isFinite(oldTotalWeight) && oldTotalWeight !== 0) {
    // Genuinely suspicious: no fish items, but a non-zero total that does NOT
    // match the unidentified-catch heuristic (e.g. negative totalWeight,
    // which has no legitimate business explanation). Flag for human review
    // rather than silently zeroing out a real number.
    edgeFlags.push({
      type: 'no-fish-items-but-totalWeight-nonzero',
      detail: `fishList/fishData both empty but stored totalWeight=${oldTotalWeight} → would be zeroed (not the unidentified-catch pattern: weight is not positive)`,
    });
  }

  // totalValue anomaly with zero fish items is always suspicious, whether or
  // not the totalWeight side matched the unidentified-catch heuristic — an
  // unidentified catch has no per-species price, so totalValue should be 0.
  if (items.length === 0 && Number.isFinite(oldTotalValue) && oldTotalValue !== 0) {
    edgeFlags.push({
      type: 'no-fish-items-but-totalValue-nonzero',
      detail: `fishList/fishData both empty but stored totalValue=${oldTotalValue} → would be zeroed`,
    });
  }

  // Individual items with a weight that doesn't parse cleanly as a number are
  // flagged for human review. Two failure shapes, both silently mishandled by
  // parseFloat()-based code (computeFishListTotals included) if not caught here:
  //   - fully non-numeric ("abc") → parseFloat gives NaN → contributes 0
  //   - malformed-but-parseable-prefix ("0.0.6") → parseFloat gives 0 (its
  //     leading valid prefix), NOT NaN — silently "succeeds" with a wrong value
  // Only string inputs are checked; numeric weight values are always well-formed.
  //
  // A plain "does the string round-trip through String(parseFloat(x))" check is
  // too strict here: it flags perfectly valid values with trailing/leading zero
  // formatting (e.g. "1.20" → String(1.2) === "1.2" !== "1.20"), which is just a
  // display convention, not malformed data. Instead, validate the string against
  // a strict decimal-number shape — this accepts any formatting of a single valid
  // number (trailing zeros, leading zeros, optional sign) while still rejecting
  // genuinely malformed strings like double decimal points ("0.0.6") or trailing
  // non-numeric characters ("1.2abc").
  const CLEAN_NUMBER_RE = /^-?\d+(\.\d+)?$/;
  items.forEach((it, i) => {
    if (typeof it.weight === 'string' && it.weight.trim() !== '') {
      const trimmed = it.weight.trim();
      if (!CLEAN_NUMBER_RE.test(trimmed)) {
        const w = parseFloat(trimmed);
        edgeFlags.push({
          type: 'unparseable-weight',
          detail: `item[${i}] weight=${JSON.stringify(it.weight)} parses to ${w} via parseFloat, which may not reflect the intended value → verify manually`,
        });
      }
    }
  });

  return {
    changed: weightChanged || valueChanged,
    weightChanged,
    valueChanged,
    oldTotalWeight,
    newTotalWeight,
    oldTotalValue,
    newTotalValue,
    deltaWeight: oldTotalWeight === undefined ? null : (newTotalWeight - oldTotalWeight),
    deltaValue: oldTotalValue === undefined ? null : (newTotalValue - oldTotalValue),
    itemCount: items.length,
    edgeFlags,
  };
}

/**
 * Build the minimal Firestore update payload for a record fix. Only includes
 * fields that actually changed AND that the doc already stored — never
 * fabricates totalWeight/totalValue on a doc that never had them. A clean doc
 * yields an empty object, which the caller skips (idempotent, minimal writes).
 */
export function buildUpdatePayload(fix) {
  const update = {};
  if (fix.weightChanged) update.totalWeight = fix.newTotalWeight;
  if (fix.valueChanged) update.totalValue = fix.newTotalValue;
  return update;
}

// ── Admin SDK bootstrap, mirroring estimatedValue-fix/core.mjs ─────────────────
export async function getAdminDb() {
  const admin = (await import('firebase-admin')).default;
  if (!admin.apps.length) {
    const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'tracking-fish-app';
    if (process.env.FIRESTORE_EMULATOR_HOST) {
      // Emulator: no real creds needed.
      admin.initializeApp({ projectId });
    } else if (process.env.FIREBASE_SERVICE_ACCOUNT) {
      admin.initializeApp({
        credential: admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)),
      });
    } else if (process.env.FIREBASE_ADMIN_CLIENT_EMAIL && process.env.FIREBASE_ADMIN_PRIVATE_KEY) {
      admin.initializeApp({
        credential: admin.credential.cert({
          projectId,
          clientEmail: process.env.FIREBASE_ADMIN_CLIENT_EMAIL,
          privateKey: process.env.FIREBASE_ADMIN_PRIVATE_KEY.replace(/\\n/g, '\n'),
        }),
      });
    } else {
      admin.initializeApp({ projectId, credential: admin.credential.applicationDefault() });
    }
  }
  return admin.firestore();
}
