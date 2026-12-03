// POST /api/mobile-login — field app sign-in (privacy remediation).
//
// Body: { phone: string, pin: string }
// 200 → { success, token, user }   token = Firebase custom token; the app calls
//                                   signInWithCustomToken(auth, token)
// 401 → wrong phone/PIN (same message for both, so numbers cannot be probed)
// 423 → too many failures, locked for 15 minutes
//
// The custom token's uid is the users document id and carries a `role` claim,
// which firestore.rules.stage2 uses to scope reads and writes.
import { NextResponse } from 'next/server';
import { admin, adminDb } from '@/lib/firebase-admin';
import { rateLimit, tooManyRequests } from '@/lib/rate-limit';
import {
  normalizePhone, isValidPin, verifyPin, isLocked, afterFailure,
  isActiveMobileUser, publicProfile,
} from '@/lib/mobile-login';

const GENERIC_FAIL = 'เบอร์โทรศัพท์หรือรหัส PIN ไม่ถูกต้อง';

function fail(status, error) {
  return NextResponse.json({ success: false, error }, { status });
}

export async function POST(request) {
  const rl = rateLimit(request, { max: 10, windowMs: 60_000, key: 'mobile-login' });
  if (rl.limited) return tooManyRequests(rl);
  if (!adminDb) return fail(503, 'Server not configured');

  let body;
  try { body = await request.json(); } catch { return fail(400, 'Invalid JSON'); }
  const phone = normalizePhone(body?.phone);
  const pin = typeof body?.pin === 'string' ? body.pin.trim() : '';
  if (!phone || !isValidPin(pin)) return fail(401, GENERIC_FAIL);

  // The mobile app has always stored the number in `phone`; older web-created
  // profiles may use `phoneNumber`.
  let snap = await adminDb.collection('users').where('phone', '==', phone).limit(2).get();
  if (snap.empty) snap = await adminDb.collection('users').where('phoneNumber', '==', phone).limit(2).get();
  if (snap.size !== 1) return fail(401, GENERIC_FAIL);   // none, or ambiguous duplicate

  const userDoc = snap.docs[0];
  const user = userDoc.data();
  if (!isActiveMobileUser(user)) return fail(401, GENERIC_FAIL);

  const secretRef = adminDb.collection('authSecrets').doc(userDoc.id);
  const secretSnap = await secretRef.get();
  const secret = secretSnap.exists ? secretSnap.data() : null;
  if (!secret) return fail(401, GENERIC_FAIL);           // PIN not issued yet
  if (isLocked(secret)) return fail(423, 'ใส่ PIN ผิดหลายครั้ง กรุณาลองใหม่ใน 15 นาที');

  if (!verifyPin(pin, secret)) {
    await secretRef.set(afterFailure(secret), { merge: true });
    return fail(401, GENERIC_FAIL);
  }

  await secretRef.set({ failedCount: 0, lockedUntil: null }, { merge: true });
  await userDoc.ref.set({ lastLoginAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });

  const token = await admin.auth().createCustomToken(userDoc.id, { role: user.role });
  return NextResponse.json({ success: true, token, user: publicProfile(userDoc.id, user) });
}
