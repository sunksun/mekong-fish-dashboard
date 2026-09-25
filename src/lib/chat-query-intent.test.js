import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COUNT_INTENT_RE,
  SPECIES_COUNT_INTENT_RE,
  DEFAULT_PERIOD_LABEL,
  detectYearRange,
  resolveAggregateScope,
} from './chat-query-intent.js';

// Regression: "แม่น้ำโขงมีปลากี่ชนิด" has no species name to extract, so it
// used to fall through to bare RAG retrieval and compete against ~300
// per-species chunks for a top-k slot — answering correctly only sometimes.
test('species-count phrasings are recognised distinctly from catch-count phrasings', () => {
  for (const q of [
    'แม่น้ำโขงมีปลากี่ชนิด',
    'ในแม่น้ำโขงมีปลาทั้งหมดกี่ชนิด',
    'จำนวนชนิดปลาในฐานข้อมูลมีเท่าไหร่',
    'มีปลากี่สายพันธุ์',
  ]) {
    assert.equal(SPECIES_COUNT_INTENT_RE.test(q), true, q);
  }
});

test('catch-count phrasings do not trigger the species-count intent', () => {
  for (const q of [
    'แค้วัวปีนี้จับได้กี่ตัว',
    'ปลาแค้วัวน้ำหนักรวมเท่าไหร่',
    'ตะเพียนขาวจับได้กี่ครั้ง',
  ]) {
    assert.equal(SPECIES_COUNT_INTENT_RE.test(q), false, q);
  }
});

test('species-count phrasings do not trigger the catch-count intent', () => {
  for (const q of ['แม่น้ำโขงมีปลากี่ชนิด', 'จำนวนชนิดปลามีเท่าไหร่']) {
    assert.equal(COUNT_INTENT_RE.test(q), false, q);
  }
});

test('count-intent phrases route the question to the structured aggregate', () => {
  for (const q of [
    'แค้วัวปีนี้จับได้กี่ตัว',
    'ปลาแค้วัวน้ำหนักรวมเท่าไหร่',
    'ตะเพียนขาวจับได้กี่ครั้ง',
    'ปลาน้ำฝายมีทั้งหมดกี่ตัว',
  ]) {
    assert.equal(COUNT_INTENT_RE.test(q), true, q);
  }
});

// Regression: these all asked for a total but fell through to top-k retrieval,
// where the prompt can only answer with "ตัวอย่างบางส่วน" instead of the real
// aggregate. Each phrasing here maps to one alternation in COUNT_INTENT_RE.
test('"เท่าไหร่" phrasings are recognised as counting questions', () => {
  for (const q of [
    'ปลาแค้วัวทั้งปีจับได้เท่าไหร่',
    'ปลาแค้วัวปีนี้ได้เท่าไร',
    'ปีนี้จับปลาได้ทั้งหมดเท่าไหร่',
    'น้ำฝายจับได้เท่าไหร่',
    'ตะเพียนขาวรวมเท่าไหร่',
    'ปลาจาดจับได้เท่าใด',
  ]) {
    assert.equal(COUNT_INTENT_RE.test(q), true, q);
  }
});

test('unit-counting phrasings are recognised too', () => {
  for (const q of [
    'ตะเพียนขาวรวมกี่กิโลกรัม',
    'ปลาเผาะจับได้กี่ กก.',
    'ปลาวีรวมกี่ตัว',
    'ยอดรวมของปลาตะกากคือเท่าไหร่',
  ]) {
    assert.equal(COUNT_INTENT_RE.test(q), true, q);
  }
});

test('non-counting questions do not trigger the aggregate path', () => {
  for (const q of [
    'ตะเพียนคืออะไร',
    'มีปลาหายากอะไรบ้าง',
    'ปลาอะไรจับได้บ่อยที่สุด',
    'ปลาแค้วัวหน้าตาเป็นยังไง',
    'ปลาอะไรอยู่ในสถานะใกล้สูญพันธุ์',
    'จับปลาที่ไหนดี',
  ]) {
    assert.equal(COUNT_INTENT_RE.test(q), false, q);
  }
});

test('detectYearRange reads ค.ศ., พ.ศ. and relative years', () => {
  assert.deepEqual(detectYearRange('จับได้กี่ตัวในปี 2026'), {
    minDate: '2026-01-01', maxDate: '2027-01-01', label: 'ปี ค.ศ. 2026',
  });
  assert.deepEqual(detectYearRange('จับได้กี่ตัวในปี 2569'), {
    minDate: '2026-01-01', maxDate: '2027-01-01', label: 'ปี พ.ศ. 2569',
  });
  assert.equal(detectYearRange('ปลาแค้วัวจับได้กี่ตัว'), null);
});

test('no year mentioned → aggregate over the full primary study window', () => {
  const scope = resolveAggregateScope('ปลาแค้วัวจับได้กี่ตัว');
  assert.equal(scope.inScope, true);
  assert.deepEqual(scope.range, { minDate: '2026-01-01', maxDate: '2027-01-01' });
  assert.equal(scope.periodLabel, DEFAULT_PERIOD_LABEL);
});

test('the study year itself stays in scope and keeps the user-facing label', () => {
  const scope = resolveAggregateScope('ปลาแค้วัวปี พ.ศ. 2569 จับได้กี่ตัว');
  assert.equal(scope.inScope, true);
  assert.deepEqual(scope.range, { minDate: '2026-01-01', maxDate: '2027-01-01' });
  assert.equal(scope.periodLabel, 'ปี พ.ศ. 2569');
});

// Regression: before 2026-09-18 these clamped to an empty range (minDate
// 2026-01-01, maxDate 2025-01-01), the aggregate returned 0, and the prompt
// presented that 0 as a verified total — the bot confidently answered "0 ตัว"
// for years that simply lie outside the research scope.
test('a past year outside the study window is reported as out of scope, not as zero', () => {
  const scope = resolveAggregateScope('ปลาแค้วัวปี 2567 จับได้กี่ตัว');
  assert.equal(scope.inScope, false);
  assert.equal(scope.range, null);
  assert.equal(scope.requestedLabel, 'ปี พ.ศ. 2567');
});

test('"ปีที่แล้ว" and "ปีก่อน" are out of scope too', () => {
  for (const q of ['ปีที่แล้วจับได้กี่ตัว', 'ปีก่อนจับได้กี่ตัว']) {
    assert.equal(resolveAggregateScope(q).inScope, false, q);
  }
});

test('a future year is out of scope as well', () => {
  const scope = resolveAggregateScope('ปี 2570 จะจับได้กี่ตัว');
  assert.equal(scope.inScope, false);
  assert.equal(scope.requestedLabel, 'ปี พ.ศ. 2570');
});
