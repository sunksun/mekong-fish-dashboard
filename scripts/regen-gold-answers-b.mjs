/**
 * regen-gold-answers-b.mjs
 * ─────────────────────────────────────────────────────────────────────────────
 * คำนวณ Gold Answer หมวด B (สถิติการจับปลา, B01–B15) ใหม่จาก Firestore
 * แล้วเขียนกลับลง src/lib/evaluationQuestions.js พร้อมประทับช่วงข้อมูล snapshot
 *
 * ทำไม: ค่าชุดเดิมคำนวณจาก snapshot 2026-07-07 ซึ่งอยู่ "ก่อน" migration 2026-08-15
 *       ที่แก้ totalWeight (220 records: 7,994.43 → 6,461.77 กก.) และ
 *       estimatedValue (272 records: 1,831,717 → 714,007.63 บาท)
 *
 * แก้บั๊ก 2026-08-22 (rev.2):
 *   1. B12 เดิมอ่าน r.fishingGear ตรง ๆ ได้ "[object Object]"
 *      → ใช้ path เดียวกับ src/scripts/build-embeddings.js:414
 *   2. B13 เดิมอ่าน r.location?.name ซึ่งไม่มีในสคีมา → ได้ค่าว่าง
 *      → ใช้ fallback chain เดียวกับ build-embeddings.js:409-413
 *   3. เพิ่ม --from เพื่อกำหนดขอบล่างของช่วงศึกษา (เดิมมีแต่ --until
 *      ทำให้ B11/B15 ลากข้อมูลทดสอบย้อนถึง 2022-08 เข้ามาด้วย)
 *   4. B11 ถามรายปี (เดิมตอบรายเดือน) · B15 ถามฤดูฝน/แล้ง (เดิมตอบรายเดือน)
 *
 * รัน:  node --env-file=.env.local scripts/regen-gold-answers-b.mjs \
 *         [--from 2026-01-01] [--until 2026-06-30] [--dry]
 */
import fs from 'node:fs';
import { initializeApp } from 'firebase/app';
import { getFirestore, collection, getDocs } from 'firebase/firestore';
import { getFishCount, getFishName, isExcludedOrPlaceholder } from '../src/lib/firestore-helpers.js';
import { computeFishListTotals } from '../src/lib/fish-value.js';

const arg = (k) => { const i = process.argv.indexOf(k); return i > -1 ? process.argv[i + 1] : null; };
const dayKey = (date) => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(date);
const DRY = process.argv.includes('--dry');
const UNTIL = arg('--until') || dayKey(new Date());
const FROM = arg('--from') || '2026-01-01';
const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
if (!apiKey) { console.error('Missing NEXT_PUBLIC_FIREBASE_API_KEY — node --env-file=.env.local …'); process.exit(1); }
const db = getFirestore(initializeApp({ apiKey, projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'tracking-fish-app' }));
const toDate = (d) => (d?.toDate ? d.toDate() : d ? new Date(d) : null);
const N = (n, p = 0) => Number(n).toLocaleString('en-US', { minimumFractionDigits: p, maximumFractionDigits: p });

// field accessors — ตรงกับ src/scripts/build-embeddings.js (single source of truth)
const gearOf = (d) => (d.fishingGear?.name || d.gear?.name || d.method || d.gearType || '').toString().trim();
const spotOf = (d) => (d.location?.spotName || d.location?.name || d.waterSource || '').toString().trim();
const provinceOf = (d) => (d.location?.address?.province || d.location?.province || '').toString().trim();

const snap = await getDocs(collection(db, 'fishingRecords'));
let recs = snap.docs.map((d) => d.data());
const total0 = recs.length;
recs = recs.filter((r) => r.studyDataset !== 'historical');
if (FROM) recs = recs.filter((r) => { const dt = toDate(r.catchDate || r.date || r.timestamp); return dt && dayKey(dt) >= FROM; });
if (UNTIL) recs = recs.filter((r) => { const dt = toDate(r.catchDate || r.date || r.timestamp); return dt && dayKey(dt) <= UNTIL && dayKey(dt) < '2027-01-01'; });

const counts = {}, recCounts = {}, weights = {};
let individuals = 0, weight = 0;
const byMonth = {}, byYear = {}, byGear = {}, bySpot = {}, byProvince = {};
const bySeason = { ฝน: 0, แล้ง: 0 };
const seasonSpecies = { ฝน: {}, แล้ง: {} };
let noGear = 0, noSpot = 0, noDate = 0;
for (const r of recs) {
  // คำนวณจาก fishList ด้วย helper เดียวกับ /dashboard และ export-canonical-numbers.mjs
  weight += computeFishListTotals(r.fishList).totalWeight;
  const dt = toDate(r.date);
  let season = null;
  if (dt) {
    const m = dt.getMonth() + 1;
    byMonth[`${dt.getFullYear()}-${String(m).padStart(2, '0')}`] = (byMonth[`${dt.getFullYear()}-${String(m).padStart(2, '0')}`] || 0) + 1;
    byYear[dt.getFullYear()] = (byYear[dt.getFullYear()] || 0) + 1;
    season = (m >= 5 && m <= 10) ? 'ฝน' : 'แล้ง';   // ฤดูฝน พ.ค.–ต.ค. · ฤดูแล้ง พ.ย.–เม.ย.
    bySeason[season]++;
  } else noDate++;
  const g = gearOf(r); if (g) byGear[g] = (byGear[g] || 0) + 1; else noGear++;
  const sp = spotOf(r); if (sp) bySpot[sp] = (bySpot[sp] || 0) + 1; else noSpot++;
  const pv = provinceOf(r); if (pv) byProvince[pv] = (byProvince[pv] || 0) + 1;
  const seen = new Set();
  for (const f of r.fishList || []) {
    const n = getFishName(f); if (isExcludedOrPlaceholder(n)) continue;
    const c = getFishCount(f);
    counts[n] = (counts[n] || 0) + c; individuals += c;
    weights[n] = (weights[n] || 0) + (Number(f.weight) || 0);
    if (season) seasonSpecies[season][n] = (seasonSpecies[season][n] || 0) + c;
    if (!seen.has(n)) { recCounts[n] = (recCounts[n] || 0) + 1; seen.add(n); }
  }
}
const top = (o, k = 5) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, k);
const window = FROM ? `${FROM} ถึง ${UNTIL || 'ปัจจุบัน'}` : (UNTIL || new Date().toISOString().slice(0, 10));
const t5 = top(counts, 5), tw5 = top(weights, 5);
const src = `(คำนวณจาก Firestore ช่วงข้อมูล ${window} — regen-gold-answers-b.mjs)`;

const yrs = Object.entries(byYear).sort();
const topYear = [...yrs].sort((a, b) => b[1] - a[1])[0];
const trend = yrs.length < 2 ? 'มีข้อมูลปีเดียวจึงยังไม่สามารถระบุแนวโน้มระหว่างปีได้'
  : (yrs[yrs.length - 1][1] >= yrs[0][1] ? 'แนวโน้มเพิ่มขึ้น' : 'แนวโน้มลดลง');
const seasonTop = (s) => top(seasonSpecies[s], 3).map(([n, c]) => `${n} (${N(c)} ตัว)`).join(', ') || '—';
const wetter = bySeason['ฝน'] >= bySeason['แล้ง'] ? 'ฤดูฝน' : 'ฤดูแล้ง';

const G = {
  B01: `${N(recs.length)} ครั้ง ${src}`,
  B02: `${t5[0][0]} — อันดับ 1 จำนวน ${N(t5[0][1])} ตัว ${src}`,
  B03: `${N(individuals)} ตัว (ไม่รวมกุ้งและรายการที่ไม่ระบุชนิด) ${src}`,
  B04: `${N(weight, 2)} กิโลกรัม ${src}`,
  B05: `${N(counts['ตะเพียนทราย'] || 0)} ตัว ${src}`,
  B06: top(counts, 5).map(([n, c], i) => `อันดับ ${i + 1}: ${n} (${N(c)} ตัว)`).join(' · ') + ` ${src}`,
  B07: `${N(recCounts['ตะกาก'] || 0)} records (จำนวนตัวรวม ${N(counts['ตะกาก'] || 0)} ตัว) ${src}`,
  B08: `${(weight / individuals).toFixed(3)} กิโลกรัมต่อตัว (${N(weight, 2)} กก. ÷ ${N(individuals)} ตัว) ${src}`,
  B09: `${(individuals / recs.length).toFixed(2)} ตัวต่อการบันทึก 1 ครั้ง ${src}`,
  B10: `${top(byMonth, 1)[0]?.[0] || '—'} จำนวน ${N(top(byMonth, 1)[0]?.[1] || 0)} บันทึก ${src}`,
  B11: `รายปี — ${yrs.map(([y, v]) => `พ.ศ. ${Number(y) + 543} (ค.ศ. ${y}): ${N(v)} บันทึก`).join(' · ')} | ปีที่มากที่สุดคือ ค.ศ. ${topYear?.[0]} (${N(topYear?.[1] || 0)} บันทึก) | ${trend} ${src}`,
  B12: top(byGear, 3).map(([g, c]) => `${g} ${N(c)} ครั้ง (${(c / recs.length * 100).toFixed(1)}%)`).join(' · ') + ` ${src}`,
  B13: top(bySpot, 3).map(([s, c], i) => `อันดับ ${i + 1}: ${s} (${N(c)} บันทึก)`).join(' · ') + ` ${src}`,
  B14: `นับจำนวนตัว → ${t5.map(([n]) => n).join(', ')} | นับน้ำหนัก → ${tw5.map(([n]) => n).join(', ')} ${src}`,
  B15: `${wetter}มีการจับปลามากกว่า — ฤดูฝน (พ.ค.–ต.ค.) ${N(bySeason['ฝน'])} บันทึก · ฤดูแล้ง (พ.ย.–เม.ย.) ${N(bySeason['แล้ง'])} บันทึก | ชนิดหลักฤดูฝน: ${seasonTop('ฝน')} | ชนิดหลักฤดูแล้ง: ${seasonTop('แล้ง')} ${src}`,
};

const p = 'src/lib/evaluationQuestions.js';
let s = fs.readFileSync(p, 'utf8');
let n = 0;
for (const [id, g] of Object.entries(G)) {
  const re = new RegExp(`(\\{\\s*id: '${id}'[\\s\\S]*?goldAnswer: ')((?:[^'\\\\]|\\\\.)*)(')`);
  if (!re.test(s)) { console.warn('! ไม่พบ', id); continue; }
  s = s.replace(re, (_m, a, _old, c) => a + g.replace(/\\/g, '\\\\').replace(/'/g, "\\'") + c);
  n++;
}
if (DRY) { console.log(Object.entries(G).map(([k, v]) => `${k}: ${v}`).join('\n')); console.log(`\n(dry run — ไม่ได้เขียนไฟล์) จะแก้ ${n} ข้อ`); }
else { fs.writeFileSync(p, s); console.log(`✓ เขียน Gold Answer หมวด B ${n} ข้อ ลง ${p} (ช่วงข้อมูล ${window})`); }

console.log(`\n── สรุป ──`);
console.log(`  ทั้งคอลเลกชัน=${N(total0)} · ในช่วงที่เลือก=${N(recs.length)} · individuals=${N(individuals)} · weight=${N(weight, 2)}kg`);
console.log(`\n── ตรวจคุณภาพฟิลด์ (ต้องเป็น 0 ทั้งหมดจึงจะเชื่อ B12/B13 ได้) ──`);
console.log(`  ไม่มีเครื่องมือประมง=${N(noGear)} · ไม่มีจุดจับปลา=${N(noSpot)} · ไม่มีวันที่=${N(noDate)}`);
console.log(`\n── byGear ทั้งหมด (${Object.keys(byGear).length} ค่า) ──`);
for (const [k, v] of top(byGear, 99)) console.log(`  ${k} = ${N(v)}`);
console.log(`\n── bySpot ทั้งหมด (${Object.keys(bySpot).length} ค่า — ระบบระบุ 11 จุด) ──`);
for (const [k, v] of top(bySpot, 99)) console.log(`  ${k} = ${N(v)}`);
console.log(`\n── byProvince (สำรอง ถ้า spotName ว่าง) ──`);
for (const [k, v] of top(byProvince, 99)) console.log(`  ${k} = ${N(v)}`);
console.log(`\n── ชื่อชนิดที่สะกดใกล้กัน (อาจซ้ำซ้อน) ──`);
const names = Object.keys(counts);
const near = [];
for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) {
  const a = names[i], b = names[j];
  if (Math.abs(a.length - b.length) > 1) continue;
  let diff = 0; const L = Math.max(a.length, b.length);
  for (let k = 0; k < L; k++) if (a[k] !== b[k]) diff++;
  if (diff <= 1) near.push(`  ${a} (${N(counts[a])}) ~ ${b} (${N(counts[b])})`);
}
console.log(near.length ? near.join('\n') : '  (ไม่พบ)');
process.exit(0);
