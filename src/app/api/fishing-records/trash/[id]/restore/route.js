import { ensureFirebaseReady } from '@/lib/firebase-ready';
import { NextResponse } from 'next/server';
import { adminDb, admin } from '@/lib/firebase-admin';
import { requireAdminOrResearcher } from '@/lib/api-auth';
import { restoreFishingRecord } from '@/lib/fishing-record-lifecycle';
import { rateLimit, tooManyRequests, RATE_LIMITS } from '@/lib/rate-limit';

export async function POST(request, { params }) {
  await ensureFirebaseReady();
  const rl = rateLimit(request, { ...RATE_LIMITS.AUTHENTICATED, key: 'fishing-record-restore' });
  if (rl.limited) return tooManyRequests(rl);
  const auth = await requireAdminOrResearcher(request);
  if (auth instanceof NextResponse) return auth;
  if (!adminDb) return NextResponse.json({ success: false, error: 'Server not configured' }, { status: 500 });
  try {
    const { id } = await params;
    await restoreFishingRecord(adminDb, admin.firestore.Timestamp, id);
    return NextResponse.json({ success: true, id, message: 'กู้คืนรายการและรูปภาพแล้ว' });
  } catch (error) {
    console.error('Restore failed', error);
    return NextResponse.json({ success: false, error: error.statusCode ? error.message : 'กู้คืนรายการไม่สำเร็จ' }, { status: error.statusCode || 500 });
  }
}
