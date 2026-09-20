/**
 * สถิติสำหรับหน้าพยากรณ์ — แยกออกมาเพื่อให้ unit-test ได้โดยไม่ต้องมี React
 *
 * ชุดข้อมูลของโครงการมีเพียงหลักสิบเดือน การใช้สถิติที่สมมติตัวอย่างขนาดใหญ่
 * (เช่น z = 1.96) จึงให้ช่วงความเชื่อมั่นที่แคบกว่าความจริงอย่างมีนัยสำคัญ
 */

/**
 * ค่าวิกฤต t สองหาง ที่ระดับนัยสำคัญ 0.05
 *
 * ใช้ตารางแทนการประมาณ เพราะ df ที่ใช้จริงอยู่ในช่วงเลขตัวเดียวถึงหลักสิบ
 * ซึ่งเป็นช่วงที่สูตรประมาณคลาดเคลื่อนมากที่สุด
 */
const T_95_TWO_TAILED = Object.freeze({
  1: 12.706, 2: 4.303, 3: 3.182, 4: 2.776, 5: 2.571,
  6: 2.447, 7: 2.365, 8: 2.306, 9: 2.262, 10: 2.228,
  11: 2.201, 12: 2.179, 13: 2.160, 14: 2.145, 15: 2.131,
  16: 2.120, 17: 2.110, 18: 2.101, 19: 2.093, 20: 2.086,
  21: 2.080, 22: 2.074, 23: 2.069, 24: 2.064, 25: 2.060,
  26: 2.056, 27: 2.052, 28: 2.048, 29: 2.045, 30: 2.042,
  40: 2.021, 60: 2.000, 120: 1.980,
});

export const Z_95 = 1.96;

/**
 * @param {number} df  degrees of freedom (= n − 2 สำหรับ regression เส้นตรง)
 * @returns {number} ค่าวิกฤต t — ลู่เข้าหา 1.96 เมื่อ df ใหญ่
 */
export function tCritical95(df) {
  const degrees = Math.floor(Number(df));
  if (!Number.isFinite(degrees) || degrees < 1) return T_95_TWO_TAILED[1];
  if (T_95_TWO_TAILED[degrees] !== undefined) return T_95_TWO_TAILED[degrees];
  if (degrees < 40) return T_95_TWO_TAILED[30];
  if (degrees < 60) return T_95_TWO_TAILED[40];
  if (degrees < 120) return T_95_TWO_TAILED[60];
  if (degrees < 1000) return T_95_TWO_TAILED[120];
  return Z_95;
}

/**
 * ความคลาดเคลื่อนมาตรฐานของความชัน = se / √Sxx
 */
export function slopeStandardError(model) {
  if (!model || !Number.isFinite(model.se) || !Number.isFinite(model.sxx) || model.sxx <= 0) return null;
  return model.se / Math.sqrt(model.sxx);
}

/**
 * ความชันต่างจากศูนย์อย่างมีนัยสำคัญหรือไม่ (t-test, α = 0.05)
 *
 * แทนการเทียบความชันกับค่าคงที่ที่ตั้งไว้ล่วงหน้า ซึ่งขึ้นกับหน่วยของข้อมูล:
 * เกณฑ์ ±0.5 ที่เคยใช้ ทำให้อนุกรมหลักพันตัวขึ้นป้าย "มีแนวโน้ม" เสมอ
 * เพราะความชันจริงอยู่ในหลักสิบถึงหลักร้อยตัว/เดือน
 *
 * @returns {{ t: number, tCritical: number, significant: boolean, df: number, se: number }|null}
 */
export function slopeSignificance(model) {
  const se = slopeStandardError(model);
  const df = (model?.n ?? 0) - 2;
  if (se === null || se === 0 || df < 1) return null;
  const t = model.slope / se;
  const tCritical = tCritical95(df);
  return { t, tCritical, significant: Math.abs(t) > tCritical, df, se };
}

/**
 * ป้ายแนวโน้มที่อิงนัยสำคัญทางสถิติ ไม่ใช่ขนาดของความชันดิบ
 */
export function trendLabel(model) {
  const sig = slopeSignificance(model);
  if (!sig) return '➡️ ข้อมูลไม่พอสรุปแนวโน้ม';
  if (!sig.significant) return '➡️ ยังไม่พบแนวโน้มที่มีนัยสำคัญ (p > 0.05)';
  return model.slope > 0 ? '📈 แนวโน้มเพิ่มขึ้น (p < 0.05)' : '📉 แนวโน้มลดลง (p < 0.05)';
}

/**
 * ช่วงพยากรณ์ 95% (prediction interval) โดยใช้ t ไม่ใช่ z
 *
 * เทอม √(1 + 1/n + (x−x̄)²/Sxx) คือช่วงของ "ค่าสังเกตใหม่" ไม่ใช่ของค่าเฉลี่ย
 * จึงกว้างกว่า confidence interval ของเส้น — ตรงกับที่หน้าพยากรณ์ต้องการ
 */
export function predictionInterval(model, x) {
  if (!model) return [null, null];
  const df = model.n - 2;
  const critical = df >= 1 ? tCritical95(df) : tCritical95(1);
  const yHat = model.slope * x + model.intercept;
  const margin = critical * model.se * Math.sqrt(1 + 1 / model.n + (x - model.xMean) ** 2 / model.sxx);
  return [yHat - margin, yHat + margin];
}

/**
 * ค่าเฉลี่ยเคลื่อนที่แบบ "อยู่กึ่งกลาง" จริง
 *
 * ของเดิมคำนวณ start = i − ⌊w/2⌋ แล้ว end = start + w ทำให้ที่ขอบซ้าย (i = 0)
 * ได้ค่าเฉลี่ยของจุด 0,1,2 ซึ่งมีจุดศูนย์กลางอยู่ที่ index 1 → เส้นเรียบเลื่อนไป
 * ทางขวาหนึ่งคาบที่ต้นกราฟ วิธีที่ถูกคือหน้าต่างหดลงที่ขอบ ไม่ใช่เลื่อนตำแหน่ง
 */
export function centeredMovingAverage(values, window = 3) {
  const arr = Array.isArray(values) ? values : [];
  const half = Math.floor(window / 2);
  return arr.map((_, i) => {
    const start = Math.max(0, i - half);
    const end = Math.min(arr.length, i + half + 1);
    const slice = arr.slice(start, end);
    return slice.length ? slice.reduce((a, b) => a + b, 0) / slice.length : null;
  });
}

/**
 * เพดานของช่วงพยากรณ์ตามจำนวนเดือนที่ใช้ฝึก
 *
 * การประมาณค่านอกช่วงข้อมูล (extrapolation) ด้วยเส้นตรงเชื่อถือได้เฉพาะระยะสั้น
 * เทียบกับความยาวของข้อมูลฝึก ถ้าฝึกด้วย 6 เดือนแล้วพยากรณ์ 12 เดือน เท่ากับ
 * ทำนายไกลกว่าข้อมูลที่มีถึง 2 เท่า ซึ่งไม่มีอะไรรองรับ
 * จึงจำกัดไว้ไม่เกินครึ่งหนึ่งของจำนวนเดือนที่ใช้ฝึก และอย่างน้อย 1 เดือน
 */
export function forecastHorizonCap(trainingMonths) {
  const n = Math.floor(Number(trainingMonths));
  if (!Number.isFinite(n) || n < 2) return 1;
  return Math.max(1, Math.floor(n / 2));
}
