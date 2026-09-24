/**
 * inspect-spot-watersource.mjs
 * ─────────────────────────────────────────────────────────────────────────────
 * ตรวจว่าบันทึกการจับปลาที่จุด "แก่งคุดคู้" (หรือจุดที่ระบุ) ระบุ "แหล่งน้ำ"
 * (waterSource) เป็นอะไรบ้าง แล้วสรุปการกระจายของค่า
 *
 * waterSource เก็บได้ 2 ที่ (schema ไม่สม่ำเสมอ mobile vs web):
 *   - location.waterSource   (web dashboard)
 *   - waterSource (root)      (mobile app reads at root level)
 * สคริปต์อ่านทั้งสองที่ตามลำดับ location.waterSource || waterSource
 *
 * จับคู่ record → จุด แบบเดียวกับ buildGisData (spotId → byId, spotName → byName)
 *
 * อ่านอย่างเดียว (client SDK) — ไม่แก้ข้อมูล
 *
 * รัน:  node --env-file=.env.local scripts/inspect-spot-watersource.mjs
 *       node --env-file=.env.local scripts/inspect-spot-watersource.mjs --spot "ดอนไข่"
 */
import { recordMatchesResearchDataset } from '../src/lib/research-period.js';
import { getRecordDate } from '../src/lib/firestore-helpers.js';
import { bangkokDateKey } from '../src/lib/fishing-analytics.js';

const argv = process.argv.slice(2);
const argValue = (f, d) => { const i = argv.indexOf(f); return i > -1 ? argv[i + 1] : d; };
const TARGET_SPOT_NAME = argValue('--spot', 'แก่งคุดคู้');

const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
if (!apiKey) throw new Error('Missing NEXT_PUBLIC_FIREBASE_API_KEY — run with: node --env-file=.env.local scripts/inspect-spot-watersource.mjs');

const { initializeApp } = await import('firebase/app');
const { getFirestore, collection, getDocs } = await import('firebase/firestore');
const db = getFirestore(initializeApp({ apiKey, projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'tracking-fish-app' }));

const [spotsSnap, recordsSnap] = await Promise.all([
  getDocs(collection(db, 'fishingSpots')),
  getDocs(collection(db, 'fishingRecords')),
]);
const spots = spotsSnap.docs.map(d => ({ ...d.data(), id: d.id }));
const records = recordsSnap.docs.map(d => ({ ...d.data(), id: d.id }));

// หา spot เป้าหมาย
const target = spots.find(s => String(s.spotName || '').trim() === TARGET_SPOT_NAME.trim());
if (!target) {
  console.log(`\n❌ ไม่พบจุด "${TARGET_SPOT_NAME}" ใน fishingSpots`);
  console.log('จุดที่มี:', spots.map(s => `"${String(s.spotName || '').trim()}"`).join(', '));
  process.exit(1);
}
console.log(`\nจุด: "${target.spotName}"  [id: ${target.id}]  ${target.location ? `(${target.location})` : ''}`);

// ── ดัชนีจุดแบบเดียวกับ buildGisData ─────────────────────────────────────────
const byName = new Map();
spots.forEach(s => { const n = String(s.spotName || '').trim(); byName.set(n, byName.has(n) ? null : s); });

const matchesTarget = (r) => {
  const spot = r.location?.spotId
    ? (r.location.spotId === target.id)
    : (byName.get(String(r.location?.spotName || '').trim())?.id === target.id);
  return spot;
};

// ── รวบรวม waterSource ของ record ที่จุดนี้ (ในชุดข้อมูลหลัก) ─────────────────
const wsCount = new Map();     // ค่า waterSource → จำนวน record
const rows = [];
let total = 0;
records.forEach(r => {
  if (!recordMatchesResearchDataset(r)) return;
  if (!matchesTarget(r)) return;
  total++;
  const raw = r.location?.waterSource ?? r.waterSource ?? '';
  const ws = String(raw).trim() || '(ว่าง)';
  wsCount.set(ws, (wsCount.get(ws) || 0) + 1);
  rows.push({
    recordId: r.id,
    date: bangkokDateKey(getRecordDate(r)) || '(ไม่มีวันที่)',
    fisher: r.fisherInfo?.name || r.fisherName || '(ไม่ระบุ)',
    waterSource: ws,
    source: r.location?.waterSource != null && String(r.location.waterSource).trim() !== '' ? 'location.waterSource'
      : (r.waterSource != null && String(r.waterSource).trim() !== '' ? 'waterSource(root)' : '—'),
  });
});

console.log(`บันทึกที่จุดนี้ (ชุดข้อมูลหลัก 2569): ${total} รายการ\n`);

if (total === 0) {
  console.log('ไม่มีบันทึกที่จุดนี้ในชุดข้อมูลหลัก\n');
  process.exit(0);
}

console.log('── การกระจายของ "แหล่งน้ำ" (waterSource) ──');
[...wsCount.entries()]
  .sort((a, b) => b[1] - a[1])
  .forEach(([ws, n]) => {
    const pct = ((n / total) * 100).toFixed(1);
    console.log(`  ${String(n).padStart(3)} รายการ (${pct.padStart(5)}%)  "${ws}"`);
  });

console.log('\n── รายการทั้งหมด ──');
console.table(rows.sort((a, b) => a.date.localeCompare(b.date)));
console.log('');
