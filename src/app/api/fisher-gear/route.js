import { ensureFirebaseReady } from '@/lib/firebase-ready';
import { NextResponse } from 'next/server';
import { adminDb, admin } from '@/lib/firebase-admin';
import { requireAdminOrResearcher } from '@/lib/api-auth';
import { rateLimit, tooManyRequests, RATE_LIMITS } from '@/lib/rate-limit';
import { GEAR_NAMES, validateGear, buildGearLabel } from '@/lib/fisher-gear-schema';

// ─────────────────────────────────────────────────────────────────────────────
// /api/fisher-gear  — ทะเบียนเครื่องมือประจำตัวชาวประมง (collection `fisherGear`)
// GET  ?fisherId=<users doc id>  → รายการเครื่องมือของชาวประมงคนนั้น (active เท่านั้น เว้นแต่ includeInactive=1)
// POST { fisherId, gearName, details }  → สร้างเครื่องมือ 1 ชิ้น
//
// แอปมือถือ tracking-fish อ่าน collection นี้ไปแสดงเป็น radio ตอนบันทึกการจับปลา
// ข้อบังคับ: fisherId = users/{id} (role=fisher) เป๊ะ, gearName = 1 ใน 15 ค่า
// ─────────────────────────────────────────────────────────────────────────────

const Timestamp = admin.firestore.Timestamp;

function serializeTs(v) {
  return v?.toDate?.()?.toISOString?.() || v || null;
}

export async function GET(request) {
  await ensureFirebaseReady();
  const rl = rateLimit(request, { ...RATE_LIMITS.ADMIN, key: 'fisher-gear-list' });
  if (rl.limited) return tooManyRequests(rl);

  const auth = await requireAdminOrResearcher(request);
  if (auth instanceof NextResponse) return auth;

  if (!adminDb) {
    return NextResponse.json({ success: false, error: 'Server not configured for database access' }, { status: 500 });
  }

  try {
    const { searchParams } = new URL(request.url);
    const fisherId = String(searchParams.get('fisherId') || '').trim();
    const includeInactive = searchParams.get('includeInactive') === '1';
    if (!fisherId) {
      return NextResponse.json({ success: false, error: 'ต้องระบุ fisherId' }, { status: 400 });
    }

    // query where fisherId == X — ไม่ใส่ orderBy เพื่อเลี่ยง composite index; เรียงฝั่ง JS
    const snapshot = await adminDb.collection('fisherGear').where('fisherId', '==', fisherId).get();
    const data = snapshot.docs
      .map((doc) => {
        const d = doc.data();
        return {
          id: doc.id,
          fisherId: d.fisherId,
          gearName: d.gearName,
          details: d.details || {},
          label: d.label || '',
          active: d.active !== false,
          createdAt: serializeTs(d.createdAt),
          updatedAt: serializeTs(d.updatedAt),
        };
      })
      .filter((g) => includeInactive || g.active)
      .sort((a, b) => a.gearName.localeCompare(b.gearName, 'th') || (a.createdAt || '').localeCompare(b.createdAt || ''));

    return NextResponse.json({ success: true, data });
  } catch (error) {
    console.error('Error listing fisher gear:', error);
    return NextResponse.json({ success: false, error: 'ไม่สามารถโหลดรายการเครื่องมือได้', message: error.message }, { status: 500 });
  }
}

export async function POST(request) {
  await ensureFirebaseReady();
  const rl = rateLimit(request, { ...RATE_LIMITS.ADMIN, key: 'fisher-gear-post' });
  if (rl.limited) return tooManyRequests(rl);

  const auth = await requireAdminOrResearcher(request);
  if (auth instanceof NextResponse) return auth;

  if (!adminDb) {
    return NextResponse.json({ success: false, error: 'Server not configured for database access' }, { status: 500 });
  }

  try {
    const body = await request.json();
    const fisherId = String(body.fisherId || '').trim();
    const gearName = String(body.gearName || '').trim();

    if (!fisherId) {
      return NextResponse.json({ success: false, error: 'ต้องระบุชาวประมง (fisherId)' }, { status: 400 });
    }
    if (!GEAR_NAMES.includes(gearName)) {
      return NextResponse.json({ success: false, error: 'ชนิดเครื่องมือไม่ถูกต้อง' }, { status: 400 });
    }

    // ยืนยันว่า fisherId เป็น users doc ที่ role == fisher จริง (กันข้อมูลกำพร้าในแอป)
    const userSnap = await adminDb.collection('users').doc(fisherId).get();
    if (!userSnap.exists || userSnap.data()?.role !== 'fisher') {
      return NextResponse.json({ success: false, error: 'ไม่พบชาวประมง หรือ user นี้ไม่ใช่ role fisher' }, { status: 400 });
    }

    const { ok, error, details } = validateGear(gearName, body.details);
    if (!ok) return NextResponse.json({ success: false, error }, { status: 400 });

    const label = buildGearLabel(gearName, details);
    const now = Timestamp.now();
    const ref = await adminDb.collection('fisherGear').add({
      fisherId,
      gearName,
      details,
      label,
      active: true,
      createdAt: now,
      updatedAt: now,
      createdBy: auth.email || auth.uid,
    });

    return NextResponse.json({ success: true, message: 'เพิ่มเครื่องมือสำเร็จ', data: { id: ref.id, fisherId, gearName, details, label, active: true } });
  } catch (error) {
    console.error('Error creating fisher gear:', error);
    return NextResponse.json({ success: false, error: 'ไม่สามารถเพิ่มเครื่องมือได้', message: error.message }, { status: 500 });
  }
}
