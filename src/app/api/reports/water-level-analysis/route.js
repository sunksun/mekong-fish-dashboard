import { ensureFirebaseReady } from '@/lib/firebase-ready';
import { NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import { rateLimit, tooManyRequests, RATE_LIMITS } from '@/lib/rate-limit';
import { withCors, corsPreflightResponse } from '@/lib/cors';
import { requireAuth } from '@/lib/api-auth';
import { buildWaterLevelAnalysis } from '@/lib/research-report-helpers';

export async function OPTIONS() { return corsPreflightResponse(); }

export async function GET(request) {
  await ensureFirebaseReady();
  const rl = rateLimit(request, { ...RATE_LIMITS.AUTHENTICATED, key: 'water-level-analysis' });
  if (rl.limited) return tooManyRequests(rl);
  const auth = await requireAuth(request);
  if (auth instanceof NextResponse) return auth;
  try {
    if (!adminDb) throw new Error('Server not configured for data access');
    const snap = await adminDb.collection('waterLevels').get();
    const rows = snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    const result = buildWaterLevelAnalysis(rows, 'เชียงคาน');
    return withCors(NextResponse.json({ success: true, generatedAt: new Date().toISOString(), ...result }));
  } catch (error) {
    console.error('water-level-analysis error:', error);
    return withCors(NextResponse.json({ success: false, error: 'โหลดการวิเคราะห์ระดับน้ำไม่สำเร็จ' }, { status: 500 }));
  }
}
