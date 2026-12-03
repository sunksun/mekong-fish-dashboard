import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizePhone, isValidPin, hashPin, verifyPin, isLocked, afterFailure,
  isActiveMobileUser, publicProfile, MAX_FAILED_ATTEMPTS,
} from './mobile-login.js';

test('normalizePhone handles Thai formats', () => {
  assert.equal(normalizePhone('081-234-5678'), '0812345678');
  assert.equal(normalizePhone('+66812345678'), '0812345678');
  assert.equal(normalizePhone('66812345678'), '0812345678');
  assert.equal(normalizePhone('812345678'), '0812345678');
  assert.equal(normalizePhone('12'), null);
  assert.equal(normalizePhone(undefined), null);
});

test('PIN hashing round-trips and rejects wrong PINs', () => {
  const secret = hashPin('4826');
  assert.ok(verifyPin('4826', secret));
  assert.ok(!verifyPin('4827', secret));
  assert.ok(!verifyPin('48', secret));
  assert.ok(!verifyPin('4826', {}));
  assert.throws(() => hashPin('12ab'));
  assert.ok(isValidPin('123456') && !isValidPin('1234567'));
});

test('lockout after repeated failures', () => {
  let s = {};
  for (let i = 1; i < MAX_FAILED_ATTEMPTS; i++) {
    s = afterFailure(s, 1000);
    assert.equal(s.failedCount, i);
    assert.ok(!isLocked(s, 1000));
  }
  s = afterFailure(s, 1000);
  assert.ok(isLocked(s, 1001));
  assert.ok(!isLocked(s, 1000 + 16 * 60 * 1000));
});

test('only active fishers and researchers may use mobile login', () => {
  assert.ok(isActiveMobileUser({ role: 'fisher' }));
  assert.ok(isActiveMobileUser({ role: 'researcher', isActive: true }));
  assert.ok(!isActiveMobileUser({ role: 'fisher', status: 'inactive' }));
  assert.ok(!isActiveMobileUser({ role: 'admin' }));
  assert.ok(!isActiveMobileUser({ role: 'member' }));
});

test('publicProfile never includes the phone number', () => {
  const p = publicProfile('u1', { name: 'A', role: 'fisher', phone: '0812345678', fisherCode: 'F03' });
  assert.equal(p.phone, undefined);
  assert.equal(p.fisherCode, 'F03');
});
