/**
 * export-fish-species.mjs
 * ─────────────────────────────────────────────────────────────────────────────
 * Export ทั้ง collection `fish_species` (ฐานข้อมูลชนิดพันธุ์อ้างอิงของระบบ) ออกเป็น
 * CSV เพื่อเอาไปเทียบชื่อปลากับหนังสือ/เอกสารอ้างอิง (เช่น PDF) ด้วยมือ
 *
 * ต่างจาก export-species-checklist.mjs ตรงที่สคริปต์นี้ export "ทุกชนิด" ที่มีอยู่ใน
 * fish_species ตรงๆ (ไม่ join กับ fishingRecords ไม่กรองว่าเคยจับได้จริงหรือไม่)
 *
 * ผลลัพธ์: docs/fish-species-export.csv — เปิดใน Excel/Google Sheets แล้วเทียบชื่อ
 * รัน:  node --env-file=.env.local scripts/export-fish-species.mjs
 */
import fs from 'node:fs';
import { initializeApp } from 'firebase/app';
import { getFirestore, collection, getDocs } from 'firebase/firestore';

const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
if (!apiKey) { console.error('Missing NEXT_PUBLIC_FIREBASE_API_KEY — รันด้วย: node --env-file=.env.local scripts/export-fish-species.mjs'); process.exit(1); }
const db = getFirestore(initializeApp({ apiKey, projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'tracking-fish-app' }));

const snap = await getDocs(collection(db, 'fish_species'));
console.log(`พบ ${snap.size} ชนิดใน fish_species`);

// คอลัมน์หลักที่มีประโยชน์สุดสำหรับเทียบชื่อ วางไว้ก่อน ตามด้วยฟิลด์อื่นๆ ที่เจอจริงในข้อมูล
// (ดึงชื่อคอลัมน์แบบไดนามิกจากข้อมูลจริง กันพลาดถ้ามีฟิลด์ที่ไม่ได้คาดไว้)
const PRIORITY_FIELDS = ['thai_name', 'local_name', 'common_name_thai', 'scientific_name', 'iucn_status', 'group', 'habitat', 'distribution', 'sample_source'];
const allFieldsSet = new Set();
const rows = snap.docs.map((d) => {
  const data = d.data();
  Object.keys(data).forEach((k) => allFieldsSet.add(k));
  return { id: d.id, ...data };
});
const extraFields = [...allFieldsSet].filter((f) => !PRIORITY_FIELDS.includes(f)).sort();
const head = ['id', ...PRIORITY_FIELDS, ...extraFields];

const stringify = (v) => {
  if (v === null || v === undefined) return '';
  if (typeof v === 'object' && v?.toDate) return v.toDate().toISOString(); // Firestore Timestamp
  if (Array.isArray(v)) return v.join(' | ');
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
};
const esc = (v) => { const s = stringify(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

const csv = [head.join(','), ...rows.map((r) => head.map((h) => esc(r[h])).join(','))].join('\n');
fs.mkdirSync('docs', { recursive: true });
fs.writeFileSync('docs/fish-species-export.csv', '﻿' + csv); // BOM กันตัวอักษรไทยเพี้ยนตอนเปิดใน Excel

console.log(`✓ เขียนไฟล์แล้ว: docs/fish-species-export.csv (${rows.length} แถว, ${head.length} คอลัมน์)`);
console.log(`  คอลัมน์: ${head.join(', ')}`);
process.exit(0);
