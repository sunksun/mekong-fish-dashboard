/**
 * export-species-checklist.mjs
 * ─────────────────────────────────────────────────────────────────────────────
 * สร้างบัญชีรายชื่อชนิดพันธุ์ปลาที่ "พบจริง" ในบันทึกการจับปลา สำหรับบทความที่ 5
 * โดย join กับ fish_species เพื่อดึงชื่อวิทยาศาสตร์ / วงศ์ / สถานภาพ IUCN อัตโนมัติ
 *
 * ทำไม: การกรอกด้วยมือทำให้เกิดข้อผิดพลาดเชิงอนุกรมวิธานในแบบฟอร์มเดิม (ตรวจสอบซ้ำ 2026-08-22)
 *   • "สวาย" ถูกจับคู่กับ Pangasius bocourti — ผิด สวาย = Pangasianodon hypophthalmus
 *     (Pangasius bocourti คือ "โมง") ยืนยันจาก fish_species และ FishBase/Wikipedia
 *   • เสือตอลายเล็ก ระบุวงศ์ Datnioididae — ฐานข้อมูลและ Fishes of the World 5th ed.
 *     จัด Datnioides ไว้ในวงศ์ Lobotidae
 *   • แถวเดิม "หมอช้าง/เนื้ออ่อน = Wallago attu" จับคู่ชื่อไทยผิด — ฐานข้อมูลระบุ
 *     Wallago attu = "เค้าขาว" ส่วน "หมอช้างเหยียบ" = Pristolepis fasciata (คนละชนิด)
 *   • แก้คำอธิบายเดิมที่ผมเขียนไว้ผิด: สถานภาพ VU ของ Wallago attu นั้น "ถูกต้อง"
 *     (IUCN 2019, criterion A2d) ไม่ได้เป็นของ W. micropogon ตามที่เคยสรุปไว้
 *   • แบบฟอร์มเดิมมี "เสือตอ" (Datnioides pulcher, CR) ซึ่ง "ไม่ปรากฏ" ในบันทึกจริงเลย
 *
 * ผลลัพธ์: docs/species-checklist.csv — เปิดใน Excel แล้วเติมคอลัมน์ผลการตรวจสอบ
 * รัน:  node --env-file=.env.local scripts/export-species-checklist.mjs [--from 2026-01-01] [--until 2026-06-30]
 */
import fs from 'node:fs';
import { initializeApp } from 'firebase/app';
import { getFirestore, collection, getDocs } from 'firebase/firestore';
import { getFishCount, getFishName, isExcludedOrPlaceholder } from '../src/lib/firestore-helpers.js';

const arg = (k) => { const i = process.argv.indexOf(k); return i > -1 ? process.argv[i + 1] : null; };
const UNTIL = arg('--until');
const FROM = arg('--from');
const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
if (!apiKey) { console.error('Missing NEXT_PUBLIC_FIREBASE_API_KEY'); process.exit(1); }
const db = getFirestore(initializeApp({ apiKey, projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'tracking-fish-app' }));
const toDate = (d) => (d?.toDate ? d.toDate() : d ? new Date(d) : null);

const [recSnap, spSnap] = await Promise.all(['fishingRecords', 'fish_species'].map((c) => getDocs(collection(db, c))));
let recs = recSnap.docs.map((d) => d.data());
if (UNTIL) { const cut = new Date(UNTIL + 'T23:59:59'); recs = recs.filter((r) => { const dt = toDate(r.date); return dt && dt <= cut; }); }
if (FROM) { const lo = new Date(FROM + 'T00:00:00'); recs = recs.filter((r) => { const dt = toDate(r.date); return dt && dt >= lo; }); }

// index the reference DB by every Thai/local name it knows
const ref = new Map();
for (const d of spSnap.docs) {
  const s = d.data();
  for (const k of [s.thai_name, s.common_name_thai, s.local_name]) {
    for (const part of String(k || '').split(/[,/]/)) {
      const key = part.trim(); if (key) if (!ref.has(key)) ref.set(key, s);
    }
  }
}

const counts = {}, recCounts = {}, weights = {};
for (const r of recs) {
  const seen = new Set();
  for (const f of r.fishList || []) {
    const n = getFishName(f); if (isExcludedOrPlaceholder(n)) continue;
    counts[n] = (counts[n] || 0) + getFishCount(f);
    weights[n] = (weights[n] || 0) + (Number(f.weight) || 0);
    if (!seen.has(n)) { recCounts[n] = (recCounts[n] || 0) + 1; seen.add(n); }
  }
}

const rows = Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([name, c], i) => {
  const m = ref.get(name);
  return {
    ลำดับ: i + 1,
    'ชื่อไทย/ชื่อท้องถิ่นที่บันทึก': name,
    'ชื่อวิทยาศาสตร์': m?.scientific_name || '',
    'วงศ์ (Family)': m?.family_english || '',
    'สถานภาพ IUCN': m?.iucn_status || '',
    'จำนวนตัว': c,
    'จำนวนบันทึกที่พบ': recCounts[name] || 0,
    'น้ำหนักรวม (กก.)': (weights[name] || 0).toFixed(2),
    'จับคู่ฐานข้อมูลได้': m ? 'ใช่' : 'ไม่ — ต้องตรวจสอบด้วยมือ',
    'ผลการตรวจสอบ (Confirmed/Corrected/Uncertain)': '',
    'ข้อเสนอแนะ/ค่าที่ถูกต้อง': '',
  };
});

const unmatched = rows.filter((r) => r['จับคู่ฐานข้อมูลได้'].startsWith('ไม่'));
const head = Object.keys(rows[0] || {});
const esc = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
fs.mkdirSync('docs', { recursive: true });
const OUT_PATH = FROM ? 'docs/species-checklist-jan-jun.csv' : 'docs/species-checklist.csv';
fs.writeFileSync(OUT_PATH, '﻿' + [head.join(','), ...rows.map((r) => head.map((h) => esc(r[h])).join(','))].join('\n'));
console.log(`✓ ${OUT_PATH} — ${rows.length} ชนิด (${FROM ? FROM + ' ถึง ' : ''}${UNTIL || 'ปัจจุบัน'})`);
if (unmatched.length) {
  console.log(`⚠️  จับคู่กับ fish_species ไม่ได้ ${unmatched.length} ชนิด — ต้องตรวจด้วยมือก่อนส่งผู้เชี่ยวชาญ:`);
  console.log('   ' + unmatched.map((r) => r['ชื่อไทย/ชื่อท้องถิ่นที่บันทึก']).join(', '));
}
process.exit(0);
