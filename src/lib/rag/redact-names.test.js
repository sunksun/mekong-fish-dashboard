import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRedactor } from './redact-names.js';

const people = [
  { name: 'สมชาย ใจดี', phone: '0812345678', fisherCode: 'F07', role: 'fisher' },
  { name: 'บุญมี  ทองคำ', fisherCode: 'F12', role: 'fisher' },
  { name: 'วิภา ศรีสุข', role: 'researcher' },
];
const redact = buildRedactor(people);

test('full names become codes', () => {
  assert.equal(redact('ผู้จับ: สมชาย ใจดี'), 'ผู้จับ: ชาวประมง F07');
  assert.equal(redact('นายบุญมี ทองคำ จับปลาบึก'), 'ชาวประมง F12 จับปลาบึก');
  assert.equal(redact('บันทึกโดย วิภา ศรีสุข'), 'บันทึกโดย ผู้วิจัย');
});

test('honorific + first name is redacted, bare first names are not', () => {
  assert.equal(redact('ลุงสมชาย จับได้ 3 ตัว'), 'ชาวประมง F07 จับได้ 3 ตัว');
  assert.equal(redact('ปลาทองคำ'), 'ปลาทองคำ');
  assert.equal(redact('สมชายฝั่ง'), 'สมชายฝั่ง');
});

test('phone numbers are removed', () => {
  assert.equal(redact('โทร 081-234-5678 หรือ +66812345678'), 'โทร [เบอร์โทร] หรือ [เบอร์โทร]');
});

test('non-strings pass through', () => {
  assert.equal(redact(undefined), undefined);
  assert.equal(redact(''), '');
});
