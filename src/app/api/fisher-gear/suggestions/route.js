import { ensureFirebaseReady } from '@/lib/firebase-ready';
import { NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import { requireAdminOrResearcher } from '@/lib/api-auth';
import { rateLimit, tooManyRequests, RATE_LIMITS } from '@/lib/rate-limit';
import { extractGearSuggestions, configKey } from '@/lib/fisher-gear-schema';

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/fisher-gear/suggestions?fisherId=<users doc id>
//
// แนะนำเครื่องมือจากประวัติ: group fishingRecords where userId == fisherId
// → คืน config เครื่องมือที่ไม่ซ้ำ (จาก record.fishingGear ชื่อดิบ) พร้อมนับครั้งที่ใช้
// และ flag ว่ามีใน fisherGear แล้วหรือยัง (alreadyAdded) เพื่อไม่ให้ staff นำเข้าซ้ำ
//
// Aggregation ทำฝั่ง server ทั้งหมด — คืนเฉพาะ config เครื่องมือ ไม่มี PII
// (ไม่ส่ง userId/recordedBy/พิกัด ลง browser เหมือน summary endpoint)
// ─────────────────────────────────────────────────────────────────────────────

export async function GET(request) {
  await ensureFirebaseReady();
  const rl = rateLimit(request, { ...RATE_LIMITS.ADMIN, key: 'fisher-gear-suggest' });
  if (rl.limited) return tooManyRequests(rl);

  const auth = await requireAdminOrResearcher(request);
  if (auth instanceof NextResponse) return auth;

  if (!adminDb) {
    return NextResponse.json({ success: false, error: 'Server not configured for database access' }, { status: 500 });
  }

  try {
    const { searchParams } = new URL(request.url);
    const fisherId = String(searchParams.get('fisherId') || '').trim();
    if (!fisherId) {
      return NextResponse.json({ success: false, error: 'ต้องระบุ fisherId' }, { status: 400 });
    }

    // บันทึกของชาวประมงคนนี้ + เครื่องมือที่มีใน fisherGear แล้ว (สำหรับ dedup)
    const [recordsSnap, gearSnap] = await Promise.all([
      adminDb.collection('fishingRecords').where('userId', '==', fisherId).get(),
      adminDb.collection('fisherGear').where('fisherId', '==', fisherId).get(),
    ]);

    // คีย์ config ที่มีอยู่แล้ว (active เท่านั้น — ถ้าถูก soft-delete ให้แนะนำใหม่ได้)
    const existingKeys = new Set(
      gearSnap.docs
        .map((d) => d.data())
        .filter((d) => d.active !== false)
        .map((d) => configKey(d.gearName, d.details || {}))
    );

    const records = recordsSnap.docs.map((d) => ({ fishingGear: d.data().fishingGear }));
    const suggestions = extractGearSuggestions(records, existingKeys);

    return NextResponse.json({
      success: true,
      data: suggestions,
      meta: { recordsScanned: recordsSnap.size, suggestionCount: suggestions.length },
    });
  } catch (error) {
    console.error('Error building fisher-gear suggestions:', error);
    return NextResponse.json({ success: false, error: 'ไม่สามารถวิเคราะห์ประวัติเครื่องมือได้', message: error.message }, { status: 500 });
  }
}
