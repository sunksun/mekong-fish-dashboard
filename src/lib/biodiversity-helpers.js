/**
 * ตัวคำนวณดัชนีความหลากหลายทางชีวภาพ
 * /api/reports/biodiversity
 */

export const SIMPSON_FORM = Object.freeze({
  UNBIASED: 'unbiased',
  BIASED: 'biased',
  AUTO: 'auto',
});

/**
 * Shannon–Wiener (H′) ฐาน e — หน่วยเป็น nat
 *
 * ใช้ได้กับทั้งจำนวนตัวและน้ำหนัก เพราะคำนวณจากสัดส่วน p = n/N ไม่ได้ใช้ n โดยตรง
 * ถ้าจะคำนวณ Pielou (J′ = H′/ln S) ต้องใช้ ln ฐานเดียวกันเสมอ
 */
export function shannonWiener(counts) {
  const total = counts.reduce((a, b) => a + b, 0);
  if (total === 0) return 0;
  return -counts.reduce((sum, n) => {
    if (n === 0) return sum;
    const p = n / total;
    return sum + p * Math.log(p);
  }, 0);
}

/**
 * ข้อมูลชุดนี้เป็น "จำนวนนับ" (จำนวนเต็มไม่ติดลบ) หรือไม่
 *
 * ใช้ตัดสินว่าสูตร Simpson แบบ unbiased ใช้ได้ไหม — ดูคำอธิบายใน simpsonD()
 */
export function isCountData(counts) {
  return (counts || []).every(n => Number.isFinite(n) && n >= 0 && Number.isInteger(n));
}

/**
 * Simpson (1−D)
 *
 * มีสองสูตรที่ใช้กันและ "ไม่ได้ใช้แทนกันได้":
 *
 *   unbiased (hypergeometric) = 1 − Σn(n−1) / N(N−1)
 *     นิยามว่า "ความน่าจะเป็นที่สุ่มสิ่งมีชีวิต 2 ตัวโดยไม่ใส่คืนแล้วได้คนละชนิด"
 *     ⚠️ นิยามนี้ใช้ได้เฉพาะเมื่อ n เป็น "จำนวนตัว" ที่เป็นจำนวนเต็มเท่านั้น
 *     ถ้า n < 1 (เช่นน้ำหนัก 0.5 กก.) เทอม n(n−1) จะติดลบ ทำให้ผลลัพธ์หลุดช่วง [0,1]
 *     ตัวอย่าง: น้ำหนัก [0.5, 0.4, 0.3] กก. ให้ค่า 3.92 ซึ่งเป็นไปไม่ได้
 *
 *   biased (Gini–Simpson) = 1 − Σp²   โดย p = n/N
 *     ใช้ได้กับน้ำหนักหรือค่าต่อเนื่องใด ๆ ที่ไม่ติดลบ และอยู่ในช่วง [0,1) เสมอ
 *
 * ค่าเริ่มต้น 'auto' เลือกให้อัตโนมัติจากชนิดข้อมูล เพื่อให้ผู้เรียกเดิมได้ผลที่ถูกต้อง
 * โดยไม่ต้องแก้โค้ด — ผู้เรียกที่ต้องการความแน่นอนควรระบุสูตรมาเองและรายงานไว้ใน
 * ระเบียบวิธี (ดู simpsonFormUsed)
 *
 * @param {number[]} counts
 * @param {'auto'|'unbiased'|'biased'} form
 */
export function simpsonD(counts, form = SIMPSON_FORM.AUTO) {
  const values = (counts || []).filter(n => Number.isFinite(n) && n >= 0);
  const total = values.reduce((a, b) => a + b, 0);
  if (total <= 0) return 0;

  const resolved = simpsonFormUsed(values, form);

  if (resolved === SIMPSON_FORM.UNBIASED) {
    if (total <= 1) return 0;
    const sumNiNi = values.reduce((sum, n) => sum + n * (n - 1), 0);
    return 1 - sumNiNi / (total * (total - 1));
  }

  return 1 - values.reduce((sum, n) => sum + (n / total) ** 2, 0);
}

/**
 * สูตรที่ถูกใช้จริงสำหรับข้อมูลชุดนี้ — เอาไว้แสดงในรายงานและระเบียบวิธี
 * ถ้าขอ unbiased มาแต่ข้อมูลไม่ใช่จำนวนนับ จะตกไปใช้ biased เพราะ unbiased ให้ค่าผิด
 */
export function simpsonFormUsed(counts, form = SIMPSON_FORM.AUTO) {
  if (form === SIMPSON_FORM.BIASED) return SIMPSON_FORM.BIASED;
  return isCountData(counts) ? SIMPSON_FORM.UNBIASED : SIMPSON_FORM.BIASED;
}

export const SIMPSON_FORM_LABEL = Object.freeze({
  [SIMPSON_FORM.UNBIASED]: 'สูตร unbiased: 1 − Σn(n−1)/N(N−1)',
  [SIMPSON_FORM.BIASED]: 'สูตร Gini–Simpson: 1 − Σp²',
});

export function speciesRichness(speciesMap) {
  return Object.keys(speciesMap).length;
}
