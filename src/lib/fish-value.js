/**
 * Shared per-fish economic-value formula for fishingRecords.fishList[] items.
 *
 * `price` in fishList[] is baht PER KILOGRAM (บาท/กก.) — confirmed source of truth.
 * `weight` is the total kilograms for that species in the record.
 * The economic value of one fishList item is therefore price × weight.
 *
 * Historically several call sites computed price × count (count = number of fish),
 * which is wrong on two axes: price is per-kg not per-fish, and the multiplier
 * must be weight not count. This helper centralises the correct formula so those
 * sites can no longer drift apart.
 *
 * Behaviour is intentionally aligned with the already-correct aggregate paths
 * (stats/route.js, charts/route.js, fishing-records-query.js totalValue), which
 * only add value when both price and weight are finite and positive. A fish eaten
 * at home (no sale) has price 0/absent → value 0, and is thereby excluded from
 * economic totals. NOTE: this helper does NOT distinguish price=0 from a missing
 * price — that null-vs-0 concern is deliberately out of scope (Level B).
 *
 * @param {*} price  raw price (บาท/กก.); parsed with parseFloat
 * @param {*} weight raw weight (กก.);    parsed with parseFloat
 * @returns {number} price × weight, or 0 when either is falsy/non-finite/≤0
 */
export function fishItemValue(price, weight) {
  const p = parseFloat(price);
  const w = parseFloat(weight);
  if (!Number.isFinite(p) || !Number.isFinite(w) || p <= 0 || w <= 0) {
    return 0;
  }
  return p * w;
}

/**
 * Record-level totals (totalWeight, totalValue) derived from fishList[], server-side.
 *
 * totalWeight sums every item's weight unfiltered (matches POST create,
 * api/fishing-records/route.js) — no name/catalog filtering, negative/non-numeric
 * weights treated as 0. totalValue sums fishItemValue(price, weight) per item.
 *
 * Centralising this means PATCH/PUT edit no longer trust a client-supplied
 * totalWeight/totalValue that can drift from the fishList actually saved.
 *
 * @param {Array<{weight?: *, price?: *}>} fishList
 * @returns {{totalWeight: number, totalValue: number}}
 */
export function computeFishListTotals(fishList) {
  if (!Array.isArray(fishList)) return { totalWeight: 0, totalValue: 0 };
  const totalWeight = parseFloat(
    fishList.reduce((sum, f) => sum + (parseFloat(f?.weight) || 0), 0).toFixed(2)
  );
  const totalValue = parseFloat(
    fishList.reduce((sum, f) => sum + fishItemValue(f?.price, f?.weight), 0).toFixed(2)
  );
  return { totalWeight, totalValue };
}
