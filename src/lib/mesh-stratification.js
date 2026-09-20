/**
 * จัดกลุ่มบันทึกตามขนาดตามอง และตรวจว่าค่าที่บันทึกไว้เป็นไปได้จริงหรือไม่
 *
 * ── ขอบเขต 2026-09-19 ───────────────────────────────────────────────────────
 * ไฟล์นี้เคยคำนวณดัชนีการจับรายชั้นขนาดตาด้วย (ต่อความยาวมอง 100 ม.) ซึ่งถูกถอดออก
 * พร้อมกับการถอดดัชนีความพยายามทั้งระบบ — ดู docs/FISHING_EFFORT_METHOD.md
 *
 * ที่เหลือคือการ "จัดกลุ่ม" และ "ตรวจคุณภาพข้อมูล" ล้วน ๆ ใช้โดย `npm run check:mesh`
 * ไม่มีหน้ารายงานใดเรียกใช้
 *
 * เหตุผลที่ยังเก็บไว้: ขนาดตาเป็นตัวแปรแทรกที่ต้องรู้ตอนเขียนระเบียบวิธี และค่าที่
 * บันทึกผิด (เช่น 0.4 ซม. ที่ตกจุดทศนิยมมาจาก 4) ต้องหาให้เจอก่อนใช้ข้อมูล
 */

export const UNKNOWN_MESH_KEY = 'unknown';

/**
 * ช่วงขนาดตามองที่เป็นไปได้จริงในแม่น้ำโขงตอนบน (หน่วยเซนติเมตร)
 *
 * ขอบล่าง 1 ซม. — เล็กกว่านี้คือมุ้งลวด (ค่าต่ำสุดที่บันทึกจริงคือ 2 ซม.)
 * ขอบบน 50 ซม. — สูงกว่าค่าสูงสุดที่บันทึกจริง (มองซิ่ง 25+40) พอสมควร
 *
 * ระบบไม่ลบและไม่แก้ค่าให้เอง เพราะการเดาแทนผู้บันทึกอันตรายกว่า — แค่ติดธงให้เห็น
 */
export const PLAUSIBLE_MESH_CM = { min: 1, max: 50 };

/**
 * แปลงรายการขนาดตา (ซม.) เป็น key ของชั้นที่เสถียร
 *
 * ใช้ "ค่าจริงที่บันทึกไว้" ไม่จัดเป็นช่วงเล็ก/กลาง/ใหญ่ เพราะเส้นแบ่งช่วงเป็นค่าที่
 * ต้องมีเหตุผลรองรับในบทความ — การแยกตามค่าจริงไม่ต้องตั้งสมมติฐานเพิ่ม
 *
 * ค่าซ้ำถูกยุบ และเรียงจากน้อยไปมาก เพื่อให้ [18, 7] กับ [7, 18] ได้ key เดียวกัน
 */
export function meshStratumKey(meshSizesCm) {
  const values = (Array.isArray(meshSizesCm) ? meshSizesCm : [])
    .map(Number)
    .filter(value => Number.isFinite(value) && value > 0);
  if (values.length === 0) return UNKNOWN_MESH_KEY;
  return [...new Set(values)].sort((a, b) => a - b).join('+');
}

/**
 * ค่าขนาดตาในชั้นนี้หลุดช่วงที่เป็นไปได้จริงหรือไม่
 */
export function hasImplausibleMesh(key) {
  if (!key || key === UNKNOWN_MESH_KEY) return false;
  return String(key).split('+')
    .map(Number)
    .some(value => !Number.isFinite(value) || value < PLAUSIBLE_MESH_CM.min || value > PLAUSIBLE_MESH_CM.max);
}

/**
 * ชื่อภาษาไทยของชั้นสำหรับแสดงผลในสคริปต์ตรวจข้อมูล
 * มองที่มีตาสองขนาดประกบกันเรียก "มองซิ่ง" ตามศัพท์ที่ผู้เก็บข้อมูลใช้
 */
export function meshStratumLabel(key) {
  if (!key || key === UNKNOWN_MESH_KEY) return 'ไม่ระบุขนาดตา';
  const parts = String(key).split('+');
  const base = parts.length > 1 ? `มองซิ่ง ${parts.join('+')} ซม.` : `ตา ${parts[0]} ซม.`;
  return hasImplausibleMesh(key) ? `${base} ⚠️ ค่าน่าสงสัย` : base;
}
