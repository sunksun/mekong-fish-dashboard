import { ensureFirebaseReady } from '@/lib/firebase-ready';
import { NextResponse } from 'next/server';
import { adminDb, admin } from '@/lib/firebase-admin';
import { requireAdminOrResearcher } from '@/lib/api-auth';
import { rateLimit, tooManyRequests, RATE_LIMITS } from '@/lib/rate-limit';
import { validateGear, buildGearLabel } from '@/lib/fisher-gear-schema';

// ─────────────────────────────────────────────────────────────────────────────
// /api/fisher-gear/[id]
// PATCH  { details }        → แก้สเปค + สร้าง label ใหม่ + updatedAt (gearName/fisherId ไม่เปลี่ยน)
// DELETE                    → soft-delete (active=false); ?hard=1 เพื่อลบจริง
// ─────────────────────────────────────────────────────────────────────────────

const Timestamp = admin.firestore.Timestamp;

export async function PATCH(request, { params }) {
  await ensureFirebaseReady();
  const rl = rateLimit(request, { ...RATE_LIMITS.ADMIN, key: 'fisher-gear-patch' });
  if (rl.limited) return tooManyRequests(rl);

  const auth = await requireAdminOrResearcher(request);
  if (auth instanceof NextResponse) return auth;

  if (!adminDb) {
    return NextResponse.json({ success: false, error: 'Server not configured for database access' }, { status: 500 });
  }

  try {
    const { id } = params;
    const body = await request.json();

    const ref = adminDb.collection('fisherGear').doc(id);
    const snap = await ref.get();
    if (!snap.exists) {
      return NextResponse.json({ success: false, error: 'ไม่พบเครื่องมือนี้' }, { status: 404 });
    }

    // gearName เดิมเป็นตัวกำหนด schema ของ details — ไม่อนุญาตให้เปลี่ยนชนิดตอนแก้
    const gearName = snap.data().gearName;
    const { ok, error, details } = validateGear(gearName, body.details);
    if (!ok) return NextResponse.json({ success: false, error }, { status: 400 });

    const label = buildGearLabel(gearName, details);
    await ref.update({
      details,
      label,
      updatedAt: Timestamp.now(),
      updatedBy: auth.email || auth.uid,
    });

    return NextResponse.json({ success: true, message: 'บันทึกการแก้ไขสำเร็จ', data: { id, gearName, details, label } });
  } catch (error) {
    console.error('Error updating fisher gear:', error);
    return NextResponse.json({ success: false, error: 'ไม่สามารถแก้ไขเครื่องมือได้', message: error.message }, { status: 500 });
  }
}

export async function DELETE(request, { params }) {
  await ensureFirebaseReady();
  const rl = rateLimit(request, { ...RATE_LIMITS.ADMIN, key: 'fisher-gear-delete' });
  if (rl.limited) return tooManyRequests(rl);

  const auth = await requireAdminOrResearcher(request);
  if (auth instanceof NextResponse) return auth;

  if (!adminDb) {
    return NextResponse.json({ success: false, error: 'Server not configured for database access' }, { status: 500 });
  }

  try {
    const { id } = params;
    const { searchParams } = new URL(request.url);
    const hard = searchParams.get('hard') === '1';

    const ref = adminDb.collection('fisherGear').doc(id);
    const snap = await ref.get();
    if (!snap.exists) {
      return NextResponse.json({ success: false, error: 'ไม่พบเครื่องมือนี้' }, { status: 404 });
    }

    if (hard) {
      await ref.delete();
      return NextResponse.json({ success: true, message: 'ลบเครื่องมือถาวรแล้ว' });
    }
    // soft delete — ซ่อนจากแอป แต่คงประวัติไว้
    await ref.update({ active: false, updatedAt: Timestamp.now(), updatedBy: auth.email || auth.uid });
    return NextResponse.json({ success: true, message: 'ลบเครื่องมือแล้ว' });
  } catch (error) {
    console.error('Error deleting fisher gear:', error);
    return NextResponse.json({ success: false, error: 'ไม่สามารถลบเครื่องมือได้', message: error.message }, { status: 500 });
  }
}
