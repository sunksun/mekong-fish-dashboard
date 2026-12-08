// Data window for the RAG benchmark (Paper 4, Gold reference gold-2026-11-26-v2).
// While active, the chat knowledge base (src/scripts/build-embeddings.js) and the
// chat's exact count aggregation stop at this Bangkok day, so answers are scored
// against the same data as the Gold reference.
// Override with EVAL_DATA_UNTIL=YYYY-MM-DD; set EVAL_DATA_UNTIL=off after the
// evaluation (then rebuild the index) to return to live data.
const DEFAULT_UNTIL = '2026-11-26';
const raw = (typeof process !== 'undefined' && process.env?.EVAL_DATA_UNTIL) || DEFAULT_UNTIL;
export const EVAL_DATA_UNTIL = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : null;

/** true when a YYYY-MM-DD day is inside the window (or the window is off). */
export function withinEvalDataWindow(day) {
  return !EVAL_DATA_UNTIL || (typeof day === 'string' && day !== '' && day <= EVAL_DATA_UNTIL);
}

/** Cap an exclusive upper bound (YYYY-MM-DD) at the day after EVAL_DATA_UNTIL. */
export function capExclusiveMaxDate(maxDate) {
  if (!EVAL_DATA_UNTIL) return maxDate;
  const d = new Date(`${EVAL_DATA_UNTIL}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  const end = d.toISOString().slice(0, 10);
  return !maxDate || maxDate > end ? end : maxDate;
}
