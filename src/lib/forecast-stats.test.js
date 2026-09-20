import test from 'node:test';
import assert from 'node:assert/strict';
import {
  Z_95,
  forecastHorizonCap,
  centeredMovingAverage,
  predictionInterval,
  slopeSignificance,
  tCritical95,
  trendLabel,
} from './forecast-stats.js';

const close = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) < tol, `${a} != ${b}`);

// จำลอง model ที่ linearRegression() ของหน้าพยากรณ์คืนมา
const model = ({ slope = 1, intercept = 0, se = 1, sxx = 10, n = 8, xMean = 3.5 }) =>
  ({ slope, intercept, se, sxx, n, xMean });

// ── ข้อ 2: ช่วงความเชื่อมั่นต้องใช้ t ไม่ใช่ z ──────────────────────────────
test('t critical matches the published table for small samples', () => {
  close(tCritical95(1), 12.706);
  close(tCritical95(6), 2.447, 1e-3);   // n = 8 เดือน → df = 6
  close(tCritical95(10), 2.228, 1e-3);
  close(tCritical95(30), 2.042, 1e-3);
});

test('t converges towards z as the sample grows', () => {
  assert.ok(tCritical95(6) > tCritical95(30));
  assert.ok(tCritical95(30) > tCritical95(200));
  assert.equal(tCritical95(5000), Z_95);
});

test('a nonsensical df still returns a usable critical value', () => {
  assert.equal(tCritical95(0), 12.706);
  assert.equal(tCritical95(-3), 12.706);
  assert.equal(tCritical95(NaN), 12.706);
});

// Regression 2026-09-19: หน้าพยากรณ์ใช้ z = 1.96 กับข้อมูล 8 เดือน
// ทำให้แถบความเชื่อมั่นแคบกว่าความจริงราว 25%
test('the interval is wider than the old z-based one for a small sample', () => {
  const m = model({ n: 8 });
  const [lo, hi] = predictionInterval(m, 10);
  const width = hi - lo;

  const zMargin = Z_95 * m.se * Math.sqrt(1 + 1 / m.n + (10 - m.xMean) ** 2 / m.sxx);
  const zWidth = 2 * zMargin;

  assert.ok(width > zWidth, 'ช่วงที่ใช้ t ต้องกว้างกว่าช่วงที่ใช้ z');
  close(width / zWidth, 2.447 / 1.96, 1e-3);
});

test('the interval widens the further we extrapolate', () => {
  const m = model({ n: 8 });
  const near = predictionInterval(m, 4);
  const far = predictionInterval(m, 20);
  assert.ok((far[1] - far[0]) > (near[1] - near[0]));
});

// ── ข้อ 3: ป้ายแนวโน้มต้องอิงนัยสำคัญ ไม่ใช่ค่าคงที่ ±0.5 ───────────────────
test('slope significance is a t-test, not a fixed threshold', () => {
  // ความชัน 1 กับ se(slope) = 1/√10 ≈ 0.316 → t ≈ 3.16 > 2.447
  const sig = slopeSignificance(model({ slope: 1, se: 1, sxx: 10, n: 8 }));
  close(sig.se, 1 / Math.sqrt(10));
  assert.equal(sig.df, 6);
  assert.equal(sig.significant, true);
});

// นี่คือข้อมูลจริงของโครงการ: ความชัน −38.6 ตัว/เดือน แต่ข้อมูลกระจายมาก
// เกณฑ์เดิม |slope| > 0.5 จะขึ้น "แนวโน้มลดลง" ทันที ทั้งที่ทางสถิติสรุปไม่ได้
test('a large slope with large scatter is no longer called a trend', () => {
  const m = model({ slope: -38.6, se: 900, sxx: 42, n: 8 });
  const sig = slopeSignificance(m);
  assert.equal(sig.significant, false, 't ต่ำกว่าค่าวิกฤต จึงสรุปแนวโน้มไม่ได้');
  assert.match(trendLabel(m), /ยังไม่พบแนวโน้มที่มีนัยสำคัญ/);
  assert.doesNotMatch(trendLabel(m), /ลดลง/);
});

test('a genuinely significant decline is still reported as one', () => {
  assert.match(trendLabel(model({ slope: -38.6, se: 20, sxx: 42, n: 8 })), /แนวโน้มลดลง/);
  assert.match(trendLabel(model({ slope: 38.6, se: 20, sxx: 42, n: 8 })), /แนวโน้มเพิ่มขึ้น/);
});

test('too few points yields an explicit "not enough data" label', () => {
  assert.match(trendLabel(model({ n: 2 })), /ข้อมูลไม่พอ/);
  assert.equal(slopeSignificance(model({ n: 2 })), null);
  assert.equal(slopeSignificance(null), null);
  assert.equal(slopeSignificance(model({ sxx: 0 })), null);
});

// ── ข้อ 10: ค่าเฉลี่ยเคลื่อนที่ต้องอยู่กึ่งกลาง ────────────────────────────
test('the smoothed line stays symmetric around a spike', () => {
  const smoothed = centeredMovingAverage([0, 0, 0, 30, 0, 0, 0], 3);
  // ยอดแหลมอยู่ที่ index 3 → เส้นเรียบต้องสมมาตรรอบ index 3
  close(smoothed[2], smoothed[4], 1e-9);
  close(smoothed[1], smoothed[5], 1e-9);
  close(smoothed[0], smoothed[6], 1e-9);
});

// Regression 2026-09-19: ของเดิมใช้ start = i − 1 แล้ว end = start + 3 ทำให้ที่ i = 0
// ได้ค่าเฉลี่ยของจุด 0,1,2 ซึ่งมีจุดศูนย์กลางที่ index 1 → เส้นเรียบเลื่อนไปขวาที่ต้นกราฟ
test('the left edge no longer borrows a third point from the right', () => {
  const values = [10, 20, 30, 40];
  const buggyLeftEdge = (10 + 20 + 30) / 3;   // พฤติกรรมเดิม
  assert.notEqual(centeredMovingAverage(values, 3)[0], buggyLeftEdge);
  close(centeredMovingAverage(values, 3)[0], (10 + 20) / 2, 1e-9);
});

test('the window shrinks at the edges instead of borrowing from one side', () => {
  const smoothed = centeredMovingAverage([10, 20, 30, 40], 3);
  close(smoothed[0], (10 + 20) / 2, 1e-9);           // ขอบซ้าย: ใช้ 2 จุด
  close(smoothed[1], (10 + 20 + 30) / 3, 1e-9);
  close(smoothed[3], (30 + 40) / 2, 1e-9);           // ขอบขวา: ใช้ 2 จุด
});

test('a flat series stays flat after smoothing', () => {
  assert.deepEqual(centeredMovingAverage([5, 5, 5, 5], 3), [5, 5, 5, 5]);
});

test('smoothing degenerate input does not throw', () => {
  assert.deepEqual(centeredMovingAverage([], 3), []);
  assert.deepEqual(centeredMovingAverage(null, 3), []);
  assert.deepEqual(centeredMovingAverage([7], 3), [7]);
});

// ── เพดานของช่วงพยากรณ์ ─────────────────────────────────────────
test('forecastHorizonCap: ไม่ให้พยากรณ์ไกลเกินครึ่งหนึ่งของข้อมูลฝึก', () => {
  // บั๊กเดิม: ฝึก 6 เดือนแล้วพยากรณ์ได้ 12 เดือน = ทำนายไกลกว่าข้อมูลที่มี 2 เท่า
  assert.equal(forecastHorizonCap(6), 3);
  assert.equal(forecastHorizonCap(12), 6);
  assert.equal(forecastHorizonCap(7), 3);
  // อย่างน้อย 1 เดือนเสมอ แม้ข้อมูลน้อยมาก
  assert.equal(forecastHorizonCap(1), 1);
  assert.equal(forecastHorizonCap(0), 1);
});

test('predictionInterval: ขอบล่างติดลบได้ตามสูตร — ผู้เรียกต้องเป็นคนตัดและแจ้ง', () => {
  // อนุกรมที่กระจายมากและค่าเฉลี่ยต่ำ ทำให้ขอบล่างของช่วงพยากรณ์ติดลบ
  const model = { slope: 1, intercept: 2, se: 20, xMean: 3, sxx: 10, n: 6 };
  const [lo, hi] = predictionInterval(model, 10);
  assert.ok(lo < 0, `คาดว่าขอบล่างติดลบ แต่ได้ ${lo}`);
  assert.ok(hi > lo);
  // สูตรต้องไม่ตัดค่าเอง เพื่อให้หน้าเว็บรู้ว่าต้องแจ้งผู้อ่านว่าช่วงถูกตัด
});

test('slopeSignificance: ความชันเท่ากันแต่ n ต่างกันให้ผลต่างกัน', () => {
  const noisy = { slope: 5, se: 50, sxx: 10, n: 4 };
  const clean = { slope: 5, se: 5, sxx: 100, n: 20 };
  assert.equal(slopeSignificance(noisy).significant, false);
  assert.equal(slopeSignificance(clean).significant, true);
});
