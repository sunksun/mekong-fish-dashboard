import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SIMPSON_FORM,
  SIMPSON_FORM_LABEL,
  isCountData,
  shannonWiener,
  simpsonD,
  simpsonFormUsed,
  speciesRichness,
} from './biodiversity-helpers.js';

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) < tol, `${a} != ${b}`);

test('Shannon uses natural log so Pielou can divide by ln S', () => {
  // สองชนิดเท่ากัน → H′ = ln 2
  close(shannonWiener([50, 50]), Math.log(2));
  // ชนิดเดียว → 0
  close(shannonWiener([17]), 0);
  close(shannonWiener([]), 0);
  close(shannonWiener([0, 0]), 0);
});

test('species with zero count do not distort Shannon', () => {
  close(shannonWiener([50, 50, 0]), Math.log(2));
});

test('count data is recognised, continuous mass is not', () => {
  assert.equal(isCountData([10, 5, 1]), true);
  assert.equal(isCountData([10, 5, 0.1]), false, 'จำนวนที่มีทศนิยมไม่ใช่จำนวนนับ');
  assert.equal(isCountData([2.4, 1.2]), false, 'น้ำหนักเป็น กก. ไม่ใช่จำนวนนับ');
  assert.equal(isCountData([-1, 2]), false);
});

test('integer counts still use the documented unbiased formula', () => {
  assert.equal(simpsonFormUsed([10, 5, 1]), SIMPSON_FORM.UNBIASED);
  // 1 − Σn(n−1)/N(N−1) = 1 − (90+20+0)/(16·15)
  close(simpsonD([10, 5, 1]), 1 - 110 / 240);
});

// Regression 2026-09-19: โหมด "มวลชีวภาพ" ส่งน้ำหนักเป็นกิโลกรัมเข้าสูตร unbiased
// เทอม n(n−1) ติดลบเมื่อ n < 1 ทำให้ค่า Simpson หลุดช่วง [0,1] — ค่าเดิมคือ 3.9167
test('continuous mass no longer produces an impossible Simpson value', () => {
  const mass = [0.5, 0.4, 0.3];
  assert.equal(simpsonFormUsed(mass), SIMPSON_FORM.BIASED);
  const value = simpsonD(mass);
  assert.ok(value >= 0 && value < 1, `Simpson ต้องอยู่ใน [0,1) แต่ได้ ${value}`);
  close(value, 1 - ((0.5 / 1.2) ** 2 + (0.4 / 1.2) ** 2 + (0.3 / 1.2) ** 2));
});

test('every Simpson value stays inside [0,1) for any non-negative input', () => {
  const cases = [[0.5, 0.4, 0.3], [0.1, 0.1], [2.4, 1.2, 0.5], [0.05], [1000, 0.5], [10, 5, 0.1]];
  for (const counts of cases) {
    const value = simpsonD(counts);
    assert.ok(value >= 0 && value < 1, `${JSON.stringify(counts)} -> ${value}`);
  }
});

test('asking for the unbiased form on non-count data falls back rather than lying', () => {
  assert.equal(simpsonFormUsed([0.5, 0.4], SIMPSON_FORM.UNBIASED), SIMPSON_FORM.BIASED);
  assert.ok(simpsonD([0.5, 0.4], SIMPSON_FORM.UNBIASED) < 1);
});

test('the biased form can be requested explicitly even for integer counts', () => {
  assert.equal(simpsonFormUsed([10, 5, 1], SIMPSON_FORM.BIASED), SIMPSON_FORM.BIASED);
  close(simpsonD([10, 5, 1], SIMPSON_FORM.BIASED), 1 - ((10 / 16) ** 2 + (5 / 16) ** 2 + (1 / 16) ** 2));
});

test('degenerate inputs return 0 instead of NaN', () => {
  assert.equal(simpsonD([]), 0);
  assert.equal(simpsonD([0, 0]), 0);
  assert.equal(simpsonD([1]), 0, 'ตัวเดียว: สุ่มสองตัวไม่ได้');
  assert.equal(Number.isNaN(simpsonD([0.4])), false);
});

test('negative values are dropped rather than corrupting the total', () => {
  close(simpsonD([10, 5, -3]), simpsonD([10, 5]));
});

test('species richness counts distinct names', () => {
  assert.equal(speciesRichness({ 'ตะกาก': 5, 'น้ำฝาย': 2 }), 2);
  assert.equal(speciesRichness({}), 0);
});

// ── สูตร Simpson ต้องคงที่ทั้งชุดข้อมูล ───────────────────────────
test('เลือกสูตร Simpson ครั้งเดียวจากข้อมูลทั้งชุด ไม่ใช่แยกตามช่วงเวลา', () => {
  // บั๊กเดิม: เดือนที่มีจำนวนเต็มล้วนใช้ unbiased ส่วนเดือนที่มีทศนิยมใช้ Gini–Simpson
  // ทำให้เส้นกราฟเส้นเดียวมีค่าจากสองนิยาม เทียบกันไม่ได้
  const january = [10, 5, 5];        // จำนวนเต็มล้วน
  const february = [10.5, 5, 5];     // มีทศนิยม
  const all = [...january, ...february];

  // เมื่อประเมินแยกกัน สองเดือนจะได้คนละสูตร
  assert.equal(simpsonFormUsed(january), SIMPSON_FORM.UNBIASED);
  assert.equal(simpsonFormUsed(february), SIMPSON_FORM.BIASED);

  // เมื่อประเมินรวมทั้งชุด ต้องได้สูตรเดียว และต้องเป็น Gini–Simpson
  assert.equal(isCountData(all), false);

  // ค่าที่ได้จากสูตรเดียวกันต้องเทียบกันได้
  const a = simpsonD(january, SIMPSON_FORM.BIASED);
  const b = simpsonD(february, SIMPSON_FORM.BIASED);
  assert.ok(a >= 0 && a <= 1);
  assert.ok(b >= 0 && b <= 1);
});

test('สองสูตรให้ค่าต่างกันจริง จึงต้องรายงานว่าใช้สูตรใด', () => {
  const counts = [10, 5, 5];
  const unbiased = simpsonD(counts, SIMPSON_FORM.UNBIASED);
  const biased = simpsonD(counts, SIMPSON_FORM.BIASED);
  assert.notEqual(unbiased, biased);
  assert.ok(SIMPSON_FORM_LABEL[SIMPSON_FORM.UNBIASED].includes('unbiased'));
  assert.ok(SIMPSON_FORM_LABEL[SIMPSON_FORM.BIASED].includes('Gini'));
});
