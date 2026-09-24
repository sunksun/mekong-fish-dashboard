/**
 * inspect-fractional-fish-counts.mjs
 * ─────────────────────────────────────────────────────────────────────────────
 * หา record/รายการปลาที่ "จำนวนปลา" (count/quantity, หน่วย "ตัว") เป็นทศนิยม
 * แทนที่จะเป็นเลขจำนวนเต็ม — ตรงกับ quality.fractionalCounts ที่หน้า
 * "สรุปปลาตามจุดจับ" (/reports/spots) แจ้งเตือน (คำนวณโดย
 * src/app/api/fishing-records/summary/route.js:145)
 *
 * ใช้ตรวจสอบเฉพาะ record ที่ route เดียวกันนับรวม: verified === true และอยู่ใน
 * ชุดข้อมูลหลัก (recordMatchesResearchDataset) — เพื่อให้ตัวเลขที่พบตรงกับ
 * ที่หน้ารายงานแจ้ง
 *
 * อ่านอย่างเดียว (client SDK) — ไม่แก้ข้อมูล
 *
 * รัน:  node --env-file=.env.local scripts/inspect-fractional-fish-counts.mjs
 */
import { recordMatchesResearchDataset } from '../src/lib/research-period.js';
import { getRecordDate } from '../src/lib/firestore-helpers.js';
import { bangkokDateKey } from '../src/lib/fishing-analytics.js';

const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
if (!apiKey) throw new Error('Missing NEXT_PUBLIC_FIREBASE_API_KEY — run with: node --env-file=.env.local scripts/inspect-fractional-fish-counts.mjs');

const { initializeApp } = await import('firebase/app');
const { getFirestore, collection, getDocs } = await import('firebase/firestore');
const db = getFirestore(initializeApp({ apiKey, projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'tracking-fish-app' }));

// Mirror of getFishCount() in src/app/api/fishing-records/summary/route.js —
// kept identical so this script flags exactly the same fish entries.
function getFishCount(fish) {
  if (!fish) return 0;
  const v = fish.count ?? fish.quantity;
  if (v === '' || v == null) return null;
  const parsed = Number(v);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

const recordsSnap = await getDocs(collection(db, 'fishingRecords'));
const records = recordsSnap.docs.map(d => ({ ...d.data(), id: d.id }));

const found = [];
records.forEach(r => {
  if (r.verified !== true) return;
  if (!recordMatchesResearchDataset(r)) return;

  (r.fishList || []).forEach((fish, idx) => {
    const count = getFishCount(fish);
    if (count === null) return;
    if (!Number.isInteger(count)) {
      found.push({
        recordId: r.id,
        fishIndex: idx,
        date: bangkokDateKey(getRecordDate(r)) || '(ไม่มีวันที่)',
        fisher: r.fisherInfo?.name || r.fisherName || '(ไม่ระบุ)',
        fishName: fish.name || fish.commonName || '(ไม่ระบุชื่อ)',
        rawField: fish.count != null ? 'count' : 'quantity',
        rawValue: fish.count ?? fish.quantity,
        parsedCount: count,
      });
    }
  });
});

console.log(`\nพบรายการปลาที่ "จำนวนปลา" เป็นทศนิยม: ${found.length} รายการ\n`);

if (found.length === 0) {
  console.log('ไม่พบรายการที่มีปัญหา\n');
  process.exit(0);
}

console.table(found);
console.log('\nแก้ไขได้ที่หน้า /fishing/records → เปิดรายการ (recordId ด้านบน) → แก้ไข → ปรับจำนวนปลาของรายการชื่อที่ตรงกันให้เป็นเลขจำนวนเต็ม\n');
