/**
 * Pure helpers for the RAG corpus builder (src/scripts/build-embeddings.js).
 *
 * Kept free of Firebase/Gemini imports so they can be unit-tested and so the
 * corpus uses the same counting rules as the Gold reference
 * (src/lib/evaluation-reference.js → computeCatchReference).
 */
import { isExcludedOrPlaceholder, EXCLUDED_SPECIES_IN_REPORTS, PLACEHOLDER_SPECIES_NAMES } from '../firestore-helpers.js';

/**
 * จำนวนตัวปลาจาก fishList[].count — คืน 0 เมื่อค่าว่าง/ไม่เป็นตัวเลข/ติดลบ
 * (เดิมใช้ `parseInt(f.count) || 1` ซึ่งนับรายการที่ไม่ได้กรอกจำนวนเป็น 1 ตัว
 * ทำให้ยอดน้ำฝาย B02 เป็น 7,464 แทน 7,463)
 */
export function parseFishCount(value) {
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0 ? value : 0;
  if (typeof value !== 'string' || !value.trim()) return 0;
  const n = Number(value.trim().replace(/,/g, ''));
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

/** น้ำหนัก (กก.) จาก fishList[].weight — คืน 0 เมื่อว่าง/ไม่เป็นตัวเลข/ติดลบ */
export function parseFishWeight(value) {
  const n = typeof value === 'number' ? value : parseFloat(value);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

/**
 * ชนิดที่ไม่นับใน "สถิติปลา": กุ้งทุกชนิด + placeholder (ไม่ทราบชื่อปลา, ไม่ทราบ, ไม่ระบุ, ค่าว่าง)
 * ใช้ isExcludedOrPlaceholder() ตัวเดียวกับ Gold เพื่อไม่ให้ชุดชนิดแตกต่างกัน
 */
export const isExcludedCorpusSpecies = name => isExcludedOrPlaceholder(name);

/** ชุด EXCLUDED_SPECIES ของ corpus: กุ้ง + placeholder (รวม '' สำหรับชื่อว่างหลัง trim) */
export const CORPUS_EXCLUDED_SPECIES = new Set([...EXCLUDED_SPECIES_IN_REPORTS, ...PLACEHOLDER_SPECIES_NAMES]);

/**
 * สรุปน้ำหนักจาก fishList รายชนิด (ไม่ใช้ record.totalWeight ซึ่งบางบันทึกไม่ตรงกับผลรวมรายชนิด)
 * @returns {{ totalCatchWeight:number, fishWeight:number, excludedWeight:number, individuals:number }}
 */
export function sumFishListWeights(records) {
  let totalCatchWeight = 0, fishWeight = 0, individuals = 0;
  for (const r of records) {
    for (const f of Array.isArray(r?.fishList) ? r.fishList : []) {
      if (!f) continue;
      const w = parseFishWeight(f.weight);
      totalCatchWeight += w;
      if (isExcludedCorpusSpecies(f.name)) continue;
      fishWeight += w;
      individuals += parseFishCount(f.count);
    }
  }
  return {
    totalCatchWeight: round2(totalCatchWeight),
    fishWeight: round2(fishWeight),
    excludedWeight: round2(totalCatchWeight - fishWeight),
    individuals,
  };
}

const round2 = n => Number(n.toFixed(2));
const mean = xs => (xs.length ? xs.reduce((s, v) => s + v, 0) / xs.length : null);

/** ระดับน้ำที่ใช้ได้ (เมตร): 0–25 ม. สำหรับแม่น้ำโขงที่เชียงคาน */
export function validLevel(v) {
  const n = typeof v === 'number' ? v : parseFloat(v);
  return Number.isFinite(n) && n >= 0 && n <= 25 ? n : null;
}
/** ฝนรายวันที่ใช้ได้ (มม.): 0–500 */
export function validRain(v) {
  if (v == null || (typeof v === 'string' && !v.trim())) return null;
  const n = typeof v === 'number' ? v : parseFloat(v);
  return Number.isFinite(n) && n >= 0 && n <= 500 ? n : null;
}

/**
 * รวมเอกสาร waterLevels ที่ซ้ำวันเดียวกันให้เหลือ 1 ค่า/วัน (byDay)
 * - ระดับน้ำ: ค่าเฉลี่ยของเอกสารที่มีค่าถูกต้องในวันนั้น
 * - ฝน: ค่าเฉลี่ยของเอกสารที่มีค่าฝนถูกต้องในวันนั้น (ไม่บวกซ้ำ)
 * @param {Array<{day:string, level?:any, rain?:any, province?:string}>} rows
 * @returns {Array<{day, level, rain, nDocs, province}>} เรียงตามวัน
 */
export function dedupeWaterLevelsByDay(rows) {
  const byDay = new Map();
  for (const row of rows) {
    if (!row?.day) continue;
    const b = byDay.get(row.day) || { levels: [], rains: [], nDocs: 0, province: row.province || '' };
    b.nDocs++;
    const lvl = validLevel(row.level);
    const rain = validRain(row.rain);
    if (lvl != null) b.levels.push(lvl);
    if (rain != null) b.rains.push(rain);
    if (!b.province && row.province) b.province = row.province;
    byDay.set(row.day, b);
  }
  return [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, b]) => ({
    day, level: mean(b.levels), rain: mean(b.rains), nDocs: b.nDocs, province: b.province,
  }));
}

/**
 * สรุปรายเดือน (byMonth) จากค่ารายวันที่ตัดวันซ้ำแล้ว
 * เกณฑ์เดิมของ corpus: เตือน ≥ 14.0 ม., วิกฤต ≥ 16.0 ม.
 */
export function summarizeWaterLevelMonths(daily, { warning = 14.0, critical = 16.0 } = {}) {
  const byMonth = new Map();
  for (const d of daily) {
    const ym = d.day.slice(0, 7);
    const b = byMonth.get(ym) || { levels: [], rains: [], days: 0, docs: 0, criticals: 0, warnings: 0, province: d.province || '' };
    b.days++;
    b.docs += d.nDocs || 1;
    if (d.level != null) {
      b.levels.push(d.level);
      if (d.level >= critical) b.criticals++;
      else if (d.level >= warning) b.warnings++;
    }
    if (d.rain != null) b.rains.push(d.rain);
    if (!b.province && d.province) b.province = d.province;
    byMonth.set(ym, b);
  }
  return byMonth;
}

/**
 * หน่วย/ทศนิยมของพารามิเตอร์ใน water_quality_overview — ต้องตรงกับ chunk รายครั้ง
 * (chunkWaterQuality) และค่าที่เก็บใน DB: สารหนูเก็บเป็น mg/L (เช่น 0.01605, 0.0114 ที่ H011903)
 * จึงแสดง mg/L 4 ตำแหน่ง ไม่ใช่ µg/L
 */
export const WATER_QUALITY_PARAM_FORMATS = [
  ['pH', '-', 2],
  ['DO', 'mg/L (ออกซิเจนละลาย)', 2],
  ['temp', '°C (อุณหภูมิน้ำ)', 1],
  ['TSS', 'mg/L (ตะกอนแขวนลอย)', 1],
  ['EC', 'µS/cm (การนำไฟฟ้า)', 0],
  ['As', 'mg/L (สารหนู)', 4],
];

export function formatParamStatLine(param, unit, values, decimals = 2) {
  const arr = (values || []).filter(Number.isFinite);
  if (!arr.length) return '';
  const m = arr.reduce((s, v) => s + v, 0) / arr.length;
  return `- ${param} (${unit}): ${m.toFixed(decimals)} เฉลี่ย (ต่ำสุด ${Math.min(...arr).toFixed(decimals)}, สูงสุด ${Math.max(...arr).toFixed(decimals)}, จำนวน ${arr.length} ครั้ง)`;
}
