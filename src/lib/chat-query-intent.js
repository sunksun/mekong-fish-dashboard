/**
 * Pure query-intent helpers for the AI chat route (/api/chat).
 *
 * Extracted out of the route so the decision logic can be unit-tested without
 * pulling in next/server, Firebase or Gemini. The route imports these; it must
 * not keep private copies.
 */

import {
  PRIMARY_STUDY_BE_YEAR,
  intersectWithPrimaryStudyRange,
} from './research-period.js';

// Questions asking for a count/total should be answered from a real
// aggregation query, not summed from whatever chunks similarity search
// happened to retrieve (see docs/audit/QA_CHAT_COUNT_VERIFICATION_PROMPT.md).
//
// A phrase that is missing here is not a crash — the question just falls back to
// top-k retrieval, where the prompt has to hedge ("ตัวอย่างบางส่วน ไม่ใช่ยอดรวม").
// So the cost of a miss is a vaguer answer, and the cost of a false positive is
// one extra Firestore aggregation whose numbers are still correct. That asymmetry
// is why this errs towards matching: "เท่าไหร่/เท่าไร" after a verb of getting,
// "ทั้งปี", and unit-counting words all count as asking for a total.
//
// Kept as alternations of literal Thai rather than a cleverer pattern so the
// list stays greppable and each phrase is covered by a case in the test file.
export const COUNT_INTENT_RE = new RegExp([
  'กี่ตัว',
  'กี่ครั้ง',
  'กี่กิโล',      // กี่กิโล, กี่กิโลกรัม
  'กี่ กก',
  'จับได้กี่',
  'รวมกี่',
  'จำนวนรวม',
  'ยอดรวม',
  'รวมทั้งหมด',
  'น้ำหนักรวม',
  'มีทั้งหมด',
  'ทั้งปี',
  'ได้เท่าไ',     // จับได้เท่าไหร่ / จับได้เท่าไร / ได้เท่าไหร่
  'ทั้งหมดเท่าไ',
  'รวมเท่าไ',
  'เท่าใด',
].join('|'));

// Questions asking for the total number of DISTINCT SPECIES ("แม่น้ำโขงมีปลากี่ชนิด")
// are a different question from COUNT_INTENT_RE above, which is about catch
// counts/weights for ONE named species ("แค้วัวจับได้กี่ตัว"). Species-count
// questions have no species name to extract, so they need their own
// aggregate (fish_species collection size, not a fishingRecords scan) —
// see getTotalSpeciesCount() in fishAggregation.js.
//
// Checked BEFORE COUNT_INTENT_RE in the route so "กี่ชนิด" doesn't fall
// through to the catch-count path (which requires extracting a species name
// and would silently no-op here, leaving the question to bare RAG retrieval
// — the exact gap this pattern closes).
export const SPECIES_COUNT_INTENT_RE = /กี่ชนิด|จำนวนชนิด|มีปลากี่สายพันธุ์/;

export const DEFAULT_PERIOD_LABEL = `ข้อมูลหลักปี พ.ศ. ${PRIMARY_STUDY_BE_YEAR}`;

/**
 * Best-effort year filter extracted from the question text. Supports an
 * explicit ค.ศ. (2000-2099) or พ.ศ. (2500-2599) 4-digit year, or the
 * relative words "ปีนี้" / "ปีที่แล้ว" / "ปีก่อน". Returns null (no filter
 * → all-time) if nothing recognizable is found.
 */
export function detectYearRange(text) {
  const ceMatch = text.match(/\b(20\d{2})\b/);
  if (ceMatch) {
    const y = Number(ceMatch[1]);
    return { minDate: `${y}-01-01`, maxDate: `${y + 1}-01-01`, label: `ปี ค.ศ. ${y}` };
  }
  const beMatch = text.match(/\b(25\d{2})\b/);
  if (beMatch) {
    const y = Number(beMatch[1]) - 543;
    return { minDate: `${y}-01-01`, maxDate: `${y + 1}-01-01`, label: `ปี พ.ศ. ${beMatch[1]}` };
  }
  if (text.includes('ปีนี้')) {
    const y = new Date().getFullYear();
    return { minDate: `${y}-01-01`, maxDate: `${y + 1}-01-01`, label: `ปีนี้ (${y})` };
  }
  if (text.includes('ปีที่แล้ว') || text.includes('ปีก่อน')) {
    const y = new Date().getFullYear() - 1;
    return { minDate: `${y}-01-01`, maxDate: `${y + 1}-01-01`, label: `ปีที่แล้ว (${y})` };
  }
  return null;
}

/**
 * Decide which date window a structured aggregate should be computed over.
 *
 * The aggregate is always clamped to the primary study window (พ.ศ. 2569).
 * When the question asks about a period that lies ENTIRELY outside that window
 * — "ปี 2567", "ปีที่แล้ว", a future year — the clamp collapses to an empty
 * range (minDate >= maxDate) and every aggregate over it returns 0. Reporting
 * that 0 as a verified total is wrong: the records exist, they are just out of
 * the research scope. So we return inScope:false instead and let the caller
 * tell the model to explain the scope rather than answer "0 ตัว".
 *
 * @param {string} text  the user's question
 * @returns {{ inScope: boolean, requestedLabel: string|null, range: {minDate: string, maxDate: string}|null, periodLabel: string|null }}
 */
export function resolveAggregateScope(text) {
  const requested = detectYearRange(text);
  const range = intersectWithPrimaryStudyRange(requested?.minDate, requested?.maxDate);
  const requestedLabel = requested?.label ?? null;

  if (range.minDate >= range.maxDate) {
    return { inScope: false, requestedLabel, range: null, periodLabel: null };
  }

  return {
    inScope: true,
    requestedLabel,
    range,
    periodLabel: requestedLabel || DEFAULT_PERIOD_LABEL,
  };
}
