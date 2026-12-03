// Export photographed entries of the four IUCN-threatened taxa for expert review.
//
//   node --env-file=.env.local scripts/expert-review/export-threatened-photos.mjs --out ~/Desktop/expert_review
//   (add --from 2026-01-01 --to 2026-11-26 to restrict to the study period; default)
//
// Writes to --out:
//   photos/P001.jpg …          the photographs, renamed by photo code
//   review_form.html           printable form (A4): one card per photo with tick boxes
//   review_sheet.csv           the same rows for typing results (open in Excel)
//
// The form and sheet contain NO fisher names or phone numbers, only photo code,
// recorded name, date, site, count and weight. record_id / fish_index columns
// let import-expert-review.mjs write the results back; they identify a database
// row, not a person.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { initAdmin, admin, arg } from './admin.mjs';
import { TARGET_TAXA, RESULTS, buildNameIndex, collectRows, toCsv } from '../../src/lib/expert-review.js';

initAdmin();
const db = admin.firestore();
const OUT = arg('out');
if (!OUT) throw new Error('need --out <folder>');
const FROM = arg('from', '2026-01-01');
const TO = arg('to', '2026-11-26');

const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' });
function fmtDate(v) {
  if (!v) return '';
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10);
  const d = v.toDate ? v.toDate() : v.seconds ? new Date(v.seconds * 1000) : new Date(v);
  return Number.isNaN(d.getTime()) ? '' : fmt.format(d);
}

const species = (await db.collection('fish_species').get()).docs.map((d) => d.data());
const index = buildNameIndex(species);
console.log('names matched to target taxa:', [...index.keys()].join(', '));

const records = (await db.collection('fishingRecords').get()).docs
  .map((d) => ({ id: d.id, data: d.data() }))
  .filter((r) => { const dt = fmtDate(r.data.date || r.data.catchDate); return dt >= FROM && dt <= TO; });
const rows = collectRows(records, index, fmtDate);

mkdirSync(join(OUT, 'photos'), { recursive: true });
let failed = 0;
for (const r of rows) {
  const ext = (r.photo_url.split('?')[0].match(/\.(jpe?g|png|webp|heic)$/i)?.[1] || 'jpg').toLowerCase();
  r.photo_file = `photos/${r.photo_id}.${ext}`;
  try {
    const res = await fetch(r.photo_url);
    if (!res.ok) throw new Error(res.status);
    writeFileSync(join(OUT, r.photo_file), Buffer.from(await res.arrayBuffer()));
  } catch (e) { failed++; r.photo_file = ''; console.warn(`  ${r.photo_id}: download failed (${e.message})`); }
}
writeFileSync(join(OUT, 'review_sheet.csv'), toCsv(rows));

// ---- printable form ----
const h = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const per = Object.fromEntries(TARGET_TAXA.map((t) => [t.scientific, rows.filter((r) => r.expected_scientific === t.scientific).length]));
const card = (r) => `
<div class="card">
  <div class="img">${r.photo_file ? `<img src="${h(r.photo_file)}">` : '<span>ไม่มีรูป</span>'}</div>
  <div class="meta"><b>${h(r.photo_id)}</b> · บันทึกเป็น <b>${h(r.recorded_name)}</b><br>
    คาดว่า <i>${h(r.expected_scientific)}</i><br>${h(r.date)} · ${h(r.site)} · ${h(r.count)} ตัว${r.weight_kg !== '' ? ` · ${h(r.weight_kg)} กก.` : ''}</div>
  <div class="opts">☐ ยืนยันชนิด &nbsp; ☐ ระบุไม่ได้จากรูป<br>☐ ไม่ใช่ชนิดนี้ &nbsp; ☐ แก้เป็น ...............................<br>ความมั่นใจ ☐ สูง ☐ ปานกลาง ☐ ต่ำ<br>หมายเหตุ ...................................................</div>
</div>`;
const html = `<!DOCTYPE html><html lang="th"><head><meta charset="utf-8"><title>แบบยืนยันชนิดปลาจากภาพถ่าย</title>
<style>
@page{size:A4;margin:14mm}body{font-family:"TH Sarabun New","Sarabun",sans-serif;font-size:15pt;color:#000}
h1{font-size:20pt;margin:0 0 4mm}h2{font-size:17pt;margin:6mm 0 2mm;break-after:avoid}table{border-collapse:collapse;width:100%}td,th{border:1px solid #000;padding:2px 6px;text-align:left}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:4mm}.card{border:1px solid #000;padding:3mm;break-inside:avoid}
.img{height:62mm;display:flex;align-items:center;justify-content:center;background:#f4f4f4}.img img{max-height:62mm;max-width:100%}
.meta{margin:2mm 0;line-height:1.25}.opts{line-height:1.5}.cover{break-after:page}
</style></head><body>
<div class="cover">
<h1>แบบยืนยันชนิดปลาที่ถูกคุกคามจากภาพถ่าย</h1>
<p>โครงการปลาน้ำโขง ช่วงอำเภอเชียงคาน–ปากชม จังหวัดเลย · ข้อมูล ${h(FROM)} ถึง ${h(TO)} · ทั้งหมด ${rows.length} ภาพ</p>
<table><tr><th>ชนิดที่คาด</th><th>IUCN</th><th>คู่มือ Grudpan et al. (2023) หน้า</th><th>จำนวนภาพ</th></tr>
${TARGET_TAXA.map((t) => `<tr><td><i>${t.scientific}</i></td><td>${t.iucn}</td><td>${t.guidePage}</td><td>${per[t.scientific]}</td></tr>`).join('')}</table>
<h2>วิธีตรวจ</h2>
<ol><li>ดูภาพแต่ละใบ แล้วทำเครื่องหมายผลหนึ่งข้อ: ${Object.values(RESULTS).map((r) => r.label).join(' / ')}</li>
<li>ถ้าเป็นชนิดอื่น ให้เขียนชื่อชนิดที่ถูกต้อง (ไทยหรือวิทยาศาสตร์) ในช่อง "แก้เป็น"</li>
<li>ถ้าภาพไม่ชัดพอจะระบุชนิด ให้เลือก "ระบุไม่ได้จากรูป" อย่าเดา</li>
<li>ระบุความมั่นใจ และหมายเหตุลักษณะที่ใช้ตัดสินถ้ามี</li></ol>
<p>เอกสารนี้ไม่มีชื่อหรือข้อมูลติดต่อของชาวประมง</p>
<h2>ผู้ตรวจ</h2>
<p>ชื่อ-สกุล .................................................... ตำแหน่ง/สังกัด ....................................................</p>
<p>ลงชื่อ .................................................... วันที่ตรวจ ....................</p>
</div>
${TARGET_TAXA.map((t) => { const rs = rows.filter((r) => r.expected_scientific === t.scientific); return rs.length ? `<h2><i>${t.scientific}</i> (${rs.length} ภาพ)</h2><div class="grid">${rs.map(card).join('')}</div>` : ''; }).join('')}
</body></html>`;
writeFileSync(join(OUT, 'review_form.html'), html);

console.log(`\n${rows.length} photographed entries → ${OUT}`);
for (const t of TARGET_TAXA) console.log(`  ${t.scientific}: ${per[t.scientific]}`);
if (failed) console.log(`  ${failed} photo(s) could not be downloaded — see warnings`);
console.log('Open review_form.html in a browser and print (A4), or send the folder to the expert.');
