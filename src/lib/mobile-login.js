// Pure logic for /api/mobile-login (no Next.js / Firebase imports → unit-testable).
//
// Field app login = registered phone number + 4–6 digit PIN. The phone number
// alone is not a secret, so it can no longer be the credential (privacy
// remediation, Paper 1 §4.4). PINs are stored only as scrypt hashes in the
// server-only collection authSecrets/{uid}.
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export const MOBILE_ROLES = ['fisher', 'researcher'];
export const MAX_FAILED_ATTEMPTS = 5;
export const LOCKOUT_MS = 15 * 60 * 1000;
const SCRYPT_KEYLEN = 32;

export function normalizePhone(raw) {
  if (typeof raw !== 'string' && typeof raw !== 'number') return null;
  let p = String(raw).replace(/[\s\-().]/g, '');
  if (p.startsWith('+66')) p = '0' + p.slice(3);
  if (/^66\d{9}$/.test(p)) p = '0' + p.slice(2);
  if (!p.startsWith('0')) p = '0' + p;
  return /^0\d{8,9}$/.test(p) ? p : null;
}

export function isValidPin(pin) {
  return typeof pin === 'string' && /^\d{4,6}$/.test(pin);
}

export function hashPin(pin, salt = randomBytes(16).toString('hex')) {
  if (!isValidPin(pin)) throw new Error('PIN must be 4–6 digits');
  const hash = scryptSync(pin, salt, SCRYPT_KEYLEN).toString('hex');
  return { pinHash: hash, pinSalt: salt };
}

export function verifyPin(pin, secret) {
  if (!isValidPin(pin) || !secret?.pinHash || !secret?.pinSalt) return false;
  const expected = Buffer.from(secret.pinHash, 'hex');
  const actual = scryptSync(pin, secret.pinSalt, SCRYPT_KEYLEN);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export function isLocked(secret, now = Date.now()) {
  return Boolean(secret?.lockedUntil && secret.lockedUntil > now);
}

// State update after a failed attempt.
export function afterFailure(secret, now = Date.now()) {
  const failed = (secret?.failedCount || 0) + 1;
  return failed >= MAX_FAILED_ATTEMPTS
    ? { failedCount: 0, lockedUntil: now + LOCKOUT_MS }
    : { failedCount: failed, lockedUntil: null };
}

export function isActiveMobileUser(user) {
  if (!user || !MOBILE_ROLES.includes(user.role)) return false;
  if (user.status === 'inactive' || user.isActive === false) return false;
  return true;
}

// Profile returned to the app after login: the person's own data only.
export function publicProfile(id, user) {
  return {
    id,
    name: user.name || '',
    role: user.role,
    fisherCode: user.fisherCode || null,
    village: user.village || '',
    district: user.district || '',
    province: user.province || '',
  };
}
