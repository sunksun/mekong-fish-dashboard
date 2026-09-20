/**
 * sensitivity-biodiversity.mjs
 * ─────────────────────────────────────────────────────────────────────────────
 * วิเคราะห์ความไวของดัชนีความหลากหลาย (Sensitivity Analysis) สำหรับบทความที่ 5
 *
 * ปัญหาที่ต้องตอบ: ปลาตะเพียนทราย 1,201 ตัว (9.6% ของจำนวนตัวทั้งหมด)
 * มาจากบันทึกเพียง 2 รายการ ผู้ทรงคุณวุฒิด้านนิเวศวิทยาจะถามว่า
 * ค่า H' และ Simpson ที่รายงานนั้นถูกขับด้วยการจับครั้งเดียวหรือไม่
 *
 * สคริปต์นี้คำนวณดัชนีภายใต้หลายสถานการณ์ แล้วเทียบให้เห็นว่าค่าขยับแค่ไหน
 * ถ้าขยับน้อย = ผลมั่นคง (robust) เขียนลงบทความได้อย่างมั่นใจ
 * ถ้าขยับมาก = ต้องรายงานทั้งสองค่าและอภิปรายข้อจำกัด
 *
 * ใช้ shannonWiener() / simpsonD() ชุดเดียวกับระบบ + เพิ่ม Hill numbers
 * ซึ่งเป็นมาตรฐานปัจจุบันสำหรับสื่อสารความหลากหลายเมื่อมีชนิดเด่น
 *
 * รัน:  node --env-file=.env.local scripts/sensitivity-biodiversity.mjs [--until 2026-06-30]
 */
import fs from 'node:fs';
import { initializeApp } from 'firebase/app';
import { getFirestore, collection, getDocs } from 'firebase/firestore';
import { getFishCount, getFishName, isExcludedOrPlaceholder, getRecordDate } from '../src/lib/firestore-helpers.js';
import {
  SIMPSON_FORM, isCountData, shannonWiener, simpsonD, speciesRichness,
} from '../src/lib/biodiversity-helpers.js';

const arg = (k) => { const i = process.argv.indexOf(k); return i > -1 ? process.argv[i + 1] : null; };
const UNTIL = arg('--until') || '2026-06-30';
const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
if (!apiKey) { console.error('Missing NEXT_PUBLIC_FIREBASE_API_KEY'); process.exit(1); }
const db = getFirestore(initializeApp({ apiKey, projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'tracking-fish-app' }));
const N = (n, p = 0) => Number(n).toLocaleString('en-US', { minimumFractionDigits: p, maximumFractionDigits: p });

const snap = await getDocs(collection(db, 'fishingRecords'));
const cut = new Date(UNTIL + 'T23:59:59');

// แปลงทุก record เป็นรูปแบบเบา ๆ ที่คำนวณซ้ำได้เร็ว
const recs = [];
for (const d of snap.docs) {
  const r = d.data();
  const t = getRecordDate(r); if (!t || t > cut) continue;
  const sp = {};
  let ind = 0;
  for (const f of r.fishList || []) {
    const n = getFishName(f); if (isExcludedOrPlaceholder(n)) continue;
    const c = getFishCount(f);
    sp[n] = (sp[n] || 0) + c; ind += c;
  }
  recs.push({
    id: d.id, date: t, sp, ind,
    weight: Number(r.totalWeight) || 0,
    gear: r.fishingGear?.name || r.gear?.name || r.method || r.gearType || '—',
    spot: r.location?.spotName || r.location?.name || r.waterSource || '—',
    // ภาพถ่ายเก็บที่ fishList[].photo (เอกพจน์) — ตรงกับที่ export-canonical-numbers.mjs นับ
    photos: (r.fishList || []).filter((f) => f.photo).length,
  });
}

const pool = (list, dropSpecies = null) => {
  const agg = {};
  for (const r of list) for (const [n, c] of Object.entries(r.sp)) {
    if (dropSpecies && n === dropSpecies) continue;
    agg[n] = (agg[n] || 0) + c;
  }
  return agg;
};

const metrics = (agg, nRec) => {
  const arr = Object.values(agg);
  const tot = arr.reduce((a, b) => a + b, 0);
  const S = speciesRichness(agg);
  const H = shannonWiener(arr);
  // ระบุสูตรชัดเจน: unbiased เมื่อเป็นจำนวนเต็มล้วน มิฉะนั้น Gini–Simpson
  const G = simpsonD(arr, isCountData(arr) ? SIMPSON_FORM.UNBIASED : SIMPSON_FORM.BIASED);
  const sumP2 = arr.reduce((s, n) => s + (n / tot) ** 2, 0);
  return {
    records: nRec, individuals: tot, S, H, G,
    hill1: Math.exp(H),                             // จำนวนชนิดที่มีผลเทียบเท่า
    hill2: sumP2 > 0 ? 1 / sumP2 : 0,               // ชนิดที่ครองพื้นที่จริง
    J: S > 1 ? H / Math.log(S) : 0,
    Mg: tot > 1 ? (S - 1) / Math.log(tot) : 0,
  };
};

// ── สถานการณ์ต่าง ๆ ────────────────────────────────────────────────────────
const sorted = [...recs].sort((a, b) => b.ind - a.ind);
const p99 = sorted[Math.floor(recs.length * 0.01)]?.ind ?? Infinity;
const jan1 = new Date('2026-01-01T00:00:00');

const SC = [
  ['A. ข้อมูลทั้งชุด (ค่าที่รายงานในเล่ม)', recs, null],
  ['B. เฉพาะช่วงเก็บข้อมูลหลัก ม.ค.-มิ.ย. 2569', recs.filter((r) => r.date >= jan1), null],
  ['C. ตัด 1 บันทึกที่มีจำนวนตัวสูงสุด', recs.filter((r) => r.id !== sorted[0].id), null],
  ['D. ตัด 5 บันทึกที่มีจำนวนตัวสูงสุด', recs.filter((r) => !sorted.slice(0, 5).some((x) => x.id === r.id)), null],
  [`E. ตัดบันทึกที่มีจำนวนตัว > P99 (${p99} ตัว)`, recs.filter((r) => r.ind <= p99), null],
  ['F. ตัดชนิดตะเพียนทรายออกทั้งหมด', recs, 'ตะเพียนทราย'],
];

const rows = SC.map(([label, list, drop]) => ({ label, ...metrics(pool(list, drop), list.length) }));
const base = rows[0];

const cols = ['สถานการณ์', 'บันทึก', 'ตัว', 'S', "H'", '1-D', 'exp(H\')', "J'", 'ΔH\'', 'Δ(1-D)'];
const w = [42, 8, 8, 6, 8, 8, 9, 7, 9, 9];
const line = (a) => a.map((v, i) => String(v).padEnd(w[i])).join(' ');
console.log(`\n══════ Sensitivity Analysis — ดัชนีความหลากหลาย (ข้อมูลถึง ${UNTIL}) ══════\n`);
console.log(line(cols));
console.log('─'.repeat(w.reduce((a, b) => a + b + 1, 0)));
for (const r of rows) {
  console.log(line([r.label, N(r.records), N(r.individuals), r.S, r.H.toFixed(3), r.G.toFixed(3),
    r.hill1.toFixed(1), r.J.toFixed(3),
    (r.H - base.H >= 0 ? '+' : '') + (r.H - base.H).toFixed(3),
    (r.G - base.G >= 0 ? '+' : '') + (r.G - base.G).toFixed(3)]));
}

// ── บันทึกที่มีจำนวนตัวสูงสุด — ให้ทีมวิจัยตรวจสอบด้วยตา ──────────────────
console.log(`\n══════ 10 บันทึกที่มีจำนวนตัวมากที่สุด (ตรวจสอบว่าเป็นข้อมูลจริงหรือพิมพ์ผิด) ══════\n`);
console.log(['วันที่', 'ตัว', 'น้ำหนัก(กก.)', 'ก./ตัว', 'เครื่องมือ', 'จุด', 'ภาพ', 'ชนิดเด่น'].join(' | '));
console.log('─'.repeat(110));
for (const r of sorted.slice(0, 10)) {
  const top = Object.entries(r.sp).sort((a, b) => b[1] - a[1])[0] || ['—', 0];
  console.log([r.date.toISOString().slice(0, 10), N(r.ind), r.weight.toFixed(2),
    r.ind > 0 ? (r.weight * 1000 / r.ind).toFixed(0) : '—',
    r.gear, r.spot, r.photos, `${top[0]} (${N(top[1])})`].join(' | '));
}

// ── Jackknife: บันทึกใดมีอิทธิพลต่อ H' มากที่สุด ───────────────────────────
console.log(`\n══════ Jackknife — บันทึกที่มีอิทธิพลต่อ H' มากที่สุด (ตัดออกทีละ 1 รายการ) ══════\n`);
const full = pool(recs);
const jack = recs.map((r) => {
  const agg = { ...full };
  for (const [n, c] of Object.entries(r.sp)) { agg[n] -= c; if (agg[n] <= 0) delete agg[n]; }
  const H = shannonWiener(Object.values(agg));
  return { r, dH: H - base.H };
}).sort((a, b) => Math.abs(b.dH) - Math.abs(a.dH));
console.log(['วันที่', 'ตัว', 'ΔH\' เมื่อตัดออก', 'เครื่องมือ', 'ชนิดเด่น'].join(' | '));
console.log('─'.repeat(85));
for (const { r, dH } of jack.slice(0, 5)) {
  const top = Object.entries(r.sp).sort((a, b) => b[1] - a[1])[0] || ['—', 0];
  console.log([r.date.toISOString().slice(0, 10), N(r.ind), (dH >= 0 ? '+' : '') + dH.toFixed(4), r.gear, `${top[0]} (${N(top[1])})`].join(' | '));
}
const maxAbs = Math.abs(jack[0].dH);
console.log(`\n  → ไม่มีบันทึกใดเปลี่ยนค่า H' ได้เกิน ${maxAbs.toFixed(4)} (${(maxAbs / base.H * 100).toFixed(2)}% ของค่า H' = ${base.H.toFixed(3)})`);
console.log(`  → ${maxAbs / base.H < 0.05 ? '✅ ผลมีความมั่นคง (robust) ไม่ถูกขับด้วยบันทึกใดบันทึกหนึ่ง' : '⚠️  ผลอ่อนไหวต่อบันทึกเดี่ยว ต้องรายงานข้อจำกัดในบทความ'}`);

const csv = [['สถานการณ์', 'จำนวนบันทึก', 'จำนวนตัว', 'S', "H'", '1-D', "exp(H')", '1/Σp²', "J'", 'Margalef d'],
  ...rows.map((r) => [r.label, r.records, r.individuals, r.S, r.H.toFixed(3), r.G.toFixed(3),
    r.hill1.toFixed(2), r.hill2.toFixed(2), r.J.toFixed(3), r.Mg.toFixed(3)])]
  .map((r) => r.map((v) => `"${v}"`).join(',')).join('\n');
fs.mkdirSync('docs', { recursive: true });
fs.writeFileSync('docs/sensitivity-biodiversity.csv', '﻿' + csv);
console.log(`\n✓ เขียน docs/sensitivity-biodiversity.csv\n`);
process.exit(0);
