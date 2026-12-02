import { ensureFirebaseReady } from '@/lib/firebase-ready';
import { NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import { requireAdmin } from '@/lib/api-auth';
import { rateLimit, tooManyRequests, RATE_LIMITS } from '@/lib/rate-limit';

// GET - List MEMBER users (admin only)
// ส่ง field ผอมเฉพาะที่หน้า /members ใช้ — ไม่ leak field อื่นของ users collection
export async function GET(request) {
  await ensureFirebaseReady();
  const rl = rateLimit(request, { ...RATE_LIMITS.ADMIN, key: 'members-list' });
  if (rl.limited) return tooManyRequests(rl);

  const auth = await requireAdmin(request);
  if (auth instanceof NextResponse) return auth;

  if (!adminDb) {
    return NextResponse.json(
      { success: false, error: 'Server not configured for database access' },
      { status: 500 }
    );
  }

  try {
    // filter role=member ที่ query (ไม่มี orderBy จึงไม่ต้องมี composite index)
    const snapshot = await adminDb
      .collection('users')
      .where('role', '==', 'member')
      .get();

    const members = snapshot.docs.map((doc) => {
      const data = doc.data();
      return {
        id: doc.id,
        email: data.email || '',
        name: data.name || '',
        role: data.role || 'member',
        createdAt: data.createdAt?.toDate?.()?.toISOString() || data.createdAt || null,
        lastLogin: data.lastLogin?.toDate?.()?.toISOString() || data.lastLogin || null,
        // MEMBER เก่าไม่มี field → fallback 'active' (ไม่ backfill ข้อมูลจริง)
        accountStatus: data.accountStatus || 'active',
      };
    });

    return NextResponse.json({
      success: true,
      data: members,
    });
  } catch (error) {
    console.error('Error listing members:', error);
    return NextResponse.json(
      {
        success: false,
        error: 'Failed to list members',
        message: error.message,
      },
      { status: 500 }
    );
  }
}
