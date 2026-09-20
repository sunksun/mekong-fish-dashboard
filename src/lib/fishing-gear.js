/**
 * การจำแนกเครื่องมือประมงและค่าที่วัดได้จากบันทึก
 *
 * ── ประวัติ 2026-09-19 ───────────────────────────────────────────────────────
 * ไฟล์นี้แทนที่ `fishing-effort.js` เดิม ซึ่งคำนวณ "ดัชนีการจับต่อหน่วยความพยายาม"
 * (ต่อความยาวมอง 100 ม. และต่อพื้นที่มอง 100 ตร.ม.) การคำนวณนั้นถูกถอดออกจากระบบ
 * ทั้งหมด เพราะตัวหารความพยายามเชื่อถือไม่ได้:
 *
 *   1. ฟอร์มบันทึกมีช่อง "ความยาว (ม.)" กับ "จำนวน (ผืน)" แยกกันโดยไม่ระบุว่า
 *      ความยาวเป็นยาวรวมหรือยาวต่อผืน — ตรวจข้อมูลจริงพบว่ามัธยฐานความยาวของกลุ่ม
 *      1 ผืน (300 ม.) กับ 2 ผืน (280 ม.) แทบเท่ากัน ซึ่งเป็นลายเซ็นของการกรอก
 *      "ยาวต่อผืน" → 52% ของบันทึกจะมีตัวหารต่ำกว่าจริงครึ่งหนึ่ง
 *   2. ไม่ได้เก็บจำนวนเที่ยวต่อวันและระยะเวลาแช่มอง
 *   3. ไม่ได้บันทึกวันที่จับไม่ได้ (zero catch) ดัชนีจึงเอนขึ้นอย่างเป็นระบบ
 *
 * ไฟล์นี้จึงคืนแต่ "ข้อเท็จจริงที่บันทึกไว้" ไม่แปลงเป็นดัชนีใด ๆ
 * ถ้าจะทำดัชนีความพยายามใหม่ในอนาคต ต้องแก้การเก็บข้อมูลให้ชัดก่อน แล้วค่อยเพิ่ม
 * โมดูลใหม่ — อย่าเติมกลับเข้ามาในไฟล์นี้โดยไม่แก้ต้นทาง
 */

const GILLNET_NAME_PATTERN = /มอง|อวนลอย|gill\s*net/i;

/**
 * ช่วงความลึก (ความสูงเนื้ออวน) ที่เป็นไปได้จริง หน่วยเมตร
 *
 * ใช้สำหรับตรวจคุณภาพข้อมูลเท่านั้น (npm run check:mesh) — ข้อมูลจริงมีมัธยฐาน
 * 1.2 ม. แต่มี 27 บันทึกที่กรอก 15–300 ม. ซึ่งเป็นค่าระดับ "ความยาว" ของมอง
 * แสดงว่ากรอกสลับช่อง
 */
export const PLAUSIBLE_NET_DEPTH_M = { min: 0.3, max: 10 };

export function isPlausibleNetDepth(depthMeters) {
  return Number.isFinite(depthMeters)
    && depthMeters >= PLAUSIBLE_NET_DEPTH_M.min
    && depthMeters <= PLAUSIBLE_NET_DEPTH_M.max;
}

export function positiveNumberOrNull(value) {
  if (value === '' || value == null) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/**
 * อ่านขนาดตา (ซม.) จากรูปแบบที่เก็บจริง — สตริงคั่นด้วย , ; / | หรืออาร์เรย์ของ
 * ตัวเลข/อ็อบเจ็กต์ `{ value, unit }` (หน่วยเป็นเซนติเมตรเสมอตามข้อตกลงของโครงการ)
 */
export function parseMeshSizes(value) {
  const values = Array.isArray(value) ? value : String(value ?? '').split(/[,;/|]+/);
  return [...new Set(
    values
      .map(item => positiveNumberOrNull(item && typeof item === 'object' ? item.value : item))
      .filter(v => v !== null)
  )];
}

/**
 * จำแนกเครื่องมือและอ่านค่าที่วัดได้จากบันทึกหนึ่งรายการ
 *
 * คืนเฉพาะสิ่งที่บันทึกไว้จริง ไม่มีการหาร ไม่มีหน่วยความพยายาม
 *
 * @returns {{
 *   gearFamily: 'gillnet'|'other',
 *   gearName: string,
 *   meshSizesCm: number[],
 *   totalDeployedLengthMeters: number|null,
 *   netDepthMeters: number|null,
 *   netDepthPlausible: boolean|null,
 *   panelCount: number|null,
 * }}
 */
export function getFishingGear(record) {
  const fishingGear = record?.fishingGear || {};
  const rawName = String(fishingGear.name || record?.method || '').trim();
  const details = fishingGear.details && typeof fishingGear.details === 'object'
    ? fishingGear.details
    : {};

  const meshSizesCm = parseMeshSizes(details.meshSizes ?? details.meshSize);
  const totalDeployedLengthMeters = positiveNumberOrNull(details.length);
  const netDepthMeters = positiveNumberOrNull(details.depth);
  const panelCount = positiveNumberOrNull(details.quantity);
  const isGillnet = GILLNET_NAME_PATTERN.test(rawName);

  return {
    gearFamily: isGillnet ? 'gillnet' : 'other',
    // มองที่มีตาสองขนาดประกบกันเรียก "มองซิ่ง" ตามศัพท์ที่ผู้เก็บข้อมูลใช้
    gearName: isGillnet && meshSizesCm.length > 1 ? 'มองซิ่ง' : (rawName || 'ไม่ระบุ'),
    meshSizesCm,
    totalDeployedLengthMeters,
    netDepthMeters,
    netDepthPlausible: netDepthMeters === null ? null : isPlausibleNetDepth(netDepthMeters),
    panelCount,
  };
}
