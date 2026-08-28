/**
 * inspect-fish-species-schema.mjs
 * ─────────────────────────────────────────────────────────────────────────────
 * สำรวจโครงสร้างข้อมูล (schema) ของ collection `fish_species` แบบ read-only
 * - ไล่ดูทุก document แล้วเก็บว่ามีฟิลด์อะไรบ้าง แต่ละฟิลด์เก็บเป็นชนิดข้อมูล (type) อะไร
 * - รองรับ field ซ้อน (nested map) โดย flatten เป็น dot-path เช่น "meta.source"
 * - รายงาน: ชื่อฟิลด์ / ชนิดข้อมูลที่เจอ (อาจมีมากกว่า 1 ชนิดถ้าข้อมูลไม่สม่ำเสมอ) /
 *           สัดส่วน document ที่มีฟิลด์นี้ / ตัวอย่างค่า
 *
 * ผลลัพธ์:
 *   - พิมพ์สรุปออกทาง console
 *   - เขียนไฟล์ docs/fish-species-schema.md (ตารางสรุป อ่านง่ายกว่า)
 *
 * รัน:  node --env-file=.env.local scripts/inspect-fish-species-schema.mjs
 *
 * หมายเหตุ: read-only ไม่มีการเขียน/แก้ไขข้อมูลใน Firestore
 */
import fs from 'node:fs';
import { initializeApp } from 'firebase/app';
import { getFirestore, collection, getDocs } from 'firebase/firestore';

const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
if (!apiKey) {
  console.error('Missing NEXT_PUBLIC_FIREBASE_API_KEY — รันด้วย: node --env-file=.env.local scripts/inspect-fish-species-schema.mjs');
  process.exit(1);
}
const db = getFirestore(initializeApp({
  apiKey,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'tracking-fish-app'
}));

function detectType(v) {
  if (v === null) return 'null';
  if (v === undefined) return 'undefined';
  if (Array.isArray(v)) {
    if (v.length === 0) return 'array<empty>';
    const elTypes = [...new Set(v.map(detectType))];
    return `array<${elTypes.join('|')}>`;
  }
  if (typeof v === 'object') {
    if (typeof v.toDate === 'function') return 'timestamp';
    if (typeof v.latitude === 'number' && typeof v.longitude === 'number' && Object.keys(v).length <= 4) return 'geopoint';
    if (typeof v.path === 'string' && typeof v.id === 'string' && v.firestore) return 'reference';
    return 'map';
  }
  return typeof v; // 'string' | 'number' | 'boolean'
}

function stringifyExample(v) {
  try {
    if (v && typeof v === 'object' && typeof v.toDate === 'function') return v.toDate().toISOString();
    const s = Array.isArray(v) || typeof v === 'object' ? JSON.stringify(v) : String(v);
    return s.length > 60 ? s.slice(0, 57) + '...' : s;
  } catch {
    return '(unstringifiable)';
  }
}

function collectFields(obj, prefix, acc) {
  for (const [k, v] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${k}` : k;
    const t = detectType(v);
    if (!acc[path]) acc[path] = { types: new Set(), count: 0, examples: [] };
    acc[path].types.add(t);
    acc[path].count += 1;
    if (acc[path].examples.length < 3) acc[path].examples.push(stringifyExample(v));
    if (t === 'map') collectFields(v, path, acc);
  }
}

const snap = await getDocs(collection(db, 'fish_species'));
console.log(`พบ ${snap.size} เอกสารใน fish_species\n`);

const acc = {};
snap.docs.forEach((d) => collectFields(d.data(), '', acc));

const totalDocs = snap.size;
const rows = Object.entries(acc)
  .map(([path, info]) => ({
    path,
    types: [...info.types].join(' | '),
    presence: `${info.count}/${totalDocs} (${Math.round((info.count / totalDocs) * 100)}%)`,
    examples: info.examples.join('  ||  ')
  }))
  .sort((a, b) => a.path.localeCompare(b.path));

console.log('ฟิลด์'.padEnd(28), 'ชนิดข้อมูล'.padEnd(20), 'สัดส่วนที่มีฟิลด์นี้');
console.log('-'.repeat(90));
rows.forEach((r) => {
  console.log(r.path.padEnd(28), r.types.padEnd(20), r.presence);
});

const md = [
  '# โครงสร้างข้อมูล collection `fish_species`',
  '',
  `สำรวจอัตโนมัติจาก ${totalDocs} เอกสารในฐานข้อมูล — รันสคริปต์นี้ใหม่ทุกครั้งที่ต้องการเช็คโครงสร้างล่าสุด`,
  '',
  '| ฟิลด์ (dot-path) | ชนิดข้อมูล | มีในกี่ document | ตัวอย่างค่า |',
  '|---|---|---|---|',
  ...rows.map((r) => `| \`${r.path}\` | ${r.types.replace(/\|/g, '\\|')} | ${r.presence} | ${r.examples.replace(/\|/g, '\\|')} |`),
  '',
  `> สร้างโดย \`scripts/inspect-fish-species-schema.mjs\` — ห้ามแก้ไฟล์นี้ด้วยมือ รันสคริปต์ใหม่แทน`,
  ''
].join('\n');

fs.mkdirSync('docs', { recursive: true });
fs.writeFileSync('docs/fish-species-schema.md', md);
console.log(`\n✓ เขียนไฟล์สรุปแล้ว: docs/fish-species-schema.md (${rows.length} ฟิลด์)`);
process.exit(0);
