/**
 * inspect-unmatched-records.mjs
 * ─────────────────────────────────────────────────────────────────────────────
 * ดูรายละเอียดเต็มของบันทึกการจับปลาที่ "จับคู่จุดไม่ได้" (จาก audit-unmatched-spots.mjs)
 * เพื่อช่วยเดาว่าแต่ละบันทึกควรเป็นจุดไหน — แสดง ชาวประมง, location ทั้งก้อน,
 * เครื่องมือ, หมายเหตุ, และ fishList (ชนิด/จำนวน/น้ำหนัก)
 *
 * อ่านอย่างเดียว (client SDK) — ไม่แก้ข้อมูล
 *
 * รัน: node --env-file=.env.local scripts/inspect-unmatched-records.mjs
 *
 * รายการ id มาจากผล audit-unmatched-spots.mjs (verified · month=all · gear=all).
 * ถ้าต้องการ id ชุดอื่น แก้ ARG หรือส่งผ่าน --ids a,b,c
 */
import { getFishName } from '../src/lib/firestore-helpers.js';
import { getFishingGear } from '../src/lib/fishing-gear.js';

const DEFAULT_IDS = [
  '4PB6mTS3H3EAQF93hyPD', '9GWgZN7wbvhRq0BEYcng', '9S1LmHX6hznxUI7WZzfd',
  'HrV2gKSMCSicUCkDOMll', 'X8WobsuciZAgIfz02WEa', 'aXbtJpYIlCAolfKmhpwT',
  'dHBcOcDP48yrc0l0yVWq', 'qMKIrznG8OnmqejKwWcX', 'vGRSXp020bIZWJFBGg6D',
  'ypKbTrztSPPpYr0A7goC', 'zZ3pu0PQJLcoBXu9RNdo',
];
const argv = process.argv.slice(2);
const idsArg = (() => { const i = argv.indexOf('--ids'); return i > -1 ? argv[i + 1] : null; })();
const IDS = idsArg ? idsArg.split(',').map(s => s.trim()).filter(Boolean) : DEFAULT_IDS;

const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
if (!apiKey) throw new Error('Missing NEXT_PUBLIC_FIREBASE_API_KEY — run with: node --env-file=.env.local scripts/inspect-unmatched-records.mjs');

const { initializeApp } = await import('firebase/app');
const { getFirestore, doc, getDoc, collection, getDocs } = await import('firebase/firestore');
const db = getFirestore(initializeApp({ apiKey, projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'tracking-fish-app' }));

// รายชื่อจุดที่มีอยู่จริง (ไว้แนะนำตอนเติม)
const spotsSnap = await getDocs(collection(db, 'fishingSpots'));
const spots = spotsSnap.docs.map(d => ({ id: d.id, spotName: String(d.data().spotName || '').trim(), location: d.data().location || '' }));

const dayKey = (raw) => {
  const d = raw?.toDate ? raw.toDate() : raw ? new Date(raw) : null;
  if (!d || isNaN(d.getTime())) return '(ไม่มีวันที่)';
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
};

console.log(`\nจุดจับปลาที่มีอยู่ (${spots.length}):`);
spots.forEach(s => console.log(`  • ${s.spotName}${s.location ? ` (${s.location})` : ''}  [id: ${s.id}]`));
console.log('\n' + '═'.repeat(80));

for (const id of IDS) {
  const snap = await getDoc(doc(db, 'fishingRecords', id));
  if (!snap.exists()) { console.log(`\n[${id}] ❌ ไม่พบ record`); continue; }
  const r = snap.data();
  const gear = getFishingGear(r);
  const loc = r.location || {};

  console.log(`\n▶ ${id}   วันที่: ${dayKey(r.catchDate || r.date || r.timestamp)}   verified: ${r.verified === true}`);
  console.log(`  ชาวประมง : ${r.fisherInfo?.name || r.fisherName || '(ไม่ระบุ)'}` +
    `${r.fisherInfo?.id || r.userId ? `  [id: ${r.fisherInfo?.id || r.userId}]` : ''}`);
  console.log(`  location : spotId="${loc.spotId || ''}" spotName="${loc.spotName || ''}" ` +
    `waterSource="${loc.waterSource || r.waterSource || ''}"`);
  console.log(`             ตำบล="${loc.subDistrict || ''}" อำเภอ="${loc.district || ''}" จังหวัด="${loc.province || ''}"`);
  console.log(`  เครื่องมือ: ${gear.gearName} (${gear.gearFamily})`);
  if (r.notes) console.log(`  หมายเหตุ  : ${r.notes}`);
  const fishList = Array.isArray(r.fishList) ? r.fishList : [];
  if (!fishList.length) {
    console.log('  ปลา      : (ไม่มี fishList)');
  } else {
    console.log('  ปลา      :');
    fishList.forEach(f => {
      const nm = getFishName(f);
      const cnt = f.count ?? f.quantity ?? '-';
      const wt = f.weight ?? '-';
      const price = f.price ?? '-';
      console.log(`    - ${nm}  ×${cnt}  ${wt} กก.  ${price} บาท/กก.`);
    });
  }

  // เดาจุดจากบริบท: ถ้ามีชื่อ subDistrict/district ที่ไปตรงกับ spot.location
  const ctx = `${loc.subDistrict || ''} ${loc.district || ''} ${loc.spotName || ''}`.trim();
  if (ctx) {
    const hints = spots.filter(s => ctx && (ctx.includes(s.spotName) || (s.location && ctx.includes(s.location))));
    if (hints.length) console.log(`  💡 อาจเป็นจุด: ${hints.map(h => `"${h.spotName}"`).join(', ')}`);
  }
}
console.log('\n' + '═'.repeat(80));
console.log('หมายเหตุ: การเติมจุด แก้ที่ location.spotName (ให้ตรงชื่อจุดเป๊ะ) หรือ location.spotId');
console.log('ผ่านหน้า "ข้อมูลการจับปลา" → แก้ไข record นั้น แล้วบันทึก\n');
