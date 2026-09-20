/**
 * export-monthly-biodiversity.mjs
 * ─────────────────────────────────────────────────────────────────────────────
 * คำนวณดัชนีความหลากหลายทางชีวภาพ "รายเดือน" สำหรับตารางที่ 4.5 ในบทที่ 4
 * ใช้ฟังก์ชันชุดเดียวกับ /api/reports/biodiversity (import จาก biodiversity-helpers.js
 * โดยตรง) เพื่อให้ค่าที่พิมพ์ในเล่มตรงกับที่แดชบอร์ดแสดงเสมอ ไม่มีการคำนวณซ้ำด้วยมือ
 *
 * ผลลัพธ์: docs/monthly-biodiversity.csv + พิมพ์ตารางแบบพร้อมวางลงเล่ม
 * รัน:  node --env-file=.env.local scripts/export-monthly-biodiversity.mjs [--until 2026-06-30]
 */
import fs from 'node:fs';
import { initializeApp } from 'firebase/app';
import { getFirestore, collection, getDocs } from 'firebase/firestore';
import { getFishCount, getFishName, isExcludedOrPlaceholder, getRecordDate, toMonthKey } from '../src/lib/firestore-helpers.js';
import {
  SIMPSON_FORM, SIMPSON_FORM_LABEL, isCountData, shannonWiener, simpsonD, speciesRichness,
} from '../src/lib/biodiversity-helpers.js';

const arg = (k) => { const i = process.argv.indexOf(k); return i > -1 ? process.argv[i + 1] : null; };
const UNTIL = arg('--until') || '2026-06-30';
const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
if (!apiKey) { console.error('Missing NEXT_PUBLIC_FIREBASE_API_KEY'); process.exit(1); }
const db = getFirestore(initializeApp({ apiKey, projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'tracking-fish-app' }));
const N = (n, p = 0) => Number(n).toLocaleString('en-US', { minimumFractionDigits: p, maximumFractionDigits: p });

const snap = await getDocs(collection(db, 'fishingRecords'));
const cut = new Date(UNTIL + 'T23:59:59');
const recs = snap.docs.map((d) => d.data()).filter((r) => { const t = getRecordDate(r); return t && t <= cut; });

const byMonth = {};                 // 'YYYY-MM' → { species:{name:count}, records, weight }
const overall = {};
let overallRecs = 0, overallWeight = 0;
for (const r of recs) {
  const k = toMonthKey(getRecordDate(r));
  if (!k) continue;
  byMonth[k] ||= { species: {}, records: 0, weight: 0 };
  byMonth[k].records++; overallRecs++;
  const w = Number(r.totalWeight) || 0;
  byMonth[k].weight += w; overallWeight += w;
  for (const f of r.fishList || []) {
    const n = getFishName(f); if (isExcludedOrPlaceholder(n)) continue;
    const c = getFishCount(f);
    byMonth[k].species[n] = (byMonth[k].species[n] || 0) + c;
    overall[n] = (overall[n] || 0) + c;
  }
}

const TH = ['มกราคม','กุมภาพันธ์','มีนาคม','เมษายน','พฤษภาคม','มิถุนายน','กรกฎาคม','สิงหาคม','กันยายน','ตุลาคม','พฤศจิกายน','ธันวาคม'];
// เลือกสูตร Simpson ครั้งเดียวจากข้อมูลทั้งชุด ไม่ใช่แยกตามเดือน
// มิฉะนั้นตัวเลขในตารางเดียวกันจะมาจากสองนิยาม เทียบกันไม่ได้
const ALL_COUNTS = Object.values(overall);
const SIMPSON_USED = isCountData(ALL_COUNTS) ? SIMPSON_FORM.UNBIASED : SIMPSON_FORM.BIASED;

const rowOf = (label, sp, nRec, w) => {
  const arr = Object.values(sp);
  const ind = arr.reduce((a, b) => a + b, 0);
  return {
    label,
    S: speciesRichness(sp),
    H: shannonWiener(arr),
    D: simpsonD(arr, SIMPSON_USED),
    records: nRec,
    individuals: ind,
    weight: w,
  };
};

const keys = Object.keys(byMonth).sort();
const rows = keys.map((k) => {
  const [y, m] = k.split('-');
  return rowOf(`${TH[Number(m) - 1]} ${Number(y) + 543}`, byMonth[k].species, byMonth[k].records, byMonth[k].weight);
});
const total = rowOf(`รวม (ถึง ${UNTIL})`, overall, overallRecs, overallWeight);

const fmt = (r) => [r.label, r.S, r.H.toFixed(3), r.D.toFixed(3), r.records, r.individuals, r.weight.toFixed(2)];
const hdr = ['เดือน', 'จำนวนชนิดที่พบ (S)', "Shannon-Wiener (H')", 'Simpson (D)', 'จำนวนบันทึก', 'จำนวนตัว', 'น้ำหนักรวม (กก.)'];

const csv = [hdr, ...rows.map(fmt), fmt(total)].map((r) => r.map((v) => `"${v}"`).join(',')).join('\n');
fs.mkdirSync('docs', { recursive: true });
fs.writeFileSync('docs/monthly-biodiversity.csv', '﻿' + csv);

const w = [10, 20, 21, 12, 12, 10, 16];
const line = (a) => a.map((v, i) => String(v).padEnd(w[i])).join('| ');
console.log('\n' + line(hdr));
console.log('-'.repeat(105));
for (const r of rows) console.log(line(fmt(r)));
console.log('-'.repeat(105));
console.log(line(fmt(total)));
console.log(`\n✓ เขียน docs/monthly-biodiversity.csv (${rows.length} เดือน)`);
console.log(`  หมายเหตุ: D คำนวณด้วย ${SIMPSON_FORM_LABEL[SIMPSON_USED]} — ใช้สูตรเดียวตลอดทั้งชุดข้อมูล ทุกเดือนจึงเทียบกันได้`);
console.log(`  ตัดกุ้งและชื่อ placeholder ออกก่อนคำนวณ ตรงกับที่ /api/reports/biodiversity ทำจริง`);
process.exit(0);
