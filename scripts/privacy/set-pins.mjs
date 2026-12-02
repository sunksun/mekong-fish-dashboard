// Issue login PINs for the field app (/api/mobile-login).
//
//   node --env-file=.env.local scripts/privacy/set-pins.mjs --phone 0812345678 --pin 4826
//   node --env-file=.env.local scripts/privacy/set-pins.mjs --all --out pins.csv          # dry-run
//   node --env-file=.env.local scripts/privacy/set-pins.mjs --all --out pins.csv --apply
//
// --all generates a random 4-digit PIN for every active fisher and researcher
// that has no PIN yet (add --reset to replace existing PINs) and writes
// name,phone,pin to --out so the field team can hand PINs over in person.
// The CSV contains secrets: keep it off GitHub and shared drives, print it,
// and delete it after distribution. Firestore stores only scrypt hashes
// (authSecrets/{uid}), which no client can read.
import { randomInt } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { initAdmin, admin, arg, flag } from './admin.mjs';
import { hashPin, normalizePhone, isValidPin, isActiveMobileUser } from '../../src/lib/mobile-login.js';

initAdmin();
const db = admin.firestore();
const APPLY = flag('apply');

async function setOne(uid, pin) {
  const { pinHash, pinSalt } = hashPin(pin);
  await db.collection('authSecrets').doc(uid).set({
    pinHash, pinSalt, failedCount: 0, lockedUntil: null,
    pinSetAt: admin.firestore.FieldValue.serverTimestamp(),
  });
}

if (arg('phone')) {
  const phone = normalizePhone(arg('phone'));
  const pin = arg('pin');
  if (!phone || !isValidPin(pin || '')) throw new Error('need --phone and a 4–6 digit --pin');
  const snap = await db.collection('users').where('phone', '==', phone).get();
  if (snap.size !== 1) throw new Error(`expected exactly one user with phone ${phone}, found ${snap.size}`);
  const u = snap.docs[0];
  if (!isActiveMobileUser(u.data())) throw new Error('user is not an active fisher/researcher');
  if (APPLY) { await setOne(u.id, pin); console.log(`PIN set for ${u.id}`); }
  else console.log(`[dry-run] would set PIN for ${u.id} (${u.data().name}) — add --apply`);
} else if (flag('all')) {
  const out = arg('out');
  if (!out) throw new Error('--all needs --out <file.csv>');
  const users = (await db.collection('users').where('role', 'in', ['fisher', 'researcher']).get()).docs
    .filter((d) => isActiveMobileUser(d.data()));
  const existing = new Set((await db.collection('authSecrets').get()).docs.map((d) => d.id));
  const rows = [['uid', 'role', 'name', 'phone', 'pin']];
  for (const u of users) {
    if (existing.has(u.id) && !flag('reset')) continue;
    const pin = String(randomInt(0, 10000)).padStart(4, '0');
    rows.push([u.id, u.data().role, u.data().name || '', u.data().phone || '', pin]);
    if (APPLY) await setOne(u.id, pin);
  }
  writeFileSync(out, rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n') + '\n');
  console.log(`${APPLY ? 'Set' : '[dry-run] would set'} ${rows.length - 1} PINs → ${out}`);
} else {
  console.log('usage: --phone <n> --pin <pin> [--apply]  |  --all --out pins.csv [--reset] [--apply]');
}
