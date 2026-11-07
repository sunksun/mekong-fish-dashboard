// ─────────────────────────────────────────────────────────────────────────────
// Schema + label logic สำหรับทะเบียนเครื่องมือประจำตัวชาวประมง (collection `fisherGear`)
//
// ⚠️ ค่าภาษาไทยและ key ในที่นี้ต้องสะกดตรงกับที่แอปมือถือ tracking-fish ใช้เป๊ะ
// ถ้าเพี้ยน (สระ/วรรณยุกต์) แอปจะ query ไม่เจอ / radio ว่างเปล่า
// ใช้ไฟล์นี้เป็นแหล่งเดียว (single source) ทั้งฝั่ง API และ UI เพื่อกันการพิมพ์ซ้ำผิด
//
// label สร้างตาม logic getGearDisplayText ของแอป (ดู buildGearLabel)
// ─────────────────────────────────────────────────────────────────────────────

// 15 ค่าที่อนุญาต (ลำดับตามแอป) — ห้ามพิมพ์อิสระ ใช้เป็น dropdown เท่านั้น
export const GEAR_NAMES = [
  'มอง', 'แห', 'เบ็ดราว', 'ลอบ', 'จั่น', 'ตุ้ม', 'กะโหล่', 'ซ่อน',
  'ต่อง', 'โต่ง', 'เบ็ดน้ำเต้า', 'เอ๊าะ', 'สวิง', 'สะดุ้ง', 'อื่นๆ',
];

// เครื่องมือหลักที่กรอกสเปคเต็ม (ขนาดตา/ยาว/ลึก)
export const NET_GEAR = ['มอง', 'แห'];

// นิยามฟิลด์ใน details ตามชนิดเครื่องมือ — key ต้องเป็น ascii ตรงตามนี้
// quantity ล็อกเป็น "1" เสมอ (1 document = 1 ชิ้น) คงไว้เพื่อ compatibility กับแอป
// รูปแบบ field: { key, label, suffix, required }
export function gearFields(gearName) {
  if (NET_GEAR.includes(gearName)) {
    return [
      { key: 'meshSize', label: 'ขนาดตา', suffix: 'ซม.', required: true },
      { key: 'length', label: 'ความยาว', suffix: 'ม.', required: true },
      { key: 'depth', label: 'ความลึก', suffix: 'ม.', required: true },
    ];
  }
  if (gearName === 'เบ็ดน้ำเต้า') {
    return [{ key: 'size', label: 'เบอร์', suffix: '', required: true }];
  }
  if (gearName === 'อื่นๆ') {
    return [{ key: 'custom', label: 'ชื่อเครื่องมือ', suffix: '', required: true }];
  }
  // ที่เหลือ: มีแค่ quantity (กรอกอัตโนมัติ)
  return [];
}

// สร้างข้อความสรุปบน radio ในแอป — ตรง logic getGearDisplayText เป๊ะ
// ข้ามส่วนที่ไม่มีค่า (ไม่ใส่ "undefined")
export function buildGearLabel(gearName, details = {}) {
  const d = details || {};
  if (gearName === 'อื่นๆ') {
    return `${d.custom || ''}${d.quantity ? ` จำนวน ${d.quantity}` : ''}`.trim();
  }
  if (gearName === 'มอง' || gearName === 'แห') {
    const parts = [];
    if (d.meshSize) parts.push(`ขนาดตา ${d.meshSize} ซม.`);
    if (d.length) parts.push(`ยาว ${d.length} ม.`);
    if (d.depth) parts.push(`ลึก ${d.depth} ม.`);
    if (d.quantity) parts.push(`จำนวน ${d.quantity} ผืน`);
    return parts.join(' ');
  }
  if (gearName === 'เบ็ดน้ำเต้า') {
    const parts = [];
    if (d.size) parts.push(`เบอร์ ${d.size}`);
    if (d.quantity) parts.push(`จำนวน ${d.quantity} เต้า`);
    return parts.join(' ');
  }
  return d.quantity ? `จำนวน ${d.quantity}` : '';
}

// ─── แนะนำเครื่องมือจากประวัติ (fishingRecords) ───────────────────────────────
// ดึง config เครื่องมือที่ "ไม่ซ้ำ" ที่ชาวประมงเคยใช้ จาก record.fishingGear
// ใช้ชื่อดิบ (fishingGear.name) ไม่ผ่าน getFishingGear เพื่อไม่ให้ "มอง" ถูก
// relabel เป็น "มองซิ่ง" (ซึ่งไม่อยู่ใน 15 ค่า) — มองหลายขนาดตาจึงยังนับเป็น "มอง"

// normalize ค่าตัวเลขเป็น string รูปแบบเดียว ใช้ทั้งเทียบซ้ำและเก็บลง details
// "3.0", " 3 ", "3" → "3"; ค่าว่าง/ไม่ใช่ตัวเลข → ''
function normNum(value) {
  if (value === '' || value == null) return '';
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? String(n) : '';
}

// สร้าง config เครื่องมือมาตรฐานจาก record หนึ่ง — คืน null ถ้าชื่อไม่อยู่ใน 15 ค่า
export function gearConfigFromRecord(fishingGear) {
  const g = fishingGear || {};
  const name = String(g.name || '').trim();
  if (!GEAR_NAMES.includes(name)) return null; // ตัด "มองซิ่ง"/ชื่อแปลก/ว่าง ออก
  const rawDetails = g.details && typeof g.details === 'object' ? g.details : {};
  const details = {};
  let hasSpec = false;
  for (const field of gearFields(name)) {
    // custom เป็น string ล้วน ไม่ normalize ด้วย normNum
    const v = field.key === 'custom'
      ? String(rawDetails[field.key] || '').trim()
      : normNum(rawDetails[field.key]);
    if (v) { details[field.key] = v; hasSpec = true; }
  }
  return { gearName: name, details, hasSpec };
}

// รวม record หลายรายการ → รายการ config ที่ไม่ซ้ำ พร้อมนับจำนวนครั้งที่ใช้
// records: [{ fishingGear }], existingKeys: Set ของ configKey ที่มีใน fisherGear แล้ว
export function extractGearSuggestions(records, existingKeys = new Set()) {
  const map = new Map(); // configKey -> { gearName, details, hasSpec, count, alreadyAdded }
  for (const r of records || []) {
    const cfg = gearConfigFromRecord(r.fishingGear);
    if (!cfg) continue;
    const key = configKey(cfg.gearName, cfg.details);
    if (!map.has(key)) {
      map.set(key, { ...cfg, count: 0, alreadyAdded: existingKeys.has(key) });
    }
    map.get(key).count += 1;
  }
  // เรียง: ยังไม่เพิ่ม + ใช้บ่อย มาก่อน
  return [...map.values()].sort((a, b) =>
    (a.alreadyAdded === b.alreadyAdded ? 0 : a.alreadyAdded ? 1 : -1)
    || b.count - a.count
    || a.gearName.localeCompare(b.gearName, 'th'));
}

// คีย์ระบุ config เครื่องมือหนึ่งแบบ (ชนิด + สเปคที่ normalize แล้ว) สำหรับ dedup
// ใช้ได้ทั้งกับ suggestion และกับ fisherGear ที่มีอยู่ (ต้อง normalize ก่อนเทียบ)
export function configKey(gearName, details = {}) {
  const parts = [gearName];
  for (const field of gearFields(gearName)) {
    const v = field.key === 'custom'
      ? String(details[field.key] || '').trim()
      : normNum(details[field.key]);
    parts.push(`${field.key}=${v}`);
  }
  return parts.join('|');
}

// ตรวจความถูกต้องของ payload ก่อนเขียน — คืน { ok, error, details }
// บังคับ: gearName ต้องอยู่ใน 15 ค่า, ฟิลด์ required ต้องไม่ว่าง, เก็บทุกค่าเป็น string
export function validateGear(gearName, rawDetails = {}) {
  if (!GEAR_NAMES.includes(gearName)) {
    return { ok: false, error: 'ชนิดเครื่องมือไม่ถูกต้อง' };
  }
  const details = { quantity: '1' }; // default/ล็อก quantity
  for (const field of gearFields(gearName)) {
    const value = rawDetails[field.key];
    const str = value == null ? '' : String(value).trim();
    if (field.required && !str) {
      return { ok: false, error: `กรุณากรอก${field.label}` };
    }
    if (str) details[field.key] = str;
  }
  return { ok: true, details };
}
