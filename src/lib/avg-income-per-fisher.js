import { fishItemValue } from './fish-value.js';
import { isVerified } from './firestore-helpers.js';

const THAI_MONTHS_FULL = [
  'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
  'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม',
];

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
 * เดือนก่อนหน้าเดือนปัจจุบัน (Asia/Bangkok) เป็น key "YYYY-MM"
 * เช่น referenceDate อยู่ในเดือนมกราคม 2570 (Bangkok) → คืน "2569-12" ... แต่ค่าปีเป็น ค.ศ.
 * ดังนั้นตัวอย่างจริง: อ้างอิงกันยายน 2026 → คืน "2026-08"; อ้างอิงมกราคม 2027 → คืน "2026-12"
 *
 * @param {Date} referenceDate
 * @returns {string} "YYYY-MM"
 */
export function bangkokPreviousYearMonth(referenceDate = new Date()) {
  const currentKey = bangkokYearMonth(referenceDate);
  const [year, month] = currentKey.split('-').map(Number);
  const prevMonthDate = new Date(Date.UTC(year, month - 1 - 1, 1)); // month is 1-indexed in the key
  const prevYear = prevMonthDate.getUTCFullYear();
  const prevMonth = String(prevMonthDate.getUTCMonth() + 1).padStart(2, '0');
  return `${prevYear}-${prevMonth}`;
}

/**
 * แปลง "YYYY-MM" (ค.ศ.) → ชื่อเดือนไทยเต็ม + ปี พ.ศ. เช่น "สิงหาคม 2569"
 *
 * @param {string} yearMonthKey "YYYY-MM"
 * @returns {string}
 */
export function formatThaiYearMonthFull(yearMonthKey) {
  const [year, month] = yearMonthKey.split('-').map(Number);
  const monthName = THAI_MONTHS_FULL[month - 1] || '';
  return `${monthName} ${year + 543}`;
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
 * รายได้เฉลี่ยต่อชาวประมง เฉพาะข้อมูลของ "เดือนก่อนหน้าเดือนปัจจุบัน" เท่านั้น
 * (ไม่สะสม ไม่รวมเดือนปัจจุบัน ไม่รวมเดือนที่เก่ากว่าเดือนก่อนหน้า) — คำนวณจาก
 * fishingRecords ที่ verified แล้วเท่านั้น โดยขอบเขตเดือนอิง Asia/Bangkok
 *
 * รายได้ต่อรายการ = sum(fishItemValue(price, weight)) ของ fishList
 * ตัวหาร = จำนวนชาวประมงไม่ซ้ำ (fisherInfo.id || userId) ที่มีรายการเข้าเงื่อนไขในเดือนก่อนหน้า
 * รายการที่ระบุตัวชาวประมงไม่ได้จะไม่ถูกนำมารวมทั้งตัวเศษและตัวหาร
 *
 * ค่าเริ่มต้นนับเฉพาะ record ที่ verified แล้ว (`verifiedOnly: true`)
 * หน้า dashboard ส่ง `verifiedOnly: false` เพื่อให้การ์ดนี้นับชุดเดียวกับการ์ดอื่น
 * ทุกใบบนหน้า (น้ำหนักรวม/มูลค่ารวม/จำนวนครั้ง นับทุก record ในชุดข้อมูลหลัก
 * เหมือน scripts/export-canonical-numbers.mjs) — เดิมการ์ดนี้ใบเดียวกรอง verified
 * ทำให้ตัวเลขบนหน้าเดียวกันมาจากสองเกณฑ์โดยไม่มีอะไรบอกผู้ใช้
 *
 * @param {Array<object>} records fishingRecords docs (plain data, not snapshots)
 * @param {Date} referenceDate ใช้กำหนด "เดือนปัจจุบัน" (default: now)
 * @param {{ verifiedOnly?: boolean }} [options]
 * @returns {{ totalIncome: number, fisherCount: number, avgIncomePerFisher: number, previousMonthKey: string }}
 */
export function computeAvgIncomePerFisherForPreviousMonth(records, referenceDate = new Date(), options = {}) {
  const { verifiedOnly = true } = options;
  const previousMonthKey = bangkokPreviousYearMonth(referenceDate);

  let totalIncome = 0;
  const fisherIds = new Set();

  for (const record of records || []) {
    if (!record) continue;
    if (verifiedOnly && !isVerified(record)) continue;

    const recDate = extractRecordDate(record);
    if (!recDate) continue;

    const recMonthKey = bangkokYearMonth(recDate);
    if (recMonthKey !== previousMonthKey) continue; // เฉพาะเดือนก่อนหน้าเท่านั้น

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

  return { totalIncome, fisherCount, avgIncomePerFisher, previousMonthKey };
}
