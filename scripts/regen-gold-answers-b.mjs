/**
 * regen-gold-answers-b.mjs
 * ─────────────────────────────────────────────────────────────────────────────
 * คำนวณ Gold Answer หมวด B (สถิติการจับปลา, B01–B15) ใหม่จาก Firestore
 * แล้วเขียนกลับลง src/lib/evaluationQuestions.js พร้อมประทับวันที่ snapshot
 *
 * ทำไม: ค่าชุดเดิมคำนวณจาก snapshot 2026-07-07 ซึ่งอยู่ "ก่อน" migration 2026-08-15
 *       ที่แก้ totalWeight (220 records: 7,994.43 → 6,461.77 กก.) และ
 *       estimatedValue (272 records: 1,831,717 → 714,007.63 บาท)
 *       ทำให้ B04 (น้ำหนักรวม) และ B08 (น้ำหนักเฉลี่ยต่อตัว) ผิดแน่นอน
 *
 * รัน:  node --env-file=.env.local scripts/regen-gold-answers-b.mjs [--until 2026-06-30] [--dry]
 */
import fs from 'node:fs';
import { initializeApp } from 'firebase/app';
import { getFirestore, collection, getDocs } from 'firebase/firestore';
import { getFishCount, getFishName, isExcludedOrPlaceholder } from '../src/lib/firestore-helpers.js';

const arg = (k) => { const i = process.argv.indexOf(k); return i > -1 ? process.argv[i + 1] : null; };
const DRY = process.argv.includes('--dry');
const UNTIL = arg('--until');
const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
if (!apiKey) { console.error('Missing NEXT_PUBLIC_FIREBASE_API_KEY — node --env-file=.env.local …'); process.exit(1); }
const db = getFirestore(initializeApp({ apiKey, projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'tracking-fish-app' }));
const toDate = (d) => (d?.toDate ? d.toDate() : d ? new Date(d) : null);
const N = (n, p = 0) => Number(n).toLocaleString('en-US', { minimumFractionDigits: p, maximumFractionDigits: p });

const snap = await getDocs(collection(db, 'fishingRecords'));
let recs = snap.docs.map((d) => d.data());
if (UNTIL) { const cut = new Date(UNTIL + 'T23:59:59'); recs = recs.filter((r) => { const dt = toDate(r.date); return dt && dt <= cut; }); }

const counts = {}, recCounts = {}, weights = {};
let individuals = 0, weight = 0;
const byMonth = {}, byGear = {}, bySpot = {};
for (const r of recs) {
  weight += Number(r.totalWeight) || 0;
  const dt = toDate(r.date);
  if (dt) { const k = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`; byMonth[k] = (byMonth[k] || 0) + 1; }
  const g = (r.fishingGear || r.method || '').toString().trim(); if (g) byGear[g] = (byGear[g] || 0) + 1;
  const sp = (r.location?.name || r.locationName || '').toString().trim(); if (sp) bySpot[sp] = (bySpot[sp] || 0) + 1;
  const seen = new Set();
  for (const f of r.fishList || []) {
    const n = getFishName(f); if (isExcludedOrPlaceholder(n)) continue;
    const c = getFishCount(f);
    counts[n] = (counts[n] || 0) + c; individuals += c;
    weights[n] = (weights[n] || 0) + (Number(f.weight) || 0);
    if (!seen.has(n)) { recCounts[n] = (recCounts[n] || 0) + 1; seen.add(n); }
  }
}
const top = (o, k = 5) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, k);
const stamp = UNTIL || new Date().toISOString().slice(0, 10);
const t5 = top(counts, 5), tw5 = top(weights, 5);
const src = `(คำนวณจาก Firestore ณ snapshot ${stamp} — regen-gold-answers-b.mjs)`;

const G = {
  B01: `${N(recs.length)} ครั้ง ${src}`,
  B02: `${t5[0][0]} — อันดับ 1 จำนวน ${N(t5[0][1])} ตัว ${src}`,
  B03: `${N(individuals)} ตัว (ไม่รวมกุ้งและรายการที่ไม่ระบุชนิด) ${src}`,
  B04: `${N(weight, 2)} กิโลกรัม ${src}`,
  B05: `${N(counts['ตะเพียนทราย'] || 0)} ตัว ${src}`,
  B06: t5.map(([n, c], i) => `อันดับ ${i + 1}: ${n} (${N(c)} ตัว)`).join(' · ') + ` ${src}`,
  B07: `${N(recCounts['ตะกาก'] || 0)} records (จำนวนตัวรวม ${N(counts['ตะกาก'] || 0)} ตัว) ${src}`,
  B08: `${(weight / individuals).toFixed(3)} กิโลกรัมต่อตัว (${N(weight, 2)} กก. ÷ ${N(individuals)} ตัว) ${src}`,
  B09: `${(individuals / recs.length).toFixed(2)} ตัวต่อการบันทึก 1 ครั้ง ${src}`,
  B10: `${top(byMonth, 1)[0]?.[0] || '—'} จำนวน ${N(top(byMonth, 1)[0]?.[1] || 0)} บันทึก ${src}`,
  B11: Object.entries(byMonth).sort().map(([k, v]) => `${k}: ${N(v)}`).join(' · ') + ` ${src}`,
  B12: top(byGear, 3).map(([g, c]) => `${g} ${N(c)} ครั้ง (${(c / recs.length * 100).toFixed(1)}%)`).join(' · ') + ` ${src}`,
  B13: top(bySpot, 3).map(([s, c], i) => `อันดับ ${i + 1}: ${s} (${N(c)} บันทึก)`).join(' · ') + ` ${src}`,
  B14: `นับจำนวนตัว → ${t5.map(([n]) => n).join(', ')} | นับน้ำหนัก → ${tw5.map(([n]) => n).join(', ')} ${src}`,
  B15: `จำนวนบันทึกรายเดือน: ${Object.entries(byMonth).sort().map(([k, v]) => `${k}=${N(v)}`).join(', ')} ${src}`,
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
else { fs.writeFileSync(p, s); console.log(`✓ เขียน Gold Answer หมวด B ${n} ข้อ ลง ${p} (snapshot ${stamp})`); }
console.log(`  records=${N(recs.length)} individuals=${N(individuals)} weight=${N(weight, 2)}kg`);
process.exit(0);
