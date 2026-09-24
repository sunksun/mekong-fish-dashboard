/**
 * inspect-jaad-fish-counts.mjs
 * ─────────────────────────────────────────────────────────────────────────────
 * ตรวจสอบว่าปลา "จาด" เป็นชนิดที่จับได้มากที่สุดจริงหรือไม่ และหา record ที่
 * จับได้จำนวนมากที่สุดในครั้งเดียว (per-fishList-item count สูงสุด)
 *
 * รวม count ทุกชนิดปลา (เฉพาะ verified === true) จาก fishingRecords ทั้งหมด
 * แล้วจัดอันดับ top 15 ชนิดที่จับรวมได้มากที่สุด + แสดงรายละเอียด record
 * ที่จับ "จาด" ได้มากที่สุดในครั้งเดียว เรียงจากมากไปน้อย
 *
 * อ่านอย่างเดียว (client SDK) — ไม่แก้ข้อมูล
 *
 * รัน:  node --env-file=.env.local scripts/inspect-jaad-fish-counts.mjs
 */
import { getRecordDate } from '../src/lib/firestore-helpers.js';
import { bangkokDateKey } from '../src/lib/fishing-analytics.js';

const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
if (!apiKey) throw new Error('Missing NEXT_PUBLIC_FIREBASE_API_KEY — run with: node --env-file=.env.local scripts/inspect-jaad-fish-counts.mjs');

const { initializeApp } = await import('firebase/app');
const { getFirestore, collection, getDocs } = await import('firebase/firestore');
const db = getFirestore(initializeApp({ apiKey, projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'tracking-fish-app' }));

function getFishCount(fish) {
  if (!fish) return 0;
  const v = fish.count ?? fish.quantity;
  if (v === '' || v == null) return null;
  const parsed = Number(v);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

const recordsSnap = await getDocs(collection(db, 'fishingRecords'));
const records = recordsSnap.docs.map(d => ({ ...d.data(), id: d.id }));

const totalsBySpecies = new Map(); // name -> { totalCount, recordCount, entries }
const jaadCatches = [];

records.forEach(r => {
  if (r.verified !== true) return;
  const fishList = r.fishData || r.fishList || [];
  if (!Array.isArray(fishList)) return;

  fishList.forEach((fish, idx) => {
    const name = (fish.species || fish.name || '').toString().trim();
    if (!name) return;
    const count = getFishCount(fish);
    if (count === null) return;

    if (!totalsBySpecies.has(name)) totalsBySpecies.set(name, { totalCount: 0, recordCount: 0 });
    const agg = totalsBySpecies.get(name);
    agg.totalCount += count;
    agg.recordCount += 1;

    if (name === 'จาด') {
      jaadCatches.push({
        recordId: r.id,
        fishIndex: idx,
        date: bangkokDateKey(getRecordDate(r)) || '(ไม่มีวันที่)',
        fisher: r.fisherInfo?.name || r.fisherName || '(ไม่ระบุ)',
        spot: r.location?.spotName || '(ไม่ระบุจุด)',
        count,
        weight: fish.weight ?? '(ไม่มี)',
        rawField: fish.count != null ? 'count' : 'quantity',
        rawValue: fish.count ?? fish.quantity,
      });
    }
  });
});

// ── Top species by total count ──────────────────────────────────────────────
const ranked = [...totalsBySpecies.entries()]
  .map(([name, agg]) => ({ name, totalCount: agg.totalCount, recordCount: agg.recordCount }))
  .sort((a, b) => b.totalCount - a.totalCount)
  .slice(0, 15);

console.log('\n── ชนิดปลาที่จับรวมได้มากที่สุด (รวม count ทุก record ที่ verified) top 15 ──\n');
console.table(ranked);

// ── จาด: every catch, largest first ─────────────────────────────────────────
jaadCatches.sort((a, b) => b.count - a.count);

console.log(`\n── บันทึกที่จับปลา "จาด" ทั้งหมด: ${jaadCatches.length} รายการ (เรียงจำนวนมาก→น้อย) ──\n`);
if (jaadCatches.length === 0) {
  console.log('ไม่พบบันทึกที่จับปลาจาด\n');
} else {
  console.table(jaadCatches);
  const top = jaadCatches[0];
  console.log(`\nครั้งที่จับได้มากที่สุด: ${top.count} ตัว — recordId ${top.recordId}, วันที่ ${top.date}, ชาวประมง ${top.fisher}, จุด ${top.spot}\n`);
}
