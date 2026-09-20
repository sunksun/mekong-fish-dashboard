/**
 * audit-fish-prices.mjs
 * ─────────────────────────────────────────────────────────────────────────────
 * หา (และแก้) รายการปลาใน fishingRecords.fishList[] ที่ราคาขายต่อกิโลกรัมสูงเกินจริง
 *
 * ที่มา 2026-09-20: ผู้ดูแลยืนยันว่าราคาปลาในพื้นที่สูงสุดไม่เกิน 400–500 บาท/กก.
 * แต่พบ record ที่กรอก 1,140 และ 1,000 บาท/กก. ซึ่งดันมูลค่ารวมทั้งปีขึ้นโดยตรง
 * (มูลค่า = ราคา/กก. × น้ำหนัก ดู src/lib/fish-value.js)
 *
 * โหมด:
 *   --list  [--max 500]                  แสดงทุกรายการที่ price > max พร้อมเดาสาเหตุ (ค่าเริ่มต้น)
 *   --write-template [--max 500]         สร้าง scripts/price-fixes.json ให้กรอก newPrice
 *   --apply  scripts/price-fixes.json    แก้ตามไฟล์ (สำรองก่อนทุกครั้ง) และคำนวณ totalValue ใหม่
 *   --rollback <backup.json>             คืนค่าจากไฟล์สำรอง
 *
 * รัน:  node --env-file=.env.local scripts/audit-fish-prices.mjs --list
 *       node --env-file=.env.local scripts/audit-fish-prices.mjs --write-template
 *       (แก้ newPrice ใน scripts/price-fixes.json — รายการที่ newPrice เป็น null จะถูกข้าม)
 *       node --env-file=.env.local scripts/audit-fish-prices.mjs --apply scripts/price-fixes.json
 *
 * --list ใช้ client SDK (อ่านอย่างเดียว) · --apply/--rollback ต้องมี FIREBASE_SERVICE_ACCOUNT
 */
import fs from 'node:fs';
import path from 'node:path';
import { computeFishListTotals } from '../src/lib/fish-value.js';
import { getFishCount } from '../src/lib/firestore-helpers.js';

const argv = process.argv.slice(2);
const has = (f) => argv.includes(f);
const argValue = (f) => { const i = argv.indexOf(f); return i > -1 ? argv[i + 1] : null; };
const MAX_PRICE = Number(argValue('--max') || 500);
const mode = has('--apply') ? 'apply' : has('--rollback') ? 'rollback' : has('--write-template') ? 'template' : 'list';
const FROM = argValue('--from') || '2026-01-01';

const dayKey = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const toDate = (d) => (d?.toDate ? d.toDate() : d ? new Date(d) : null);
const fmt = (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
const nameOf = (f) => (f?.name || f?.commonName || '?').toString().trim();

// ── เดาสาเหตุ: ราคาผิดแบบไหน แล้วค่าที่น่าจะถูกคืออะไร ──────────────────────
// คืน { guess, suggested } — suggested เป็น null ถ้าเดาไม่ได้ (ต้องดูต้นทาง)
function diagnose(price, weight, count, medianForSpecies) {
  const w = parseFloat(weight), c = getFishCount({ count });
  const plausible = (p) => p > 0 && p <= MAX_PRICE;
  // 1) กรอก "ราคารวมของรายการ" ลงช่องราคา/กก.  →  ราคา ÷ น้ำหนัก
  if (w > 0 && plausible(price / w) && Math.abs(price / w - (medianForSpecies || price / w)) <= Math.max(50, (medianForSpecies || 0) * 0.6)) {
    return { guess: `น่าจะกรอกราคารวม ${fmt(price)} บาท (÷ น้ำหนัก ${w} กก.)`, suggested: Math.round((price / w) * 100) / 100 };
  }
  // 2) กรอก "ราคาต่อตัว" แทนต่อกิโลกรัม  →  ราคา × จำนวนตัว ÷ น้ำหนัก
  if (w > 0 && c > 0 && plausible((price * c) / w)) {
    return { guess: `น่าจะกรอกราคาต่อตัว (× ${c} ตัว ÷ ${w} กก.)`, suggested: Math.round(((price * c) / w) * 100) / 100 };
  }
  // 3) พิมพ์เลขเกินหนึ่งหลัก (1140 → 140, 1000 → 100)  →  ตัดหลักแรกทิ้ง / หาร 10
  const dropFirst = Number(String(Math.round(price)).slice(1));
  if (plausible(dropFirst) && medianForSpecies && Math.abs(dropFirst - medianForSpecies) <= medianForSpecies * 0.6) {
    return { guess: `น่าจะพิมพ์เลขเกินหนึ่งหลัก (ตัดหลักแรก → ${dropFirst})`, suggested: dropFirst };
  }
  if (plausible(price / 10) && medianForSpecies && Math.abs(price / 10 - medianForSpecies) <= medianForSpecies * 0.6) {
    return { guess: `น่าจะมีศูนย์เกินหนึ่งตัว (÷10 → ${price / 10})`, suggested: price / 10 };
  }
  return { guess: medianForSpecies ? `เดาไม่ได้ — มัธยฐานของชนิดนี้ ${fmt(medianForSpecies)} บาท/กก.` : 'เดาไม่ได้ — ไม่มีราคาชนิดนี้ในบันทึกอื่น', suggested: null };
}

async function loadRecordsReadOnly() {
  const { initializeApp } = await import('firebase/app');
  const { getFirestore, collection, getDocs } = await import('firebase/firestore');
  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
  if (!apiKey) throw new Error('Missing NEXT_PUBLIC_FIREBASE_API_KEY — run with: node --env-file=.env.local …');
  const db = getFirestore(initializeApp({ apiKey, projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'tracking-fish-app' }));
  const snap = await getDocs(collection(db, 'fishingRecords'));
  return snap.docs.map((d) => ({ _id: d.id, ...d.data() }));
}

function findSuspects(records) {
  const inScope = records
    .filter((r) => r.studyDataset !== 'historical')
    .filter((r) => { const dt = toDate(r.catchDate || r.date || r.timestamp); return dt && dayKey(dt) >= FROM && dayKey(dt) < '2027-01-01'; });

  // มัธยฐานราคาต่อชนิด จากรายการที่ราคาอยู่ในช่วงปกติ — ใช้เป็นฐานเดา
  const pricesBySpecies = {};
  for (const r of inScope) for (const f of r.fishList || []) {
    const p = parseFloat(f?.price);
    if (p > 0 && p <= MAX_PRICE) (pricesBySpecies[nameOf(f)] ||= []).push(p);
  }
  const median = (arr) => { const s = [...arr].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : null; };
  const medianBySpecies = Object.fromEntries(Object.entries(pricesBySpecies).map(([k, v]) => [k, median(v)]));

  const suspects = [];
  for (const r of inScope) {
    (r.fishList || []).forEach((f, index) => {
      const price = parseFloat(f?.price);
      if (!(price > MAX_PRICE)) return;
      const weight = parseFloat(f?.weight) || 0;
      const med = medianBySpecies[nameOf(f)] || null;
      const { guess, suggested } = diagnose(price, weight, f?.count ?? f?.quantity, med);
      suspects.push({
        recordId: r._id,
        date: dayKey(toDate(r.catchDate || r.date || r.timestamp)),
        fisher: r.fisherInfo?.name || r.fisherName || r.fisherInfo?.id || r.userId || '?',
        index,
        species: nameOf(f),
        price,
        weight,
        count: getFishCount(f),
        valueNow: Math.round(price * weight * 100) / 100,
        speciesMedian: med,
        guess,
        suggestedPrice: suggested,
        newPrice: suggested,
      });
    });
  }
  suspects.sort((a, b) => b.price - a.price);
  return { suspects, inScopeCount: inScope.length };
}

// ── list / template ─────────────────────────────────────────────────────────
if (mode === 'list' || mode === 'template') {
  const records = await loadRecordsReadOnly();
  const { suspects, inScopeCount } = findSuspects(records);
  const totalExcess = suspects.reduce((s, x) => s + x.valueNow - (x.suggestedPrice ?? x.price) * x.weight, 0);
  console.log(`ตรวจ ${inScopeCount} บันทึก (ตั้งแต่ ${FROM}) — พบ ${suspects.length} รายการที่ราคา > ${MAX_PRICE} บาท/กก.`);
  console.log(`มูลค่ารวมที่รายการเหล่านี้คิดเป็นตอนนี้: ${fmt(suspects.reduce((s, x) => s + x.valueNow, 0))} บาท` +
    (suspects.length ? ` · ถ้าแก้ตามที่เดาได้จะลดลง ${fmt(totalExcess)} บาท` : ''));
  console.log('');
  for (const x of suspects) {
    console.log(`${x.date}  ${x.recordId}  [${x.index}] ${x.species}  ราคา ${fmt(x.price)} บาท/กก. × ${x.weight} กก. (${x.count} ตัว) = ${fmt(x.valueNow)} บาท  ชาวประมง: ${x.fisher}`);
    console.log(`    → ${x.guess}${x.suggestedPrice != null ? `  ⇒ เสนอแก้เป็น ${fmt(x.suggestedPrice)} บาท/กก.` : ''}`);
  }
  if (mode === 'template') {
    const out = path.join('scripts', 'price-fixes.json');
    fs.writeFileSync(out, JSON.stringify({
      generatedAt: new Date().toISOString(), maxPrice: MAX_PRICE,
      note: 'ตรวจ newPrice ทุกรายการก่อน --apply · ตั้ง newPrice เป็น null เพื่อข้ามรายการนั้น',
      fixes: suspects.map(({ guess, suggestedPrice, valueNow, ...rest }) => ({ ...rest, oldPrice: rest.price, newPrice: suggestedPrice, reason: guess })),
    }, null, 2));
    console.log(`\n✓ เขียน ${out} — แก้ค่า newPrice แล้วรัน --apply ${out}`);
  }
  process.exit(0);
}

// ── apply / rollback (firebase-admin) ───────────────────────────────────────
const admin = (await import('firebase-admin')).default;
const serviceAccountRaw = process.env.FIREBASE_SERVICE_ACCOUNT;
if (!serviceAccountRaw) throw new Error('FIREBASE_SERVICE_ACCOUNT is not configured (needed for --apply/--rollback)');
if (!admin.apps.length) admin.initializeApp({ credential: admin.credential.cert(JSON.parse(serviceAccountRaw)) });
const adb = admin.firestore();

if (mode === 'rollback') {
  const backupPath = argValue('--rollback');
  const backup = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
  let n = 0;
  for (const item of backup.records) {
    const ref = adb.collection('fishingRecords').doc(item.recordId);
    const update = { fishList: item.fishList };
    if ('totalValue' in item) update.totalValue = item.totalValue;
    await ref.update(update); n++;
    console.log(`↩ ${item.recordId} คืนค่า fishList${'totalValue' in item ? ' + totalValue' : ''}`);
  }
  console.log(`✓ rollback ${n} record จาก ${backupPath}`);
  process.exit(0);
}

// apply
const fixesPath = argValue('--apply');
const plan = JSON.parse(fs.readFileSync(fixesPath, 'utf8'));
const fixes = (plan.fixes || []).filter((f) => f.newPrice != null && Number.isFinite(Number(f.newPrice)) && Number(f.newPrice) > 0);
if (!fixes.length) { console.log('ไม่มีรายการที่ newPrice ถูกกรอก — ไม่ทำอะไร'); process.exit(0); }
for (const f of fixes) if (Number(f.newPrice) > MAX_PRICE) throw new Error(`newPrice ${f.newPrice} ของ ${f.recordId}[${f.index}] ยังสูงกว่า ${MAX_PRICE} — ตรวจไฟล์ก่อน`);

const byRecord = {};
for (const f of fixes) (byRecord[f.recordId] ||= []).push(f);
const backup = { createdAt: new Date().toISOString(), source: fixesPath, records: [] };
const backupPath = path.join('scripts', `price-fixes-backup-${Date.now()}.json`);
let changed = 0, skipped = 0;

for (const [recordId, items] of Object.entries(byRecord)) {
  const ref = adb.collection('fishingRecords').doc(recordId);
  const snap = await ref.get();
  if (!snap.exists) { console.log(`✗ ${recordId} ไม่พบ — ข้าม`); skipped += items.length; continue; }
  const data = snap.data();
  const fishList = structuredClone(data.fishList || []);
  let touched = 0;
  for (const f of items) {
    const cur = fishList[f.index];
    // ยืนยันว่าเป็นรายการเดิมจริง ๆ (ชนิด + ราคาเก่า) ก่อนแตะ
    if (!cur || nameOf(cur) !== f.species || parseFloat(cur.price) !== Number(f.oldPrice)) {
      console.log(`✗ ${recordId}[${f.index}] ข้อมูลไม่ตรงกับตอนสร้างไฟล์ (${cur ? `${nameOf(cur)} ${cur.price}` : 'ไม่มี index นี้'}) — ข้าม`);
      skipped++; continue;
    }
    fishList[f.index] = { ...cur, price: Number(f.newPrice), priceCorrectedAt: new Date().toISOString(), priceBeforeCorrection: cur.price };
    touched++;
  }
  if (!touched) continue;
  const entry = { recordId, fishList: data.fishList || [] };
  const update = { fishList };
  if ('totalValue' in data) { entry.totalValue = data.totalValue; update.totalValue = computeFishListTotals(fishList).totalValue; }
  backup.records.push(entry);
  await ref.update(update);
  changed += touched;
  console.log(`✓ ${recordId} แก้ ${touched} รายการ${'totalValue' in data ? ` · totalValue ${fmt(data.totalValue)} → ${fmt(update.totalValue)}` : ''}`);
}
fs.writeFileSync(backupPath, JSON.stringify(backup, null, 2));
console.log(`\nแก้ ${changed} รายการ · ข้าม ${skipped} · สำรองไว้ที่ ${backupPath}`);
console.log('ถัดไป: npm run canon:numbers && node --env-file=.env.local scripts/regen-gold-answers-b.mjs');
