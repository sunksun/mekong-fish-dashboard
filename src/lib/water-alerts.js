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

export const CRITICAL_WATER_LEVEL = 16.0;
export const WARNING_WATER_LEVEL = 14.0;
export const HEAVY_RAINFALL_MM = 50;
export const RAPID_RISE_THRESHOLD = 0.5; // ม./วัน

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
        detail: `ใกล้ตลิ่งวิกฤต 16.0 ม. · สถานี ${r.station} · ${r.dateLabel}`,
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

  // 2) Rapid rise trend detection (3 วันล่าสุด)
  if (records.length >= 3) {
    const latest = records[0];
    const threeAgo = records[2];
    if (!isNaN(latest.level) && !isNaN(threeAgo.level)) {
      const rise = latest.level - threeAgo.level;
      if (rise >= RAPID_RISE_THRESHOLD) {
        alerts.push({
          id: `water-rising-${latest.id}`,
          type: 'water-level',
          severity: rise >= 1.0 ? 'critical' : 'warning',
          title: `ระดับน้ำเพิ่มเร็ว +${rise.toFixed(2)} ม. ใน 3 วัน`,
          detail: `จาก ${threeAgo.level.toFixed(2)} → ${latest.level.toFixed(2)} ม. · ${latest.dateLabel}`,
          timestamp: latest.date.getTime(),
        });
      }
    }
  }

  return alerts;
}
