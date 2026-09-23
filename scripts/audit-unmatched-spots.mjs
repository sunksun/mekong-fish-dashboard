/**
 * audit-unmatched-spots.mjs
 * ─────────────────────────────────────────────────────────────────────────────
 * ไล่หาบันทึกการจับปลาที่ "จับคู่จุดจับปลาไม่ได้" (quality.unmatched บนหน้า
 * /maps/analysis) — ตัวเลขเดียวกับที่ buildGisData รายงาน
 *
 * เหตุผลที่ record หนึ่งจับคู่จุดไม่ได้ (mirror ตรรกะใน src/lib/maps-gis.js:33):
 *   1. record ไม่มี location.spotId และชื่อ location.spotName ไม่ตรงกับ fishingSpots ใด
 *   2. ชื่อจุดตรงกับ fishingSpots ที่ "ชื่อซ้ำ" (>1 doc) → byName ตั้งเป็น null กันกำกวม
 *   3. record ไม่ได้ระบุจุดเลย (ไม่มีทั้ง spotId และ spotName)
 *
 * อ่านอย่างเดียว (client SDK) — ไม่แก้ข้อมูลใด ๆ
 *
 * รัน:
 *   node --env-file=.env.local scripts/audit-unmatched-spots.mjs
 *   node --env-file=.env.local scripts/audit-unmatched-spots.mjs --verified all   # ไม่กรอง verified
 *   node --env-file=.env.local scripts/audit-unmatched-spots.mjs --month 2026-08  # เฉพาะเดือน
 *
 * ค่าเริ่มต้นใช้ตัวกรองเดียวกับหน้า (verified=verified, month=all, gear=all) เพื่อให้
 * ตัวเลข unmatched ตรงกับที่เห็นบนหน้าเป๊ะ
 */
import { recordMatchesResearchDataset } from '../src/lib/research-period.js';
import { bangkokDateKey } from '../src/lib/fishing-analytics.js';
import { getRecordDate, getFishName, isExcludedOrPlaceholder } from '../src/lib/firestore-helpers.js';
import { getFishingGear } from '../src/lib/fishing-gear.js';

const argv = process.argv.slice(2);
const argValue = (f, d) => { const i = argv.indexOf(f); return i > -1 ? argv[i + 1] : d; };
const MONTH = argValue('--month', 'all');
const VERIFIED = argValue('--verified', 'verified'); // 'verified' | 'all'
const GEAR = argValue('--gear', 'all'); // 'all' | 'gillnet' | 'other'

const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
if (!apiKey) throw new Error('Missing NEXT_PUBLIC_FIREBASE_API_KEY — run with: node --env-file=.env.local scripts/audit-unmatched-spots.mjs');

const { initializeApp } = await import('firebase/app');
const { getFirestore, collection, getDocs } = await import('firebase/firestore');
const db = getFirestore(initializeApp({ apiKey, projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'tracking-fish-app' }));

const [spotsSnap, recordsSnap] = await Promise.all([
  getDocs(collection(db, 'fishingSpots')),
  getDocs(collection(db, 'fishingRecords')),
]);
const spots = spotsSnap.docs.map(d => ({ ...d.data(), id: d.id }));
const records = recordsSnap.docs.map(d => ({ ...d.data(), id: d.id }));

// ── สร้างดัชนีจุดแบบเดียวกับ buildGisData ──────────────────────────────────
const byId = new Map(spots.map(s => [s.id, s]));
const byName = new Map();
const nameDupes = new Set();
spots.forEach(s => {
  const name = String(s.spotName || '').trim();
  if (byName.has(name)) { byName.set(name, null); nameDupes.add(name); }
  else byName.set(name, s);
});

const today = bangkokDateKey(new Date());
let considered = 0;
const unmatched = [];

records.forEach(r => {
  if (!recordMatchesResearchDataset(r)) return;
  const day = bangkokDateKey(getRecordDate(r));
  if (!day) return;                                  // invalidDate (นับแยก, ไม่ใช่ unmatched)
  if (MONTH !== 'all' && day.slice(0, 7) !== MONTH) return;
  if (VERIFIED === 'verified' && r.verified !== true) return;
  const gear = getFishingGear(r);
  if (GEAR !== 'all' && gear.gearFamily !== GEAR) return;

  // ต้องมีปลาที่ไม่ใช่ placeholder/กุ้ง อย่างน้อย 1 (record ที่ fishList ว่างจะไม่นับ
  // unmatched เพราะ buildGisData return ก่อนถึงจุดจับคู่ก็ต่อเมื่อ !spot — ลำดับจริง
  // คือจับคู่จุดก่อน แล้วค่อยเช็ค fish; ดังนั้น unmatched นับ "หลังผ่านตัวกรองทั้งหมด")
  considered++;

  const spotName = String(r.location?.spotName || '').trim();
  const spot = r.location?.spotId ? byId.get(r.location.spotId) : byName.get(spotName);
  if (spot) return; // matched → ไม่รายงาน

  // วินิจฉัยสาเหตุ
  let reason;
  if (!r.location?.spotId && !spotName) reason = 'ไม่ได้ระบุจุด (ไม่มีทั้ง spotId และ spotName)';
  else if (r.location?.spotId && !byId.get(r.location.spotId)) reason = `spotId "${r.location.spotId}" ไม่มีใน fishingSpots`;
  else if (nameDupes.has(spotName)) reason = `ชื่อจุด "${spotName}" ซ้ำใน fishingSpots (>1 doc) → กำกวม`;
  else reason = `ชื่อจุด "${spotName}" ไม่ตรงกับ fishingSpots ใด (สะกด/เว้นวรรคต่าง?)`;

  const fishNames = (Array.isArray(r.fishList) ? r.fishList : [])
    .map(getFishName).filter(n => !isExcludedOrPlaceholder(n));

  unmatched.push({
    recordId: r.id,
    date: day,
    fisher: r.fisherInfo?.name || r.fisherName || '(ไม่ระบุ)',
    spotId: r.location?.spotId || '',
    spotName: spotName || '(ว่าง)',
    verified: r.verified === true,
    fishCount: fishNames.length,
    reason,
  });
});

// ── รายงาน ──────────────────────────────────────────────────────────────────
console.log(`\nตัวกรอง: verified=${VERIFIED} · month=${MONTH} · gear=${GEAR}`);
console.log(`จุดจับปลาทั้งหมด: ${spots.length} · บันทึกที่ผ่านตัวกรอง: ${considered}`);
console.log(`จับคู่จุดไม่ได้ (unmatched): ${unmatched.length}\n`);

if (nameDupes.size) {
  console.log(`⚠️  ชื่อจุดที่ซ้ำใน fishingSpots: ${[...nameDupes].map(n => `"${n}"`).join(', ')}\n`);
}

// จัดกลุ่มตามสาเหตุ + ชื่อจุด เพื่อให้เห็นว่าต้องแก้อะไร
const bySpotName = new Map();
unmatched.forEach(u => {
  const key = `${u.spotName} · ${u.reason}`;
  bySpotName.set(key, (bySpotName.get(key) || 0) + 1);
});
console.log('สรุปตามชื่อจุด/สาเหตุ:');
[...bySpotName.entries()].sort((a, b) => b[1] - a[1]).forEach(([k, n]) => console.log(`  ${n} รายการ — ${k}`));

console.log('\nรายการทั้งหมด:');
console.table(unmatched.map(u => ({
  recordId: u.recordId, date: u.date, spotName: u.spotName,
  spotId: u.spotId || '-', ปลา: u.fishCount, verified: u.verified, สาเหตุ: u.reason,
})));

// เทียบชื่อจุดใน record กับชื่อที่มีจริง เพื่อช่วยหาตัวที่ "ใกล้เคียง"
const spotNames = spots.map(s => String(s.spotName || '').trim()).filter(Boolean);
const missingNames = [...new Set(unmatched.map(u => u.spotName).filter(n => n && n !== '(ว่าง)'))];
if (missingNames.length) {
  console.log('\nชื่อจุดใน record ที่หาไม่เจอ — เทียบกับชื่อที่มีจริงใน fishingSpots:');
  missingNames.forEach(mn => {
    const near = spotNames.filter(sn => sn.includes(mn) || mn.includes(sn) || sn.replace(/\s/g, '') === mn.replace(/\s/g, ''));
    console.log(`  "${mn}"  →  ${near.length ? `ใกล้เคียง: ${near.map(n => `"${n}"`).join(', ')}` : 'ไม่พบชื่อใกล้เคียง'}`);
  });
}
console.log('');
