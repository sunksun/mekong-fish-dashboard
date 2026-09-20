/**
 * สถิติสำหรับค่าสหสัมพันธ์ (Pearson r)
 *
 * เหตุผลที่ต้องมีไฟล์นี้: ชุดข้อมูลของโครงการมีอย่างมาก 12 เดือน การติดป้าย
 * "สัมพันธ์แรง" จากค่า |r| เพียงอย่างเดียวจึงทำให้เข้าใจผิด — ที่ n = 3 ค่า r
 * ต้องมากกว่า 0.997 จึงจะมีนัยสำคัญที่ α = 0.05 แต่ r = 0.85 ก็ดู "แรง" แล้ว
 * ทุกที่ที่แสดงค่า r จึงต้องแสดง n และ p ควบคู่เสมอ
 */

import { studentTTwoTailedP } from './research-stats.js';

/** ระดับนัยสำคัญมาตรฐานของรายงานชุดนี้ */
export const ALPHA = 0.05;

/**
 * p-value สองทางของสหสัมพันธ์ Pearson
 * t = r * sqrt((n - 2) / (1 - r^2)), df = n - 2
 * คืน null เมื่อคำนวณไม่ได้ (n < 3 หรือ |r| = 1 พอดี)
 */
export function pearsonPValue(r, n) {
  // ระวัง Number(null) === 0 ซึ่งเป็นค่าที่ finite — ต้องกันไว้ก่อน
  // มิฉะนั้น r ที่เป็น null จะกลายเป็น r = 0 แล้วคืน p = 1 ราวกับทดสอบได้จริง
  if (r === null || r === undefined || n === null || n === undefined) return null;
  const rNum = Number(r);
  const nNum = Number(n);
  if (!Number.isFinite(rNum) || !Number.isFinite(nNum)) return null;
  const df = Math.floor(nNum) - 2;
  if (df < 1) return null;
  const rSq = rNum * rNum;
  if (rSq >= 1) return 0;
  const t = Math.abs(rNum) * Math.sqrt(df / (1 - rSq));
  return studentTTwoTailedP(t, df);
}

/**
 * สรุปผลการทดสอบนัยสำคัญของ r
 * คืน null เมื่อข้อมูลไม่พอ (n < 3)
 */
export function correlationSignificance(r, n, alpha = ALPHA) {
  const p = pearsonPValue(r, n);
  if (p === null) return null;
  const df = Math.floor(Number(n)) - 2;
  return { p, df, n: Math.floor(Number(n)), significant: p < alpha, alpha };
}

/** จัดรูป p-value ให้อ่านง่าย */
export function formatPValue(p) {
  if (p === null || p === undefined || !Number.isFinite(p)) return '-';
  if (p < 0.001) return 'p < 0.001';
  return `p = ${p.toFixed(3)}`;
}

/**
 * ป้ายความแรงของสหสัมพันธ์ — จะติดป้ายความแรงก็ต่อเมื่อผ่านนัยสำคัญแล้วเท่านั้น
 * ถ้ายังไม่มีนัยสำคัญจะรายงานว่า "ยังไม่มีนัยสำคัญ" ไม่ว่าค่า |r| จะสูงแค่ไหน
 */
export function correlationLabel(r, n, alpha = ALPHA) {
  if (r === null || r === undefined || !Number.isFinite(Number(r))) {
    return { label: 'ไม่มีข้อมูล', color: '#9e9e9e', significant: false, sig: null };
  }
  const sig = correlationSignificance(r, n, alpha);
  if (!sig) {
    return { label: 'ข้อมูลไม่พอทดสอบ', color: '#9e9e9e', significant: false, sig: null };
  }
  if (!sig.significant) {
    return { label: 'ยังไม่มีนัยสำคัญ', color: '#9e9e9e', significant: false, sig };
  }
  const value = Number(r);
  const abs = Math.abs(value);
  const dir = value > 0 ? 'บวก' : 'ลบ';
  const color = value > 0 ? '#2e7d32' : '#c62828';
  if (abs >= 0.7) return { label: `สัมพันธ์${dir}แรง`, color, significant: true, sig };
  if (abs >= 0.4) return { label: `สัมพันธ์${dir}ปานกลาง`, color: value > 0 ? '#66bb6a' : '#ef6c00', significant: true, sig };
  return { label: `สัมพันธ์${dir}อ่อน`, color: '#fbc02d', significant: true, sig };
}

/**
 * การแก้ค่า p แบบ Holm–Bonferroni สำหรับการทดสอบหลายครั้งพร้อมกัน
 * (รายงานนี้เปรียบเทียบพารามิเตอร์น้ำ 6 ตัวกับตัวชี้วัดปลาในหน้าจอเดียว
 * ถ้าไม่ปรับ โอกาสเจอ "นัยสำคัญ" ลวงอย่างน้อยหนึ่งครั้งสูงถึง ~26%)
 *
 * @param {Array<number|null>} pValues
 * @returns {Array<number|null>} ค่า p ที่ปรับแล้ว เรียงตำแหน่งเดิม
 */
export function holmBonferroni(pValues) {
  const entries = pValues
    .map((p, index) => ({ p, index }))
    .filter(e => e.p !== null && e.p !== undefined && Number.isFinite(e.p));
  const m = entries.length;
  const adjusted = new Array(pValues.length).fill(null);
  if (m === 0) return adjusted;

  entries.sort((a, b) => a.p - b.p);
  let running = 0;
  entries.forEach((entry, i) => {
    const value = Math.min(1, (m - i) * entry.p);
    running = Math.max(running, value);
    adjusted[entry.index] = running;
  });
  return adjusted;
}
