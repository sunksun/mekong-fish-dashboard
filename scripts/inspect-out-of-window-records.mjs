/**
 * inspect-out-of-window-records.mjs
 * ─────────────────────────────────────────────────────────────────────────────
 * ตรวจสอบ "บันทึกที่อยู่นอกช่วงศึกษา" (date < 2026-01-01) ก่อนตัดสินใจว่า
 * ช่วงข้อมูลอย่างเป็นทางการของโครงการคือ 1,320 (≤30 มิ.ย.) หรือ 1,272 (ม.ค.–มิ.ย. 2569)
 *
 * ทำไม: 48 บันทึกที่ต่างกันนั้นมีน้ำหนักรวม 578.90 กก. = 12.06 กก./บันทึก
 *       ขณะที่บันทึกปี 2569 เฉลี่ย 3.78 กก./บันทึก (หนักกว่า 3.2 เท่า)
 *       ถ้าเป็นข้อมูลทดสอบระหว่างพัฒนาแอป การนับรวมจะทำให้ B04/B08 และ
 *       ตัวเลขในบทที่ 4 เพี้ยนอย่างเป็นระบบ
 *
 * รัน:  node --env-file=.env.local scripts/inspect-out-of-window-records.mjs [--from 2026-01-01]
 */
import { initializeApp } from 'firebase/app';
import { getFirestore, collection, getDocs } from 'firebase/firestore';

const arg = (k) => { const i = process.argv.indexOf(k); return i > -1 ? process.argv[i + 1] : null; };
const FROM = arg('--from') || '2026-01-01';
const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
if (!apiKey) { console.error('Missing NEXT_PUBLIC_FIREBASE_API_KEY'); process.exit(1); }
const db = getFirestore(initializeApp({ apiKey, projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'tracking-fish-app' }));
const toDate = (d) => (d?.toDate ? d.toDate() : d ? new Date(d) : null);
const N = (n, p = 0) => Number(n).toLocaleString('en-US', { minimumFractionDigits: p, maximumFractionDigits: p });

const [recSnap, userSnap] = await Promise.all(
  ['fishingRecords', 'users'].map((c) => getDocs(collection(db, c))));
const users = new Map(userSnap.docs.map((d) => [d.id, d.data()]));
const uname = (id) => { const u = users.get(id); return u ? `${u.displayName || u.name || u.email || '?'} [${u.role || '?'}]` : `(ไม่พบผู้ใช้ ${id || '—'})`; };

const lo = new Date(FROM + 'T00:00:00');
const hi = new Date('2026-06-30T23:59:59');
const rows = recSnap.docs.map((d) => ({ id: d.id, ...d.data() }));

const inW = rows.filter((r) => { const t = toDate(r.date); return t && t >= lo && t <= hi; });
const out = rows.filter((r) => { const t = toDate(r.date); return t && t < lo; });

console.log(`\n═══ บันทึกก่อน ${FROM} — จำนวน ${out.length} รายการ ═══\n`);
const hdr = ['วันที่', 'น้ำหนัก(กก.)', 'ชนิด', 'ตัว', 'จุด', 'เครื่องมือ', 'verified', 'ภาพ', 'ผู้บันทึก'];
console.log(hdr.join(' | '));
console.log('-'.repeat(120));
const byUser = {}, byYear = {};
for (const r of out.sort((a, b) => toDate(a.date) - toDate(b.date))) {
  const t = toDate(r.date);
  const nSp = (r.fishList || []).length;
  const nInd = (r.fishList || []).reduce((s, f) => s + (Number(f.count ?? f.quantity ?? 1) || 0), 0);
  const nImg = (r.images || r.photos || []).length + (r.fishList || []).reduce((s, f) => s + ((f.images || f.photos || []).length), 0);
  console.log([
    t.toISOString().slice(0, 10),
    (Number(r.totalWeight) || 0).toFixed(2),
    nSp, nInd,
    r.location?.spotName || r.location?.name || '—',
    r.fishingGear?.name || r.gear?.name || r.method || '—',
    r.verified === true ? 'true' : String(r.verified),
    nImg,
    uname(r.userId),
  ].join(' | '));
  byUser[r.userId] = (byUser[r.userId] || 0) + 1;
  byYear[t.getFullYear()] = (byYear[t.getFullYear()] || 0) + 1;
}

const sum = (a, f) => a.reduce((s, r) => s + (f(r) || 0), 0);
const wOut = sum(out, (r) => Number(r.totalWeight)), wIn = sum(inW, (r) => Number(r.totalWeight));
console.log(`\n═══ เปรียบเทียบ ═══`);
console.log(`  ในช่วง ${FROM}–2026-06-30 : ${N(inW.length)} บันทึก · ${N(wIn, 2)} กก. · เฉลี่ย ${(wIn / inW.length).toFixed(2)} กก./บันทึก`);
console.log(`  ก่อน ${FROM}              : ${N(out.length)} บันทึก · ${N(wOut, 2)} กก. · เฉลี่ย ${(wOut / (out.length || 1)).toFixed(2)} กก./บันทึก`);
console.log(`  → บันทึกนอกช่วงหนักกว่า ${((wOut / (out.length || 1)) / (wIn / inW.length)).toFixed(2)} เท่า`);
console.log(`\n  แยกตามปี: ${Object.entries(byYear).sort().map(([y, v]) => `${y}=${v}`).join(' · ')}`);
console.log(`\n  แยกตามผู้บันทึก:`);
for (const [u, c] of Object.entries(byUser).sort((a, b) => b[1] - a[1])) console.log(`    ${c} บันทึก — ${uname(u)}`);

// ผู้บันทึกเหล่านี้มีบันทึกในช่วงศึกษาด้วยหรือไม่ (ถ้าไม่มีเลย = น่าจะเป็นบัญชีทดสอบ)
console.log(`\n  ผู้บันทึกนอกช่วง มีบันทึกในช่วงศึกษาด้วยหรือไม่:`);
for (const u of Object.keys(byUser)) {
  const c = inW.filter((r) => r.userId === u).length;
  console.log(`    ${uname(u)} → ในช่วงศึกษา ${c} บันทึก ${c === 0 ? '⚠️  ไม่มีเลย (น่าจะเป็นบัญชีทดสอบ)' : ''}`);
}

// ชนิดพันธุ์ที่ "พบเฉพาะ" ในบันทึกนอกช่วง — ตัดออกแล้ว S จะลดลงกี่ชนิด
const spOf = (list) => new Set((list || []).flatMap((r) => (r.fishList || []).map((f) => (f.name || f.commonName || '').trim()).filter(Boolean)));
const sIn = spOf(inW), sOut = spOf(out);
const only = [...sOut].filter((n) => !sIn.has(n));
console.log(`\n  ชนิดที่พบเฉพาะในบันทึกนอกช่วง (${only.length} ชนิด): ${only.join(', ') || '(ไม่มี)'}`);
console.log(`  → ถ้าตัดบันทึกนอกช่วงออก species richness จะลดลง ${only.length} ชนิด\n`);
process.exit(0);
