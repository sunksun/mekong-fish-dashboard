/**
 * audit-record-totals.mjs
 * ─────────────────────────────────────────────────────────────────────────────
 * เทียบฟิลด์สรุประดับ record (totalWeight, estimatedValue/totalValue) กับค่าที่
 * คำนวณใหม่จาก fishList ด้วย computeFishListTotals (helper เดียวกับ /dashboard)
 *
 * ที่มา 2026-09-20: หลังเปลี่ยน export-canonical-numbers.mjs ให้คำนวณจาก fishList
 * มูลค่ารวมกระโดดจาก 287,761 → 790,986 บาท (น้ำหนักต่างแค่ 21.8 กก.)
 * สคริปต์นี้บอกว่าส่วนต่างมาจาก record แบบไหน ก่อนตัดสินใจว่าตัวเลขไหนถูก
 *
 * รัน:  node --env-file=.env.local scripts/audit-record-totals.mjs [--from 2026-01-01] [--top 20]
 * อ่านอย่างเดียว ไม่แก้อะไรใน Firestore
 */
import { initializeApp } from 'firebase/app';
import { getFirestore, collection, getDocs } from 'firebase/firestore';
import { computeFishListTotals, fishItemValue } from '../src/lib/fish-value.js';
import { getFishCount } from '../src/lib/firestore-helpers.js';

const argValue = (n) => { const i = process.argv.indexOf(n); return i > -1 ? process.argv[i + 1] : null; };
const dayKey = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const FROM = argValue('--from') || '2026-01-01';
const TOP = Number(argValue('--top') || 20);
const toDate = (d) => (d?.toDate ? d.toDate() : d ? new Date(d) : null);
const fmt = (n) => Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
if (!apiKey) { console.error('Missing NEXT_PUBLIC_FIREBASE_API_KEY — run with: node --env-file=.env.local …'); process.exit(1); }
const db = getFirestore(initializeApp({ apiKey, projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'tracking-fish-app' }));

const snap = await getDocs(collection(db, 'fishingRecords'));
let records = snap.docs.map((d) => ({ _id: d.id, ...d.data() }))
  .filter((r) => r.studyDataset !== 'historical')
  .filter((r) => { const dt = toDate(r.catchDate || r.date || r.timestamp); return dt && dayKey(dt) >= FROM && dayKey(dt) < '2027-01-01'; });

// จำแนกสาเหตุของส่วนต่างมูลค่า ต่อ record
const buckets = {
  match:        { label: 'ตรงกัน (|Δ| ≤ 1 บาท)', n: 0, stored: 0, computed: 0 },
  missing:      { label: 'ไม่มีฟิลด์ estimatedValue/totalValue เลย', n: 0, stored: 0, computed: 0 },
  storedZero:   { label: 'ฟิลด์เป็น 0 แต่ fishList มีราคา', n: 0, stored: 0, computed: 0 },
  priceCount:   { label: 'ฟิลด์ = Σ ราคา×จำนวนตัว (สูตรเก่า)', n: 0, stored: 0, computed: 0 },
  priceOnly:    { label: 'ฟิลด์ = Σ ราคา (ไม่คูณอะไร)', n: 0, stored: 0, computed: 0 },
  partial:      { label: 'ฟิลด์น้อยกว่าค่าคำนวณ (สาเหตุอื่น)', n: 0, stored: 0, computed: 0 },
  over:         { label: 'ฟิลด์มากกว่าค่าคำนวณ', n: 0, stored: 0, computed: 0 },
};
const near = (a, b) => Math.abs(a - b) <= Math.max(1, Math.abs(b) * 0.005);
const rows = [];
let weightMismatch = 0, weightDelta = 0;

for (const r of records) {
  const { totalWeight, totalValue } = computeFishListTotals(r.fishList);
  const storedW = Number(r.totalWeight);
  if (Number.isFinite(storedW) && Math.abs(storedW - totalWeight) > 0.01) { weightMismatch++; weightDelta += storedW - totalWeight; }

  const rawV = r.estimatedValue ?? r.totalValue;
  const storedV = Number(rawV) || 0;
  const list = Array.isArray(r.fishList) ? r.fishList : [];
  const sumPriceCount = list.reduce((s, f) => { const p = parseFloat(f?.price); return s + (p > 0 ? p * getFishCount(f) : 0); }, 0);
  const sumPrice = list.reduce((s, f) => { const p = parseFloat(f?.price); return s + (p > 0 ? p : 0); }, 0);

  let key;
  if (rawV == null) key = 'missing';
  else if (near(storedV, totalValue)) key = 'match';
  else if (storedV === 0 && totalValue > 0) key = 'storedZero';
  else if (near(storedV, sumPriceCount)) key = 'priceCount';
  else if (near(storedV, sumPrice)) key = 'priceOnly';
  else if (storedV < totalValue) key = 'partial';
  else key = 'over';

  const b = buckets[key]; b.n++; b.stored += storedV; b.computed += totalValue;
  if (key !== 'match') rows.push({
    id: r._id, date: dayKey(toDate(r.catchDate || r.date || r.timestamp)), key,
    stored: storedV, computed: totalValue, delta: totalValue - storedV,
    items: list.length,
    sample: list.slice(0, 3).map((f) => `${(f?.name || f?.commonName || '?')}:p=${f?.price ?? '-'} w=${f?.weight ?? '-'} c=${f?.count ?? f?.quantity ?? '-'}`).join(' | '),
    fields: Object.keys(r).filter((k) => /value|price|income/i.test(k)).join(','),
  });
}

const totS = Object.values(buckets).reduce((s, b) => s + b.stored, 0);
const totC = Object.values(buckets).reduce((s, b) => s + b.computed, 0);
console.log(`records=${records.length} (from ${FROM})  stored=${fmt(totS)}  computed=${fmt(totC)}  Δ=${fmt(totC - totS)} บาท`);
console.log(`น้ำหนัก: record ที่ totalWeight ≠ Σ fishList.weight = ${weightMismatch} รายการ, Σ(stored−computed) = ${fmt(weightDelta)} กก.\n`);
console.log('── สาเหตุของส่วนต่างมูลค่า ──');
for (const b of Object.values(buckets)) {
  if (!b.n) continue;
  console.log(`  ${b.label.padEnd(44)} ${String(b.n).padStart(5)} รายการ   stored=${fmt(b.stored).padStart(14)}  computed=${fmt(b.computed).padStart(14)}  Δ=${fmt(b.computed - b.stored)}`);
}
rows.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
console.log(`\n── ${TOP} record ที่ส่วนต่างมากที่สุด ──`);
for (const x of rows.slice(0, TOP)) {
  console.log(`  ${x.date} ${x.id} [${x.key}] stored=${fmt(x.stored)} computed=${fmt(x.computed)} Δ=${fmt(x.delta)} items=${x.items} fields=${x.fields}`);
  console.log(`      ${x.sample}`);
}
console.log(`\nฟิลด์ที่พบใน record (นับ): ${JSON.stringify(Object.entries(records.reduce((m, r) => { for (const k of Object.keys(r)) if (/value|price/i.test(k)) m[k] = (m[k] || 0) + 1; return m; }, {})))}`);
