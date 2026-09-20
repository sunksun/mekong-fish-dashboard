import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALPHA, correlationLabel, correlationSignificance, formatPValue, holmBonferroni, pearsonPValue,
} from './correlation-stats.js';

test('pearsonPValue: ข้อมูลน้อยกว่า 3 คู่คำนวณไม่ได้', () => {
  assert.equal(pearsonPValue(0.9, 2), null);
  assert.equal(pearsonPValue(0.9, 1), null);
  assert.equal(pearsonPValue(null, 10), null);
});

test('pearsonPValue: r = 0 ให้ p = 1', () => {
  assert.equal(pearsonPValue(0, 12), 1);
});

test('pearsonPValue: ที่ n = 3 ค่า r = 0.85 ยังไม่มีนัยสำคัญ', () => {
  // นี่คือบั๊กเดิม: |r| = 0.85 เคยขึ้นป้าย "แข็งแกร่งมาก" ทั้งที่ p สูงมาก
  const p = pearsonPValue(0.85, 3);
  assert.ok(p > 0.05, `คาดว่า p > 0.05 แต่ได้ ${p}`);
});

test('pearsonPValue: ที่ n = 3 ต้องเกือบ 1.0 จึงจะมีนัยสำคัญ', () => {
  assert.ok(pearsonPValue(0.999, 3) < 0.05);
  assert.ok(pearsonPValue(0.99, 3) > 0.05);
});

test('pearsonPValue: n ใหญ่ทำให้ r เท่าเดิมมีนัยสำคัญ', () => {
  assert.ok(pearsonPValue(0.6, 5) > 0.05);
  assert.ok(pearsonPValue(0.6, 30) < 0.05);
});

test('correlationSignificance: คืน df = n - 2', () => {
  const sig = correlationSignificance(0.8, 12);
  assert.equal(sig.df, 10);
  assert.equal(sig.n, 12);
  assert.equal(sig.alpha, ALPHA);
});

test('correlationLabel: ไม่ติดป้ายความแรงเมื่อยังไม่มีนัยสำคัญ', () => {
  const weak = correlationLabel(0.85, 4);
  assert.equal(weak.significant, false);
  assert.equal(weak.label, 'ยังไม่มีนัยสำคัญ');

  const strong = correlationLabel(0.85, 30);
  assert.equal(strong.significant, true);
  assert.ok(strong.label.includes('แรง'));
});

test('correlationLabel: r ติดลบได้ป้ายทิศทางลบ', () => {
  const negative = correlationLabel(-0.85, 30);
  assert.ok(negative.label.includes('ลบ'));
});

test('holmBonferroni: ค่า p เล็กที่สุดคูณด้วยจำนวนการทดสอบ', () => {
  const adjusted = holmBonferroni([0.01, 0.02, 0.03]);
  assert.ok(Math.abs(adjusted[0] - 0.03) < 1e-9);  // 0.01 * 3
  assert.ok(Math.abs(adjusted[1] - 0.04) < 1e-9);  // 0.02 * 2
  assert.ok(Math.abs(adjusted[2] - 0.04) < 1e-9);  // บังคับไม่ให้ลดลง
});

test('holmBonferroni: ค่าไม่เกิน 1 และรักษาตำแหน่งเดิม', () => {
  const adjusted = holmBonferroni([0.5, null, 0.9]);
  assert.ok(adjusted[0] <= 1);
  assert.equal(adjusted[1], null);
  assert.ok(adjusted[2] <= 1);
});

test('holmBonferroni: ทำให้ผลที่เพิ่งผ่านเส้นหลุดนัยสำคัญ', () => {
  // p = 0.04 เดี่ยว ๆ ผ่าน แต่เมื่อทดสอบพร้อมกัน 12 คู่ต้องไม่ผ่าน
  const adjusted = holmBonferroni(Array(12).fill(0.04));
  assert.ok(adjusted[0] > 0.05);
});

test('formatPValue: รูปแบบที่อ่านได้', () => {
  assert.equal(formatPValue(null), '-');
  assert.equal(formatPValue(0.0001), 'p < 0.001');
  assert.equal(formatPValue(0.0432), 'p = 0.043');
});
