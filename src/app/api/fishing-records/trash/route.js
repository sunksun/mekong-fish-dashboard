import { ensureFirebaseReady } from '@/lib/firebase-ready';
import { NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import { requireAdminOrResearcher } from '@/lib/api-auth';
import { FISHING_RECORD_TRASH } from '@/lib/fishing-record-lifecycle';
import { rateLimit, tooManyRequests, RATE_LIMITS } from '@/lib/rate-limit';

export async function GET(request) {
  await ensureFirebaseReady();
  const rl = rateLimit(request, { ...RATE_LIMITS.AUTHENTICATED, key: 'fishing-record-trash' });
  if (rl.limited) return tooManyRequests(rl);
  const auth = await requireAdminOrResearcher(request);
  if (auth instanceof NextResponse) return auth;
  if (!adminDb) return NextResponse.json({ success: false, error: 'Server not configured' }, { status: 500 });
  try {
    const cursor = new URL(request.url).searchParams.get('cursor');
    let query = adminDb.collection(FISHING_RECORD_TRASH).orderBy('deletedAt', 'desc');
    if (cursor) {
      if (cursor.includes('/')) return NextResponse.json({ success: false, error: 'Invalid cursor' }, { status: 400 });
      const last = await adminDb.collection(FISHING_RECORD_TRASH).doc(cursor).get();
      if (!last.exists) return NextResponse.json({ success: false, error: 'รายการเปลี่ยนแปลง กรุณาเปิดถังขยะใหม่' }, { status: 409 });
      query = query.startAfter(last);
    }
    const snapshot = await query.limit(51).get();
    const docs = snapshot.docs.slice(0, 50);
    const ids = [...new Set(docs.map(doc => doc.data().record?.userId).filter(id => typeof id === 'string' && id && !id.includes('/')))];
    const users = ids.length ? await adminDb.getAll(...ids.map(id => adminDb.collection('users').doc(id))) : [];
    const names = new Map(users.filter(doc => doc.exists).map(doc => [doc.id, doc.data().name || 'ไม่ระบุชื่อ']));
    const data = docs.map(doc => {
      const archived = doc.data();
      const record = archived.record || {};
      return { id: doc.id, fisherName: names.get(record.userId) || record.fisherInfo?.name || '',
        deletedAt: archived.deletedAt?.toDate?.()?.toISOString() || null,
        catchDate: (record.date || record.catchDate)?.toDate?.()?.toISOString() || record.date || record.catchDate || null,
        spotName: record.location?.spotName || '', totalWeight: record.totalWeight || 0 };
    });
    return NextResponse.json({ success: true, data, nextCursor: snapshot.docs.length > 50 ? docs.at(-1).id : null }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    console.error('Trash list failed', error);
    return NextResponse.json({ success: false, error: 'โหลดถังขยะไม่สำเร็จ' }, { status: 500 });
  }
}
