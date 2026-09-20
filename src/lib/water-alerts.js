/**
 * Water-level notification alerts — single source of truth.
 *
 * เดิม logic นี้อยู่ inline ใน src/lib/topbar-alerts.js (กระดิ่ง Dashboard)
 * ส่วน src/app/api/landing-data/route.js (กระดิ่ง Landing) มีแค่ water-critical
 * ทำให้จำนวนแจ้งเตือนสองหน้าไม่ตรงกัน ตอนนี้ทั้งสองหน้า import buildWaterAlerts()
 * ตัวเดียวกัน → เกณฑ์ water alert เหมือนกันทุกประการ
 *
 * เป็น pure function: รับ array ของ record ที่ normalize แล้ว คืน array ของ alert
 * ไม่ผูกกับ Firestore เพื่อให้ทั้ง client (topbar) และ server (landing API) เรียกได้
 */

import { CHIANG_KHAN_THRESHOLDS } from './research-report-helpers.js';

// เกณฑ์ระดับน้ำต้องเป็นค่าเดียวกับที่รายงาน "วิเคราะห์ระดับน้ำ" ใช้
// เดิมแจ้งเตือนใช้ 14.0 แต่รายงานใช้ 14.5 ทำให้จำนวนวันเตือนของสองหน้าไม่ตรงกัน
// จึงดึงค่ามาจาก CHIANG_KHAN_THRESHOLDS ซึ่งเป็นแหล่งความจริงเดียว
export const CRITICAL_WATER_LEVEL = CHIANG_KHAN_THRESHOLDS.FLOOD_LEVEL;   // 16.0 ม.
export const WARNING_WATER_LEVEL = CHIANG_KHAN_THRESHOLDS.ALARM_LEVEL;    // 14.5 ม.
export const HEAVY_RAINFALL_MM = CHIANG_KHAN_THRESHOLDS.HEAVY_RAIN_THRESHOLD; // 50 มม./วัน
// ระดับน้ำที่เพิ่มขึ้นรวมภายในหน้าต่าง 3 วัน (ไม่ใช่ต่อวัน) — เกณฑ์ของโครงการเอง
export const RAPID_RISE_THRESHOLD = 0.5; // ม. ต่อหน้าต่าง 3 วัน

/**
 * @param {Array<{id, date: Date, dateLabel: string, level: number, rain: number, station: string}>} records
 *   เรียงใหม่สุดก่อน (date desc). level/rain เป็น number (อาจ NaN ได้ถ้าไม่มีข้อมูล)
 * @returns {Array} alerts — {id, type, severity, title, detail, timestamp}
 *   timestamp เป็น epoch ms (number) ให้เหมือนกันทั้งระบบ (rare-fish ก็เป็น number)
 */
export function buildWaterAlerts(records) {
  const alerts = [];

  // 1) ตรวจแต่ละ record
  for (const r of records) {
    if (isNaN(r.level)) continue;

    if (r.level >= CRITICAL_WATER_LEVEL) {
      alerts.push({
        id: `water-critical-${r.id}`,
        type: 'water-level',
        severity: 'critical',
        title: `ระดับน้ำวิกฤต ${r.level.toFixed(2)} ม. (เกินตลิ่ง)`,
        detail: `สถานี ${r.station} · ${r.dateLabel}`,
        timestamp: r.date.getTime(),
      });
    } else if (r.level >= WARNING_WATER_LEVEL) {
      alerts.push({
        id: `water-warning-${r.id}`,
        type: 'water-level',
        severity: 'warning',
        title: `ระดับน้ำเตือน ${r.level.toFixed(2)} ม.`,
        detail: `ใกล้ตลิ่งวิกฤต ${CRITICAL_WATER_LEVEL.toFixed(1)} ม. · สถานี ${r.station} · ${r.dateLabel}`,
        timestamp: r.date.getTime(),
      });
    }

    if (!isNaN(r.rain) && r.rain > HEAVY_RAINFALL_MM) {
      alerts.push({
        id: `rainfall-${r.id}`,
        type: 'rainfall',
        severity: r.rain > 100 ? 'critical' : 'warning',
        title: `ฝนตกหนัก ${r.rain.toFixed(1)} มม.`,
        detail: `สถานี ${r.station} · ${r.dateLabel}`,
        timestamp: r.date.getTime(),
      });
    }
  }

  // 2) Rapid rise trend detection (ภายในหน้าต่าง 3 วันปฏิทิน)
  //
  // เดิมโค้ดสมมติว่า records[2] คือ "3 วันก่อน" เสมอ ซึ่งไม่จริงเมื่อข้อมูลขาดวัน —
  // ถ้าสถานีไม่ได้บันทึกไป 2 สัปดาห์ records[2] อาจห่างกัน 20 วัน แล้วรายงานว่า
  // "เพิ่มเร็วใน 3 วัน" ทั้งที่ไม่ใช่ จึงต้องตรวจระยะห่างของวันที่จริงก่อน
  if (records.length >= 3) {
    const latest = records[0];
    const earlier = records[2];
    const dayGap = !isNaN(latest.level) && !isNaN(earlier.level) && latest.date && earlier.date
      ? Math.round((latest.date.getTime() - earlier.date.getTime()) / 86400000)
      : null;
    // ยอมรับเฉพาะกรณีที่ 3 บันทึกล่าสุดอยู่ภายในช่วง 2–4 วันจริง
    if (dayGap !== null && dayGap >= 2 && dayGap <= 4) {
      const rise = latest.level - earlier.level;
      if (rise >= RAPID_RISE_THRESHOLD) {
        alerts.push({
          id: `water-rising-${latest.id}`,
          type: 'water-level',
          severity: rise >= 1.0 ? 'critical' : 'warning',
          title: `ระดับน้ำเพิ่มเร็ว +${rise.toFixed(2)} ม. ใน ${dayGap} วัน`,
          detail: `จาก ${earlier.level.toFixed(2)} → ${latest.level.toFixed(2)} ม. · ${latest.dateLabel}`,
          timestamp: latest.date.getTime(),
        });
      }
    }
  }

  return alerts;
}
