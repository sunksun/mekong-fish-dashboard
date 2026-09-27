/**
 * fish-family-colors — palette กลางสำหรับ "สีตามวงศ์ปลา" ใช้ร่วมทั้งเว็บ
 *
 * ชุดสี 9 สีเดียวกับ landing (fishFamilies) และ /api/fish-species/families
 * เพื่อให้สีวงศ์เดียวกันตรงกันทุกหน้า (การ์ด landing, หน้าวงศ์ปลา, หมุดแผนที่)
 *
 * แผนที่ fish-distribution มีวงศ์ที่จับได้จริง ~23 วงศ์ แต่กระจุกที่ไม่กี่วงศ์
 * (Top-8 ≈ 97% ของหมุด) จึงให้สีเฉพาะ Top-N วงศ์ที่พบบ่อย ที่เหลือเป็นสีเทา "อื่นๆ"
 */

// 8 สีเด่น + สีเทาปิดท้ายสำหรับ "อื่นๆ/ไม่ระบุวงศ์"
export const FAMILY_PALETTE = ['#1976d2', '#f57c00', '#388e3c', '#d32f2f', '#9c27b0', '#00acc1', '#fbc02d', '#e91e63'];
export const OTHER_FAMILY_COLOR = '#757575';
export const OTHER_FAMILY_LABEL = 'อื่นๆ';

/**
 * รับ list ของ { family, count } (เรียงมาก→น้อยหรือไม่ก็ได้) แล้วคืน
 * แผนที่ family→color: Top-N วงศ์แรกได้สีเฉพาะ ที่เหลือ (รวม null/ไม่ระบุ) = สีเทา
 * @param {Array<{family: string|null, count: number}>} familyCounts
 * @param {number} topN จำนวนวงศ์ที่ให้สีเฉพาะ (ค่าเริ่มต้น = จำนวนสีใน palette)
 * @returns {{ colorByFamily: Record<string,string>, legend: Array<{name,color,count}> }}
 */
export function buildFamilyColorMap(familyCounts, topN = FAMILY_PALETTE.length) {
  const sorted = [...familyCounts]
    .filter((f) => f.family) // ตัด null/ไม่ระบุออกจากการจัดอันดับสี
    .sort((a, b) => b.count - a.count);

  const colorByFamily = {};
  const legend = [];
  sorted.slice(0, topN).forEach((f, i) => {
    colorByFamily[f.family] = FAMILY_PALETTE[i];
    legend.push({ name: f.family, color: FAMILY_PALETTE[i], count: f.count });
  });

  // วงศ์ที่เหลือ + ไม่ระบุวงศ์ → เทา (รวมยอดไว้แสดงใน legend เป็น "อื่นๆ")
  const otherCount = familyCounts.reduce((s, f) => s + f.count, 0)
    - legend.reduce((s, l) => s + l.count, 0);
  if (otherCount > 0) {
    legend.push({ name: OTHER_FAMILY_LABEL, color: OTHER_FAMILY_COLOR, count: otherCount });
  }

  return { colorByFamily, legend };
}

/** คืนสีของวงศ์จาก colorByFamily (fallback = สีเทา "อื่นๆ") */
export function familyColor(colorByFamily, family) {
  return (family && colorByFamily[family]) || OTHER_FAMILY_COLOR;
}
