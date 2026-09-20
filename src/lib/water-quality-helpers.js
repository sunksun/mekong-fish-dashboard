/**
 * Water Quality Analysis helpers
 * - Water Quality Index (WQI) — สูตรอย่างง่ายสำหรับปลาน้ำจืด
 * - MRC aquatic-life criteria and project screening thresholds
 * - Correlation utilities
 * - Anomaly detection (Z-score)
 */

import { bangkokMonthKey } from './research-report-helpers.js';

// ─────────────────────────────────────────────────────────
// เกณฑ์คุณภาพน้ำ — แหล่งความจริงเดียวของทั้งระบบ
//
// ทุกที่ที่อ้างถึงเกณฑ์เหล่านี้ (หน้ารายงาน, คลังความรู้ของ AI, สคริปต์ตรวจสอบ)
// ต้อง import จากไฟล์นี้เท่านั้น ห้ามพิมพ์ตัวเลขซ้ำที่อื่น เพราะเคยเกิดกรณีที่
// คลัง RAG ของแชทบอทระบุ pH 5.0–9.0 และ DO ≥ 6.0 ขณะที่หน้ารายงานใช้
// pH 6.0–9.0 และ DO ≥ 5.0 ทำให้ AI ตอบคนละเกณฑ์กับที่แสดงบนหน้าจอ
//
// SOURCE_LABEL แยกชัดเจนว่าค่าใดเป็นเกณฑ์ MRC จริง และค่าใดเป็นเกณฑ์เฝ้าระวัง
// ที่โครงการกำหนดขึ้นเอง — ห้ามรายงานเกณฑ์ของโครงการว่าเป็นของ MRC
// ─────────────────────────────────────────────────────────
export const STANDARD_SOURCE = Object.freeze({
  MRC: 'MRC aquatic life',
  PROJECT: 'project screening',
});

export const STANDARD_SOURCE_LABEL = Object.freeze({
  [STANDARD_SOURCE.MRC]: 'เกณฑ์ MRC สำหรับสิ่งมีชีวิตในน้ำ',
  [STANDARD_SOURCE.PROJECT]: 'เกณฑ์เฝ้าระวังที่โครงการกำหนดเอง (ไม่ใช่เกณฑ์ MRC)',
});

export const MRC_STANDARDS = {
  pH: { min: 6.0, max: 9.0, label: 'pH', unit: '-', source: STANDARD_SOURCE.MRC },
  dissolvedOxygen: { min: 5.0, max: null, exclusiveMin: true, label: 'DO', unit: 'mg/L', source: STANDARD_SOURCE.MRC },
  arsenic: { min: null, max: 0.01, label: 'As', unit: 'mg/L', source: STANDARD_SOURCE.MRC },
  // สามค่านี้เป็นเกณฑ์เฝ้าระวังของโครงการ ไม่ใช่เกณฑ์สิ่งมีชีวิตในน้ำของ MRC
  tss: { min: null, max: 25.0, label: 'TSS', unit: 'mg/L', source: STANDARD_SOURCE.PROJECT },
  temperature: { min: 20, max: 32, label: 'อุณหภูมิ', unit: '°C', source: STANDARD_SOURCE.PROJECT },
  ec: { min: null, max: 800, label: 'EC', unit: 'µS/cm', source: STANDARD_SOURCE.PROJECT },
};

/** เกณฑ์ยกระดับเป็น "วิกฤต" — โครงการกำหนดเอง ไม่ใช่เกณฑ์ MRC */
export const CRITICAL_ESCALATION = Object.freeze({
  arsenic: 0.02,        // เกินเกณฑ์ MRC 2 เท่า
  dissolvedOxygen: 4.0, // ต่ำกว่านี้ปลาส่วนใหญ่อยู่ไม่ได้
  tss: 100.0,
});

/** ข้อความเกณฑ์ของพารามิเตอร์เดียว เช่น "≥6 และ ≤9" */
export function standardRangeText(param) {
  const std = MRC_STANDARDS[param];
  if (!std) return '-';
  const parts = [];
  if (std.min != null) parts.push(`${std.exclusiveMin ? '>' : '≥'}${std.min}`);
  if (std.max != null) parts.push(`≤${std.max}`);
  return `${parts.join(' และ ')}${std.unit && std.unit !== '-' ? ` ${std.unit}` : ''}`;
}

/**
 * รายการเกณฑ์ทั้งหมดเป็นข้อความ พร้อมระบุแหล่งที่มาของแต่ละค่าอย่างถูกต้อง
 * ใช้ร่วมกันระหว่างหน้ารายงานและคลังความรู้ของแชท AI เพื่อไม่ให้ตอบคนละเกณฑ์
 */
export function standardsSummaryText() {
  const lines = Object.entries(MRC_STANDARDS).map(([param, std]) => {
    const tag = std.source === STANDARD_SOURCE.MRC ? 'เกณฑ์ MRC' : 'เกณฑ์เฝ้าระวังของโครงการ';
    return `- ${std.label}: ${standardRangeText(param)} (${tag})`;
  });
  return [
    'เกณฑ์ที่ใช้ประเมินคุณภาพน้ำในระบบนี้',
    '(ค่าที่ระบุว่า "เกณฑ์ MRC" อ้างอิงเกณฑ์คุณภาพน้ำสำหรับสิ่งมีชีวิตในน้ำของคณะกรรมาธิการแม่น้ำโขง',
    ' ส่วนค่าที่ระบุว่า "เกณฑ์เฝ้าระวังของโครงการ" เป็นค่าที่โครงการกำหนดขึ้นเองเพื่อคัดกรองข้อมูล ไม่ใช่มาตรฐานของ MRC):',
    ...lines,
    `- เกณฑ์ยกระดับเป็นวิกฤต (โครงการกำหนดเอง): As > ${CRITICAL_ESCALATION.arsenic} mg/L, DO < ${CRITICAL_ESCALATION.dissolvedOxygen} mg/L, TSS > ${CRITICAL_ESCALATION.tss} mg/L`,
  ].join('\n');
}

/**
 * ตรวจว่าค่า parameter ผ่านเกณฑ์ที่ระบุไว้หรือไม่
 * @returns { pass: boolean, level: 'pass'|'warning'|'critical' }
 */
export function checkStandard(param, value) {
  if (value == null || isNaN(value)) return { pass: null, level: 'unknown' };
  const std = MRC_STANDARDS[param];
  if (!std) return { pass: true, level: 'pass' };

  const belowMin = std.min != null && (std.exclusiveMin ? value <= std.min : value < std.min);
  const aboveMax = std.max != null && value > std.max;

  if (belowMin || aboveMax) {
    if (param === 'arsenic' && value > CRITICAL_ESCALATION.arsenic) return { pass: false, level: 'critical' };
    if (param === 'dissolvedOxygen' && value < CRITICAL_ESCALATION.dissolvedOxygen) return { pass: false, level: 'critical' };
    if (param === 'tss' && value > CRITICAL_ESCALATION.tss) return { pass: false, level: 'critical' };
    return { pass: false, level: 'warning' };
  }
  return { pass: true, level: 'pass' };
}

// ─────────────────────────────────────────────────────────
// Sub-index scoring (0-100) สำหรับ Water Quality Index
// ─────────────────────────────────────────────────────────
function scoreDO(v) {
  if (v == null || isNaN(v)) return null;
  if (v >= 8) return 100;
  if (v >= 6) return 80 + ((v - 6) / 2) * 20;
  if (v >= 4) return 50 + ((v - 4) / 2) * 30;
  if (v >= 2) return 20 + ((v - 2) / 2) * 30;
  return Math.max(0, v * 10);
}

// เส้นโค้ง sub-index ต้องต่อเนื่อง ไม่มีรอยกระโดด มิฉะนั้นค่าที่ต่างกันเล็กน้อย
// เช่น pH 5.00 กับ 4.99 จะได้คะแนนต่างกันเกือบ 30 คะแนน ซึ่งไม่มีเหตุผลเชิงกายภาพ
function scorePH(v) {
  if (v == null || isNaN(v)) return null;
  if (v >= 6.5 && v <= 8.5) return 100;
  if (v >= 6 && v < 6.5) return 80 + (v - 6) * 40;          // 80 → 100
  if (v > 8.5 && v <= 9) return 100 - (v - 8.5) * 40;       // 100 → 80
  if (v >= 5 && v < 6) return 50 + (v - 5) * 30;            // 50 → 80
  if (v > 9 && v <= 9.5) return 80 - (v - 9) * 60;          // 80 → 50
  // ต่อจากปลายช่วงด้านบนอย่างต่อเนื่อง: ที่ pH 5 และ 9.5 ได้ 50 คะแนน
  // แล้วลดลงเชิงเส้นจนถึง 0 ที่ pH 2.5 (ฝั่งกรด) และ pH 12 (ฝั่งด่าง)
  if (v < 5) return Math.max(0, 50 * (v - 2.5) / 2.5);
  return Math.max(0, 50 * (12 - v) / 2.5);
}

function scoreTSS(v) {
  if (v == null || isNaN(v)) return null;
  if (v <= 25) return 100;
  // เดิมช่วงนี้เริ่มที่ 80 ทำให้ TSS 25.0 ได้ 100 แต่ 25.1 ได้ 80 ทันที
  // ปรับให้เริ่มจาก 100 แล้วลดลงต่อเนื่องเป็น 60 ที่ TSS 50
  if (v <= 50) return 100 - ((v - 25) / 25) * 40;   // 100 → 60
  if (v <= 100) return 60 - ((v - 50) / 50) * 20;   // 60 → 40
  if (v <= 500) return 40 - ((v - 100) / 400) * 30; // 40 → 10
  // ต่อจาก 10 ที่ TSS 500 แล้วลดลงถึง 0 ที่ TSS 1000
  return Math.max(0, 10 * (1000 - v) / 500);
}

function scoreTemp(v) {
  if (v == null || isNaN(v)) return null;
  if (v >= 25 && v <= 30) return 100;
  // ปรับปลายช่วงให้ชนกับ 100 พอดี (เดิมกระโดดจาก 100 ลง 90 ทันทีที่พ้นช่วงเหมาะสม)
  if (v >= 22 && v < 25) return 100 - (25 - v) * 10;   // 70 → 100
  if (v > 30 && v <= 33) return 100 - (v - 30) * 10;   // 100 → 70
  if (v >= 18 && v < 22) return 70 - (22 - v) * 5;     // 50 → 70
  if (v > 33 && v <= 36) return 70 - (v - 33) * 10;    // 70 → 40
  // เดิมคืนค่าคงที่ 40 สำหรับทุกค่าที่ต่ำกว่า 18 หรือสูงกว่า 36 ทำให้น้ำ 5°C
  // กับน้ำ 50°C ได้คะแนนเท่ากัน ทั้งที่อันตรายไม่เท่ากัน
  //
  // เส้นโค้งไม่สมมาตรโดยตั้งใจ: ปลาน้ำจืดเขตร้อนทนน้ำเย็นได้ดีกว่าน้ำร้อน
  // เพราะน้ำร้อนลดปริมาณออกซิเจนละลายไปพร้อมกับเพิ่มอัตราเมแทบอลิซึม
  // ฝั่งเย็นจึงลดลงถึง 0 ที่ 0°C ส่วนฝั่งร้อนถึง 0 ที่ 42°C
  // (ต่อเนื่องกับปลายช่วงข้างบน: 50 คะแนนที่ 18°C และ 40 คะแนนที่ 36°C)
  if (v < 18) return Math.max(0, 50 * v / 18);
  return Math.max(0, 40 * (42 - v) / 6);
}

function scoreEC(v) {
  if (v == null || isNaN(v)) return null;
  if (v <= 300) return 100;
  if (v <= 500) return 100 - ((v - 300) / 200) * 40;  // 100 → 60 (เดิมกระโดดลง 80)
  if (v <= 800) return 60 - ((v - 500) / 300) * 30;   // 60 → 30
  return Math.max(0, 30 - (v - 800) / 100);           // 30 → 0 ที่ EC 3800
}

function scoreAs(v) {
  if (v == null || isNaN(v)) return null;
  if (v <= 0.005) return 100;
  if (v <= 0.01) return 80;
  if (v <= 0.02) return 50;
  if (v <= 0.05) return 20;
  return 0;
}

/** น้ำหนักของแต่ละพารามิเตอร์ในดัชนีคัดกรองของโครงการ (รวมกันได้ 1.00) */
export const WQI_WEIGHTS = Object.freeze({
  dissolvedOxygen: 0.30,
  pH: 0.15,
  tss: 0.15,
  temperature: 0.15,
  ec: 0.10,
  arsenic: 0.15,
});

/**
 * สัดส่วนน้ำหนักขั้นต่ำที่ต้องมีข้อมูลจึงจะคำนวณดัชนีได้
 *
 * เดิมไม่มีเกณฑ์นี้ ทำให้บันทึกที่มีแต่ค่า DO เพียงตัวเดียวคืนคะแนน DO
 * ออกมาเป็น "WQI" ได้เลยหลังการ renormalize น้ำหนัก ซึ่งทำให้ค่าที่มาจาก
 * ข้อมูล 1 พารามิเตอร์กับ 6 พารามิเตอร์ถูกนำมาเทียบกันบนแกนเดียวกัน
 * ต้องมีน้ำหนักรวมอย่างน้อย 0.70 (เช่น DO + pH + TSS + Temp) จึงจะคำนวณ
 */
export const WQI_MIN_WEIGHT_COVERAGE = 0.70;

/**
 * Water Quality Index (0-100) — ค่าเฉลี่ยถ่วงน้ำหนักของ sub-index
 *
 * @returns {{ value: number, usedParams: string[], weightCoverage: number } | null}
 *   คืน null เมื่อข้อมูลไม่พอตามเกณฑ์ WQI_MIN_WEIGHT_COVERAGE
 */
export function computeWQIDetailed(record) {
  const subScores = [
    { key: 'dissolvedOxygen', s: scoreDO(record?.dissolvedOxygen), w: WQI_WEIGHTS.dissolvedOxygen },
    { key: 'pH', s: scorePH(record?.pH), w: WQI_WEIGHTS.pH },
    { key: 'tss', s: scoreTSS(record?.tss), w: WQI_WEIGHTS.tss },
    { key: 'temperature', s: scoreTemp(record?.temperature), w: WQI_WEIGHTS.temperature },
    { key: 'ec', s: scoreEC(record?.ec), w: WQI_WEIGHTS.ec },
    { key: 'arsenic', s: scoreAs(record?.arsenic), w: WQI_WEIGHTS.arsenic },
  ];
  const valid = subScores.filter(x => x.s != null);
  if (valid.length === 0) return null;
  const weightCoverage = valid.reduce((sum, x) => sum + x.w, 0);
  if (weightCoverage < WQI_MIN_WEIGHT_COVERAGE) return null;
  const wqi = valid.reduce((sum, x) => sum + x.s * x.w, 0) / weightCoverage;
  return {
    value: Math.round(wqi * 10) / 10,
    usedParams: valid.map(x => x.key),
    weightCoverage: Math.round(weightCoverage * 100) / 100,
  };
}

/** รูปแบบเดิม — คืนเฉพาะตัวเลข เพื่อไม่ให้ผู้เรียกเดิมพัง */
export function computeWQI(record) {
  return computeWQIDetailed(record)?.value ?? null;
}

/**
 * แปลง WQI → ระดับความคุณภาพน้ำ
 */
export function classifyWQI(wqi) {
  if (wqi == null) return { label: 'ไม่มีข้อมูล', color: '#9e9e9e', code: 'unknown' };
  if (wqi >= 90) return { label: 'ดีมาก', color: '#2e7d32', code: 'excellent' };
  if (wqi >= 70) return { label: 'ดี', color: '#66bb6a', code: 'good' };
  if (wqi >= 50) return { label: 'ปานกลาง', color: '#fbc02d', code: 'medium' };
  if (wqi >= 30) return { label: 'แย่', color: '#ef6c00', code: 'poor' };
  return { label: 'แย่มาก', color: '#c62828', code: 'very-poor' };
}

// ─────────────────────────────────────────────────────────
// Statistics
// ─────────────────────────────────────────────────────────
export function mean(arr) {
  const valid = arr.filter(v => v != null && !isNaN(v));
  if (!valid.length) return null;
  return valid.reduce((s, v) => s + v, 0) / valid.length;
}

export function stddev(arr) {
  const valid = arr.filter(v => v != null && !isNaN(v));
  if (valid.length < 2) return null;
  const m = mean(valid);
  const variance = valid.reduce((s, v) => s + (v - m) ** 2, 0) / (valid.length - 1);
  return Math.sqrt(variance);
}

/**
 * Pearson correlation coefficient (r)
 */
export function pearson(xs, ys) {
  const pairs = [];
  for (let i = 0; i < xs.length; i++) {
    if (xs[i] != null && ys[i] != null && !isNaN(xs[i]) && !isNaN(ys[i])) {
      pairs.push([xs[i], ys[i]]);
    }
  }
  if (pairs.length < 3) return null;
  const n = pairs.length;
  const meanX = pairs.reduce((s, p) => s + p[0], 0) / n;
  const meanY = pairs.reduce((s, p) => s + p[1], 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (const [x, y] of pairs) {
    const dx = x - meanX;
    const dy = y - meanY;
    sxy += dx * dy;
    sxx += dx * dx;
    syy += dy * dy;
  }
  const denom = Math.sqrt(sxx * syy);
  if (denom === 0) return null;
  return Math.round((sxy / denom) * 1000) / 1000;
}

/**
 * Z-score based anomaly detection
 * @returns array of { index, value, zscore, isAnomaly }
 */
export function detectAnomalies(arr, threshold = 2.5) {
  const m = mean(arr);
  const s = stddev(arr);
  if (m == null || !s) return arr.map(() => ({ isAnomaly: false }));
  return arr.map((v, i) => {
    if (v == null || isNaN(v)) return { index: i, value: v, zscore: null, isAnomaly: false };
    const z = (v - m) / s;
    return { index: i, value: v, zscore: Math.round(z * 100) / 100, isAnomaly: Math.abs(z) > threshold };
  });
}

// ─────────────────────────────────────────────────────────
// Aggregation
// ─────────────────────────────────────────────────────────
export function groupByMonth(records) {
  const byMonth = {};
  for (const r of records) {
    if (!r.measuredDate) continue;
    const d = r.measuredDate instanceof Date ? r.measuredDate : new Date(r.measuredDate);
    if (isNaN(d.getTime())) continue;
    const key = bangkokMonthKey(d);
    if (!key) continue;
    if (!byMonth[key]) byMonth[key] = [];
    byMonth[key].push(r);
  }
  return byMonth;
}

export function groupByWaterbody(records) {
  const groups = {};
  for (const r of records) {
    const key = r.waterbody || 'ไม่ระบุ';
    if (!groups[key]) groups[key] = [];
    groups[key].push(r);
  }
  return groups;
}

/**
 * สรุปรายเดือน (ต่อ waterbody)
 */
export function monthlySummary(records) {
  const byWb = groupByWaterbody(records);
  const result = {};
  for (const [wb, wbRecords] of Object.entries(byWb)) {
    const byMonth = groupByMonth(wbRecords);
    result[wb] = Object.entries(byMonth)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([ym, recs]) => {
        const avgRec = {
          temperature: mean(recs.map(r => r.temperature)),
          pH: mean(recs.map(r => r.pH)),
          tss: mean(recs.map(r => r.tss)),
          ec: mean(recs.map(r => r.ec)),
          dissolvedOxygen: mean(recs.map(r => r.dissolvedOxygen)),
          arsenic: mean(recs.map(r => r.arsenic)),
        };

        // ต้องคำนวณ WQI ของแต่ละบันทึกก่อนแล้วจึงเฉลี่ย — ไม่ใช่เฉลี่ยค่าพารามิเตอร์
        // ก่อนแล้วค่อยคำนวณ WQI ครั้งเดียว เพราะ sub-index เป็นฟังก์ชันเส้นหัก
        // ค่าเฉลี่ยของ f(x) จึงไม่เท่ากับ f(ค่าเฉลี่ยของ x)
        //
        // ตัวอย่าง: DO สองครั้งวัดได้ 8.0 (=100 คะแนน) และ 2.0 (=20 คะแนน)
        //   mean(WQI) = 60   ← สะท้อนว่ามีครั้งหนึ่งที่น้ำแย่มาก
        //   WQI(mean) = WQI(5.0) = 65  ← กลบเหตุการณ์ออกซิเจนต่ำไป
        const perRecord = recs.map(r => computeWQIDetailed(r)).filter(Boolean);
        const wqi = perRecord.length
          ? Math.round((perRecord.reduce((sum, x) => sum + x.value, 0) / perRecord.length) * 10) / 10
          : null;

        // เก็บค่าแบบเดิมไว้ด้วยเพื่อการตรวจสอบย้อนหลัง แต่ไม่ใช่ค่าที่แสดงผล
        const wqiOfMeans = computeWQIDetailed(avgRec)?.value ?? null;

        return {
          period: ym,
          waterbody: wb,
          count: recs.length,
          ...avgRec,
          wqi,
          // จำนวนบันทึกที่มีข้อมูลพอคำนวณ WQI จริง (อาจน้อยกว่า count)
          wqiSampleCount: perRecord.length,
          // สัดส่วนน้ำหนักเฉลี่ยของพารามิเตอร์ที่มีข้อมูล — บอกว่าค่านี้ครบแค่ไหน
          wqiWeightCoverage: perRecord.length
            ? Math.round((perRecord.reduce((sum, x) => sum + x.weightCoverage, 0) / perRecord.length) * 100) / 100
            : null,
          wqiOfMeans,
          wqiClass: classifyWQI(wqi).code,
        };
      });
  }
  return result;
}
