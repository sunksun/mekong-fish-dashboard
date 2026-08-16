/**
 * Shared core for the estimatedValue = price × weight migration.
 *
 * Level A patch (deployed) fixed compute-on-read/write via fishItemValue().
 * Historical fishingRecords docs still carry fishData[].estimatedValue computed
 * with the old price × count bug (persisted through PUT/PATCH edit-save and the
 * sync-fish-data admin route). This module computes, per record, what the
 * corrected fishData[] / totalValue should be and diffs it against what's stored.
 *
 * Design rules honoured here:
 *   - IDEMPOTENT: re-running produces no further change (we compare against the
 *     already-correct target; a corrected doc diffs clean).
 *   - PURE where it counts: computeRecordFix() does no I/O and no mutation of its
 *     input, so it is trivially unit-testable against seeded fixtures.
 *   - Uses the SAME fishItemValue() the app uses — the formula cannot drift.
 *   - Scope is ONLY the price×weight formula. It never touches `usage`, and never
 *     tries to distinguish price=0 from missing price (that is Level B).
 *
 * NOTE on `price` corruption (task item 7): the old round-trip bug
 * (page.js:681 `price = estimatedValue / quantity`) could have written a wrong
 * per-fish `price` back into fishList[]. We DETECT and REPORT suspicious prices
 * but NEVER auto-correct them — recovering the original per-kg price from a
 * corrupted value is a policy decision, not a mechanical fix.
 */

// fishItemValue is authored in ESM at src/lib/fish-value.js. Import it directly so
// the migration and the app share one formula. (Run scripts with node's ESM.)
import { fishItemValue } from '../../../lib/fish-value.js';

export { fishItemValue };

// Two floats are "equal" for money purposes within a cent. Firestore stores JS
// numbers; recomputing 50 * 10 is exact, but stored values may be rounded, so we
// treat |a-b| < EPSILON as no-change to stay idempotent and avoid churn writes.
export const EPSILON = 0.005;

export function nearlyEqual(a, b, eps = EPSILON) {
  const na = Number(a);
  const nb = Number(b);
  if (!Number.isFinite(na) && !Number.isFinite(nb)) return true; // both missing/NaN
  if (!Number.isFinite(na) || !Number.isFinite(nb)) return false;
  return Math.abs(na - nb) < eps;
}

/**
 * Compute the corrected view of a single fishingRecords document.
 *
 * @param {object} data  the raw Firestore doc data (NOT mutated)
 * @returns {{
 *   changed: boolean,
 *   newFishData: Array|undefined,   // corrected fishData[]; undefined if no fishData present
 *   oldTotalValue: number|undefined,
 *   newTotalValue: number,
 *   items: Array<{                   // per-fish diff rows (for reporting)
 *     index, name, price, weight, count,
 *     oldEstimatedValue, newEstimatedValue, delta,
 *     coincidentallyEqual: boolean,  // old already matched new (maybe hand-fixed)
 *   }>,
 *   edgeFlags: Array<{index, name, type, detail}>,   // human-review, not auto-fixed
 *   priceSuspects: Array<{index, name, price, weight, count, reason}>, // round-trip corruption
 * }}
 */
export function computeRecordFix(data, opts = {}) {
  const speciesPriceStats = opts.speciesPriceStats || null; // Map<name,{median}> optional

  // Source of truth for value is fishList[] (price/weight/count live there).
  // fishData[] is the derived, persisted array we are correcting. If a doc has
  // fishData we rewrite it element-wise; we align by index (same contract the app
  // uses — PUT/PATCH enforce equal lengths of fishList & fishData).
  const fishList = Array.isArray(data.fishList) ? data.fishList : [];
  const fishData = Array.isArray(data.fishData) ? data.fishData : null;

  const items = [];
  const edgeFlags = [];
  const priceSuspects = [];

  // Prefer fishList for the authoritative price/weight/count. Fall back to the
  // fishData element when fishList is absent (older docs), reading its own fields.
  const len = fishList.length || (fishData ? fishData.length : 0);

  const newFishData = fishData ? fishData.map((el) => ({ ...el })) : undefined;
  let newTotalValue = 0;

  for (let i = 0; i < len; i++) {
    const src = fishList[i] || {};
    const dEl = fishData ? fishData[i] || {} : {};

    // Read price/weight/count from fishList first, else from fishData element.
    const price = src.price !== undefined ? src.price : dEl.price;
    const weight = src.weight !== undefined ? src.weight : (dEl.weight);
    const count = src.count !== undefined ? src.count
                : (dEl.quantity !== undefined ? dEl.quantity : dEl.count);
    const name = src.name || dEl.species || dEl.name || '(unnamed)';

    const newEstimatedValue = fishItemValue(price, weight);
    const oldEstimatedValue = fishData ? Number(dEl.estimatedValue) : undefined;

    newTotalValue += newEstimatedValue;

    if (newFishData) {
      newFishData[i] = { ...newFishData[i], estimatedValue: newEstimatedValue };
    }

    const p = parseFloat(price);
    const w = parseFloat(weight);
    const c = parseInt(count);

    const row = {
      index: i,
      name,
      price: Number.isFinite(p) ? p : null,
      weight: Number.isFinite(w) ? w : null,
      count: Number.isFinite(c) ? c : null,
      oldEstimatedValue: oldEstimatedValue,
      newEstimatedValue,
      delta: oldEstimatedValue === undefined ? null : (newEstimatedValue - oldEstimatedValue),
      coincidentallyEqual:
        oldEstimatedValue !== undefined && nearlyEqual(oldEstimatedValue, newEstimatedValue),
    };
    items.push(row);

    // ── Edge cases to FLAG (never auto-fix) ──────────────────────────────────
    // weight missing/0/NaN but count > 0 → data likely incomplete: new value is 0
    // but there really were fish caught, so 0 may under-report.
    if ((!Number.isFinite(w) || w <= 0) && Number.isFinite(c) && c > 0) {
      edgeFlags.push({
        index: i, name, type: 'weight-missing-but-count-positive',
        detail: `weight=${weight}, count=${c} → newEstimatedValue forced to 0`,
      });
    }
    // price present but weight present and value is 0 for another reason
    if (Number.isFinite(p) && p > 0 && (!Number.isFinite(w) || w <= 0)) {
      edgeFlags.push({
        index: i, name, type: 'price-present-weight-absent',
        detail: `price=${p} but weight=${weight}; economic value cannot be computed`,
      });
    }

    // ── price round-trip corruption suspects (task item 7) — REPORT ONLY ──────
    // The old edit round-trip could have written price = estimatedValue/count,
    // i.e. a per-fish number, which for count>1 is far below the true per-kg price.
    // Heuristic: price is abnormally low vs the species median (if provided).
    if (speciesPriceStats && Number.isFinite(p) && p > 0) {
      const stat = speciesPriceStats.get(name);
      if (stat && Number.isFinite(stat.median) && stat.median > 0) {
        const ratio = p / stat.median;
        if (ratio < 0.4) {
          priceSuspects.push({
            index: i, name, price: p, weight: Number.isFinite(w) ? w : null,
            count: Number.isFinite(c) ? c : null,
            reason: `price ${p} is ${(ratio * 100).toFixed(0)}% of species median ${stat.median} — possible per-fish (÷count) corruption from old round-trip bug`,
          });
        }
      }
    }
  }

  const oldTotalValue = data.totalValue === undefined ? undefined : Number(data.totalValue);

  // A record is "changed" if any persisted estimatedValue differs, or the stored
  // totalValue differs from the recomputed one (and the doc actually stores it).
  const fishDataChanged = fishData
    ? items.some((r) => !nearlyEqual(r.oldEstimatedValue, r.newEstimatedValue))
    : false;
  const totalValueChanged =
    oldTotalValue !== undefined && !nearlyEqual(oldTotalValue, newTotalValue);

  return {
    changed: fishDataChanged || totalValueChanged,
    fishDataChanged,
    totalValueChanged,
    newFishData,
    oldTotalValue,
    newTotalValue,
    items,
    edgeFlags,
    priceSuspects,
  };
}

/**
 * Build the minimal Firestore update payload for a record fix. Only includes
 * fields that actually changed, so a clean doc yields an empty object (which the
 * caller skips) — keeping the migration idempotent and writes minimal.
 */
export function buildUpdatePayload(fix) {
  const update = {};
  if (fix.fishDataChanged && fix.newFishData) update.fishData = fix.newFishData;
  // Only rewrite totalValue if the doc already stored one (don't invent the field)
  // AND it changed. Recompute from corrected estimatedValues for consistency.
  if (fix.totalValueChanged) update.totalValue = fix.newTotalValue;
  return update;
}

// ── Admin SDK bootstrap, mirroring src/lib/firebase-admin.js credential order ──
// Supports FIRESTORE_EMULATOR_HOST for tests (admin SDK auto-detects it).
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

/**
 * Compute per-species price median from all records — used to flag round-trip
 * price corruption. Pure over the array of {data} docs. Excludes non-positive
 * prices (eaten-at-home / missing) so the median reflects real market prices.
 */
export function buildSpeciesPriceStats(records) {
  const byName = new Map();
  for (const { data } of records) {
    const fishList = Array.isArray(data.fishList) ? data.fishList : [];
    for (const f of fishList) {
      const name = f.name || '';
      const p = parseFloat(f.price);
      if (!name || !Number.isFinite(p) || p <= 0) continue;
      if (!byName.has(name)) byName.set(name, []);
      byName.get(name).push(p);
    }
  }
  const stats = new Map();
  for (const [name, arr] of byName) {
    arr.sort((a, b) => a - b);
    const mid = Math.floor(arr.length / 2);
    const median = arr.length % 2 ? arr[mid] : (arr[mid - 1] + arr[mid]) / 2;
    stats.set(name, { median, n: arr.length });
  }
  return stats;
}
