import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MRC_STANDARDS, STANDARD_SOURCE, WQI_MIN_WEIGHT_COVERAGE, WQI_WEIGHTS,
  checkStandard, computeWQI, computeWQIDetailed, mean, monthlySummary, pearson, standardsSummaryText,
} from './water-quality-helpers.js';

test('MRC aquatic-life boundary checks use the documented limits', () => {
  assert.equal(checkStandard('pH', 6).level, 'pass');
  assert.equal(checkStandard('pH', 9).level, 'pass');
  assert.equal(checkStandard('dissolvedOxygen', 5).level, 'warning');
  assert.equal(checkStandard('dissolvedOxygen', 5.01).level, 'pass');
  assert.equal(checkStandard('arsenic', 0.01).level, 'pass');
  assert.equal(checkStandard('arsenic', 0.011).level, 'warning');
  assert.equal(checkStandard('arsenic', null).level, 'unknown');
});

test('project WQI does not invent a value when every measurement is missing', () => {
  assert.equal(computeWQI({}), null);
});

test('statistics ignore null values and Pearson requires three varying pairs', () => {
  assert.equal(mean([null, 1, 3]), 2);
  assert.equal(pearson([1, 2], [2, 4]), null);
  assert.equal(pearson([1, 1, 1], [1, 2, 3]), null);
  assert.equal(pearson([1, 2, 3], [2, 4, 6]), 1);
});

// ── เกณฑ์ขั้นต่ำของจำนวนพารามิเตอร์ ───────────────────────────────
test('WQI ปฏิเสธบันทึกที่มีพารามิเตอร์ไม่พอ', () => {
  // เดิมบันทึกที่มีแต่ DO (น้ำหนัก 0.30) คืนคะแนน DO ออกมาเป็น "WQI" ได้เลย
  assert.equal(computeWQI({ dissolvedOxygen: 8 }), null);
  assert.equal(computeWQI({ dissolvedOxygen: 8, pH: 7 }), null); // 0.45
  // DO + pH + TSS + Temp = 0.75 ผ่านเกณฑ์ 0.70
  const ok = computeWQIDetailed({ dissolvedOxygen: 8, pH: 7, tss: 10, temperature: 27 });
  assert.ok(ok !== null);
  assert.equal(ok.usedParams.length, 4);
  assert.ok(ok.weightCoverage >= WQI_MIN_WEIGHT_COVERAGE);
});

test('WQI ครบทุกพารามิเตอร์ในช่วงเหมาะสมได้ 100', () => {
  const perfect = computeWQI({
    dissolvedOxygen: 9, pH: 7, tss: 10, temperature: 27, ec: 200, arsenic: 0.001,
  });
  assert.equal(perfect, 100);
});

test('น้ำหนักของ WQI รวมกันได้ 1.00 พอดี', () => {
  const total = Object.values(WQI_WEIGHTS).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(total - 1) < 1e-9);
});

// ── ความต่อเนื่องของ sub-index ────────────────────────────────────
test('sub-index ไม่มีรอยกระโดดที่ขอบของแต่ละช่วง', () => {
  // ตรวจว่าค่าที่ห่างกัน 0.001 ให้คะแนนต่างกันไม่เกิน 1 คะแนน
  const probe = (build, points, tolerance = 1) => {
    for (const x of points) {
      const before = computeWQIDetailed(build(x - 0.001));
      const after = computeWQIDetailed(build(x + 0.001));
      assert.ok(before && after);
      const gap = Math.abs(before.value - after.value);
      assert.ok(gap <= tolerance, `รอยกระโดดที่ ${x}: ต่างกัน ${gap} คะแนน`);
    }
  };
  const base = { dissolvedOxygen: 8, pH: 7, tss: 10, temperature: 27, ec: 200, arsenic: 0.001 };
  probe(v => ({ ...base, pH: v }), [5, 6, 6.5, 8.5, 9, 9.5]);
  probe(v => ({ ...base, tss: v }), [25, 50, 100, 500]);
  probe(v => ({ ...base, temperature: v }), [18, 22, 25, 30, 33, 36]);
  probe(v => ({ ...base, ec: v }), [300, 500, 800]);
});

test('อุณหภูมิสุดขั้วไม่ได้คะแนนเท่ากันอีกต่อไป', () => {
  const base = { dissolvedOxygen: 8, pH: 7, tss: 10, ec: 200, arsenic: 0.001 };
  const cold = computeWQIDetailed({ ...base, temperature: 5 }).value;
  const hot = computeWQIDetailed({ ...base, temperature: 50 }).value;
  const mild = computeWQIDetailed({ ...base, temperature: 27 }).value;
  // เดิมทั้งสองได้ 40 คะแนนเท่ากันเพราะ Math.max(0, 40)
  assert.ok(cold < mild);
  assert.ok(hot < mild);
  assert.ok(hot < cold, 'น้ำ 50°C ต้องแย่กว่าน้ำ 5°C สำหรับปลาแม่น้ำโขง');
});

// ── mean(WQI) ไม่ใช่ WQI(mean) ───────────────────────────────────
test('WQI รายเดือนเฉลี่ยจากค่ารายบันทึก ไม่ใช่คำนวณจากค่าเฉลี่ย', () => {
  const base = { pH: 7, tss: 10, temperature: 27, ec: 200, arsenic: 0.001, waterbody: 'แม่น้ำโขง' };
  const records = [
    { ...base, dissolvedOxygen: 8, measuredDate: '2026-03-05' },
    { ...base, dissolvedOxygen: 2, measuredDate: '2026-03-20' },
  ];
  const summary = monthlySummary(records)['แม่น้ำโขง'][0];
  assert.equal(summary.wqiSampleCount, 2);
  // เฉลี่ยของสองค่า ต้องต่ำกว่าค่าที่คำนวณจากค่าเฉลี่ยของ DO
  assert.ok(summary.wqi < summary.wqiOfMeans,
    `mean(WQI)=${summary.wqi} ควรต่ำกว่า WQI(mean)=${summary.wqiOfMeans} เพราะ sub-index เป็นเส้นหัก`);
});

// ── แหล่งที่มาของเกณฑ์ ───────────────────────────────────────────
test('เกณฑ์แยกที่มาระหว่าง MRC กับเกณฑ์ของโครงการอย่างถูกต้อง', () => {
  assert.equal(MRC_STANDARDS.pH.source, STANDARD_SOURCE.MRC);
  assert.equal(MRC_STANDARDS.dissolvedOxygen.source, STANDARD_SOURCE.MRC);
  assert.equal(MRC_STANDARDS.arsenic.source, STANDARD_SOURCE.MRC);
  assert.equal(MRC_STANDARDS.tss.source, STANDARD_SOURCE.PROJECT);
  assert.equal(MRC_STANDARDS.temperature.source, STANDARD_SOURCE.PROJECT);
  assert.equal(MRC_STANDARDS.ec.source, STANDARD_SOURCE.PROJECT);
});

test('ข้อความสรุปเกณฑ์ตรงกับค่าที่ใช้จริง และไม่อ้างเกณฑ์โครงการว่าเป็น MRC', () => {
  const text = standardsSummaryText();
  assert.ok(text.includes('≥6 และ ≤9'), 'pH ต้องเป็น 6.0–9.0 ไม่ใช่ 5.0–9.0');
  assert.ok(text.includes('>5 mg/L'), 'DO ต้องเป็น ≥5 ไม่ใช่ ≥6');
  // TSS / อุณหภูมิ / EC ต้องกำกับว่าเป็นเกณฑ์ของโครงการ
  for (const line of text.split('\n')) {
    if (/^- (TSS|อุณหภูมิ|EC):/.test(line)) {
      assert.ok(line.includes('เกณฑ์เฝ้าระวังของโครงการ'), `บรรทัดนี้ต้องระบุว่าเป็นเกณฑ์โครงการ: ${line}`);
    }
  }
});
