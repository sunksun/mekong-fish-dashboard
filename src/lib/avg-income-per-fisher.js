import { fishItemValue } from './fish-value.js';
import { isVerified } from './firestore-helpers.js';

/**
 * Bangkok (UTC+7) year-month key "YYYY-MM" for a Date, independent of the
 * server/browser's local timezone — avoids off-by-one-month errors near
 * UTC month boundaries.
 *
 * @param {Date} date
 * @returns {string} e.g. "2026-08"
 */
export function bangkokYearMonth(date) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(date);
  const year = parts.find(p => p.type === 'year').value;
  const month = parts.find(p => p.type === 'month').value;
  return `${year}-${month}`;
}

/**
 * Extract a JS Date from a fishingRecords doc's date field, following the
 * fallback order catchDate || date || timestamp. Supports Firestore
 * Timestamp (.toDate()), JS Date, and anything Date() can parse.
 *
 * @param {object} record
 * @returns {Date|null} null when missing/unparseable
 */
export function extractRecordDate(record) {
  const raw = record?.catchDate || record?.date || record?.timestamp;
  if (!raw) return null;
  const d = typeof raw?.toDate === 'function' ? raw.toDate() : new Date(raw);
  if (isNaN(d?.getTime?.())) return null;
  return d;
}

/**
 * รายได้เฉลี่ยสะสมต่อชาวประมง ตั้งแต่ข้อมูลแรกจนถึงวันสุดท้ายของเดือนก่อนหน้า
 * (ไม่รวมเดือนปัจจุบัน) — คำนวณจาก fishingRecords ที่ verified แล้วเท่านั้น
 *
 * รายได้ต่อรายการ = sum(fishItemValue(price, weight)) ของ fishList
 * ตัวหาร = จำนวนชาวประมงไม่ซ้ำ (fisherInfo.id || userId) ที่มีรายการเข้าเงื่อนไข
 * รายการที่ระบุตัวชาวประมงไม่ได้จะไม่ถูกนำมารวมทั้งตัวเศษและตัวหาร
 *
 * @param {Array<object>} records fishingRecords docs (plain data, not snapshots)
 * @param {Date} referenceDate ใช้กำหนด "เดือนปัจจุบัน" (default: now)
 * @returns {{ totalIncome: number, fisherCount: number, avgIncomePerFisher: number }}
 */
export function computeAvgIncomePerFisherBeforeCurrentMonth(records, referenceDate = new Date()) {
  const currentMonthKey = bangkokYearMonth(referenceDate);

  let totalIncome = 0;
  const fisherIds = new Set();

  for (const record of records || []) {
    if (!record || !isVerified(record)) continue;

    const recDate = extractRecordDate(record);
    if (!recDate) continue;

    const recMonthKey = bangkokYearMonth(recDate);
    if (recMonthKey >= currentMonthKey) continue; // ตัดเดือนปัจจุบันและอนาคตออก

    const fisherId = record?.fisherInfo?.id || record?.userId;
    if (!fisherId) continue; // ระบุตัวไม่ได้ → ไม่นับทั้งตัวหารและรายได้

    const recordIncome = (record.fishList || []).reduce(
      (sum, fish) => sum + fishItemValue(fish?.price, fish?.weight),
      0
    );

    totalIncome += recordIncome;
    fisherIds.add(fisherId);
  }

  const fisherCount = fisherIds.size;
  const avgIncomePerFisher = fisherCount > 0 ? totalIncome / fisherCount : 0;

  return { totalIncome, fisherCount, avgIncomePerFisher };
}
