/**
 * export-canonical-numbers.mjs
 * ─────────────────────────────────────────────────────────────────────────────
 * สร้าง docs/CANONICAL_NUMBERS.md — ชุดตัวเลขอ้างอิงกลางชุดเดียวของโครงการ 4825905
 * ทุกบทความและทุกแบบประเมินต้องอ้างอิงจากไฟล์นี้เท่านั้น
 *
 * ที่มา: การตรวจสอบ 2026-08 พบตัวเลขเดียวกันขัดแย้งกันข้ามบทความ 16 จุด
 *        เพราะแต่ละฉบับใช้ snapshot คนละชุด
 *
 * รัน:  node --env-file=.env.local scripts/export-canonical-numbers.mjs [--until 2026-06-30]
 *       --until  จำกัดเฉพาะบันทึกที่มี date <= วันที่กำหนด (ใช้ตรึง snapshot ของบทความ)
 */
import fs from 'node:fs';
import { initializeApp } from 'firebase/app';
import { getFirestore, collection, getDocs } from 'firebase/firestore';
import {
  getFishCount, getFishName, getFishWeight, isExcludedOrPlaceholder, isVerified,
} from '../src/lib/firestore-helpers.js';
import {
  SIMPSON_FORM, SIMPSON_FORM_LABEL, isCountData, shannonWiener, simpsonD,
} from '../src/lib/biodiversity-helpers.js';
import { computeFishListTotals } from '../src/lib/fish-value.js';

const argValue = (name) => { const i = process.argv.indexOf(name); return i > -1 ? process.argv[i + 1] : null; };
const dayKey = (date) => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(date);
const argUntil = argValue('--until') || dayKey(new Date());
const argFrom = argValue('--from') || '2026-01-01';
const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
if (!apiKey) { console.error('Missing NEXT_PUBLIC_FIREBASE_API_KEY — run with: node --env-file=.env.local …'); process.exit(1); }
const db = getFirestore(initializeApp({ apiKey, projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'tracking-fish-app' }));

const toDate = (d) => (d?.toDate ? d.toDate() : d ? new Date(d) : null);
const fmt = (n, p = 2) => Number(n).toLocaleString('en-US', { minimumFractionDigits: p, maximumFractionDigits: p });

const [recSnap, spSnap, userSnap, spotSnap] = await Promise.all(
  ['fishingRecords', 'fish_species', 'users', 'fishingSpots'].map((c) => getDocs(collection(db, c)))
);

let records = recSnap.docs.map((d) => ({ _id: d.id, ...d.data() }));
const totalBeforeCut = records.length;
records = records.filter((r) => r.studyDataset !== 'historical');
if (argFrom) {
  records = records.filter((r) => { const dt = toDate(r.catchDate || r.date || r.timestamp); return dt && dayKey(dt) >= argFrom; });
}
if (argUntil) records = records.filter((r) => {
  const dt = toDate(r.catchDate || r.date || r.timestamp);
  return dt && dayKey(dt) <= argUntil && dayKey(dt) < '2027-01-01';
});

// ── records ────────────────────────────────────────────────────────────────
const verified = records.filter(isVerified).length;
const withPhoto = records.filter((r) => (r.fishList || []).some((f) => f.photo)).length;
// น้ำหนัก/มูลค่า: คำนวณใหม่จาก fishList ด้วย helper เดียวกับหน้า /dashboard
// (computeFishListTotals = Σ weight, Σ price×weight) แทนการอ่านฟิลด์ totalWeight /
// estimatedValue ที่เก็บระดับ record — ฟิลด์เหล่านั้นเคยถูกบันทึกด้วยสูตร price×count
// และต้อง migrate ย้อนหลัง ถ้าอ่านตรง ๆ ตัวเลขในเอกสารนี้กับบน dashboard จะไม่ตรงกัน
// ตัวเลขที่เก็บไว้ยังรายงานคู่กันเพื่อให้เห็นว่าเบี่ยงจากค่าคำนวณเท่าไร
const totalWeight = records.reduce((s, r) => s + computeFishListTotals(r.fishList).totalWeight, 0);
const totalValue = records.reduce((s, r) => s + computeFishListTotals(r.fishList).totalValue, 0);
const storedWeight = records.reduce((s, r) => s + (Number(r.totalWeight) || 0), 0);
const storedValue = records.reduce((s, r) => s + (Number(r.estimatedValue ?? r.totalValue) || 0), 0);
// ชาวประมง: ระบุตัวด้วย fisherInfo.id ก่อน แล้วค่อย userId — ลำดับเดียวกับ /dashboard
const activeFishers = new Set(records.map((r) => r.fisherInfo?.id || r.userId).filter(Boolean)).size;

// ── biodiversity (ตัดกุ้ง + placeholder เหมือนที่ /api/reports/biodiversity ทำ) ──
const counts = {};
let individuals = 0, individualsRaw = 0;
for (const r of records) for (const f of r.fishList || []) {
  const n = getFishName(f), c = getFishCount(f);
  individualsRaw += c;
  if (isExcludedOrPlaceholder(n)) continue;
  counts[n] = (counts[n] || 0) + c; individuals += c;
}
const arr = Object.values(counts);
// สูตร Simpson ต้องระบุชัดเจนและใช้สูตรเดียวทั้งชุด เพราะสองสูตรให้ค่าต่างกัน
const SIMPSON_USED = isCountData(arr) ? SIMPSON_FORM.UNBIASED : SIMPSON_FORM.BIASED;
const S = arr.length, H = shannonWiener(arr), D1 = simpsonD(arr, SIMPSON_USED);
const J = S > 1 ? H / Math.log(S) : 0;
const Mg = individuals > 1 ? (S - 1) / Math.log(individuals) : 0;
const top15 = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 15);

// ── species reference DB ───────────────────────────────────────────────────
const species = spSnap.docs.map((d) => d.data());
const famSet = new Set(species.map((s) => (s.family_english || '').trim()).filter(Boolean));
const iucn = {}; for (const s of species) { const k = (s.iucn_status || '').trim() || '(ว่าง)'; iucn[k] = (iucn[k] || 0) + 1; }
const famCount = {}; for (const s of species) { const k = (s.family_english || '').trim(); if (k) famCount[k] = (famCount[k] || 0) + 1; }
const topFam = Object.entries(famCount).sort((a, b) => b[1] - a[1]).slice(0, 10);
const alien = Object.entries(iucn).filter(([k]) => k.startsWith('Alien')).reduce((s, [, v]) => s + v, 0);
const threat = ['CR', 'EN', 'VU'].map((k) => [k, iucn[k] || 0]);

const stamp = new Date().toISOString();
const md = `# CANONICAL_NUMBERS — ชุดตัวเลขอ้างอิงกลาง โครงการ 4825905

> สร้างอัตโนมัติโดย \`scripts/export-canonical-numbers.mjs\` — **ห้ามแก้ด้วยมือ**
> รันใหม่ทุกครั้งที่ข้อมูลเปลี่ยน แล้ว commit ไฟล์นี้พร้อมกัน
>
> * เวลาที่รัน: \`${stamp}\`
> * ขอบเขต snapshot: \`${argFrom} <= date ${argUntil ? `<= ${argUntil}` : '< 2027-01-01'}\` (ข้อมูลหลักปี พ.ศ. 2569)
> * บันทึกทั้งฐานข้อมูลขณะรัน: ${totalBeforeCut.toLocaleString()} รายการ

## 1. ชุดข้อมูลบันทึกการจับปลา

| รายการ | ค่า |
|---|---|
| จำนวนบันทึก (ในขอบเขต snapshot) | **${records.length.toLocaleString()}** |
| ผ่านการตรวจสอบ (\`verified == true\`) | **${verified.toLocaleString()}** (${(verified / records.length * 100).toFixed(1)}%) |
| มีภาพถ่ายอย่างน้อย 1 รูป | **${withPhoto.toLocaleString()}** (${(withPhoto / records.length * 100).toFixed(1)}%) |
| ชาวประมงที่มีบันทึกอย่างน้อย 1 รายการ | **${activeFishers}** |
| จุดจับปลาที่ลงทะเบียน | **${spotSnap.size}** |
| ผู้ใช้ในระบบทั้งหมด | **${userSnap.size}** |
| น้ำหนักรวม | **${fmt(totalWeight)} กก.** |
| มูลค่าประเมินรวม | **${fmt(totalValue)} บาท** |

> น้ำหนักและมูลค่า **คำนวณใหม่จาก \`fishList\`** (Σ น้ำหนัก, Σ ราคา/กก. × น้ำหนัก) ด้วย
> \`computeFishListTotals\` — helper ตัวเดียวกับหน้า /dashboard จึงตรงกันเสมอ
> ค่าที่เก็บในฟิลด์ \`totalWeight\` / \`estimatedValue\` ระดับ record ขณะรัน:
> ${fmt(storedWeight)} กก. / ${fmt(storedValue)} บาท
> (ต่างจากค่าคำนวณ ${fmt(storedWeight - totalWeight)} กก. / ${fmt(storedValue - totalValue)} บาท —
> ถ้าไม่ใช่ 0 แปลว่ายังมี record ที่ฟิลด์สรุปไม่ตรงกับ fishList)
> ตัวเลขใด ๆ ที่คำนวณก่อน migration 2026-08-15 ใช้ไม่ได้ — รวมถึง Gold Answer หมวด B ชุดเดิม

## 2. ความหลากหลายทางชีวภาพ

ตัดกุ้ง 3 ชนิดและชื่อ placeholder ออกก่อนคำนวณ (ตรงกับที่ \`/api/reports/biodiversity\` ทำจริง)

| ดัชนี | ค่า |
|---|---|
| จำนวนชนิด (S) | **${S}** |
| จำนวนตัวปลา (หลังตัดกุ้ง/placeholder) | **${individuals.toLocaleString()}** |
| จำนวนตัวรวมก่อนตัด | ${individualsRaw.toLocaleString()} |
| Shannon-Wiener (H′) | **${H.toFixed(3)}** |
| Simpson (1−D) | **${D1.toFixed(3)}** |
| Pielou (J′) = H′/ln S | **${J.toFixed(3)}** |
| Margalef (d) = (S−1)/ln N | **${Mg.toFixed(3)}** |

> J′ และ d คำนวณในสคริปต์นี้เท่านั้น — \`biodiversity-helpers.js\` ของแดชบอร์ดมีเพียง
> \`shannonWiener\`, \`simpsonD\`, \`speciesRichness\` (บทความ 5 ต้องไม่อ้างว่าแดชบอร์ดคำนวณ J′)

### 15 ชนิดที่พบมากที่สุด

| อันดับ | ชื่อไทย | จำนวนตัว | % |
|---|---|---|---|
${top15.map(([n, c], i) => `| ${i + 1} | ${n} | ${c.toLocaleString()} | ${(c / individuals * 100).toFixed(1)}% |`).join('\n')}

## 3. ฐานข้อมูลชนิดพันธุ์อ้างอิง (\`fish_species\`)

| รายการ | ค่า |
|---|---|
| จำนวนชนิด | **${species.length}** |
| จำนวนวงศ์ (\`family_english\` ไม่ซ้ำ) | **${famSet.size}** |
| CR / EN / VU | **${threat.map(([k, v]) => `${k} ${v}`).join(' · ')}** (รวม ${threat.reduce((s, [, v]) => s + v, 0)}) |
| รายการ Alien | **${alien}** |

### 10 วงศ์ที่มีชนิดมากที่สุด

| วงศ์ | จำนวนชนิด |
|---|---|
${topFam.map(([f, c]) => `| ${f} | ${c} |`).join('\n')}

## 4. วิธีใช้ไฟล์นี้

1. ตัวเลขทุกตัวในบทความ 1–5 และในแบบประเมินทุกฉบับ ต้องตรงกับตารางข้างบน
2. ถ้าต้องอ้าง snapshot ของบทความ 3 และ 5 ให้รันด้วย \`--until 2026-06-30\`
3. หลังรันใหม่ ต้อง regenerate ตามลำดับนี้ด้วย:
   - \`node --env-file=.env.local scripts/regen-gold-answers-b.mjs\`
   - \`node --env-file=.env.local scripts/export-species-checklist.mjs\`
   - \`npm run embed:build\` แล้วบันทึกยอด chunk ที่ได้ลง \`docs/RAG_ARCHITECTURE.md\`
   - \`node scripts/generate-evaluation-forms.mjs\`
`;
fs.mkdirSync('docs', { recursive: true });
fs.writeFileSync('docs/CANONICAL_NUMBERS.md', md);
console.log('✓ docs/CANONICAL_NUMBERS.md');
console.log(`  records=${records.length} S=${S} H'=${H.toFixed(3)} species=${species.length} families=${famSet.size}`);
process.exit(0);
