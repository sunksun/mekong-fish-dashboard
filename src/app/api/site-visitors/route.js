import { ensureFirebaseReady } from '@/lib/firebase-ready';
import { NextResponse } from 'next/server';
import { db } from '@/lib/firebase';
import { doc, getDoc } from 'firebase/firestore';
import { admin, adminDb } from '@/lib/firebase-admin';
import { rateLimit, tooManyRequests, RATE_LIMITS } from '@/lib/rate-limit';
import { withCors, corsPreflightResponse } from '@/lib/cors';
import {
  VISITOR_COOKIE_NAME,
  hashVisitorId,
  isValidVisitorId,
  resolveVisitorId,
  visitorCookieOptions,
} from '@/lib/visitor-tracking';

export async function OPTIONS() {
  return corsPreflightResponse('*', ['GET', 'POST', 'OPTIONS']);
}

const VISITOR_STATS_DOC = 'stats';
const VISITORS_COLLECTION = 'siteVisitors';
const VISITOR_KEYS_COLLECTION = 'siteVisitorKeys';

// GET - ดึงจำนวนผู้เข้าชมทั้งหมด
export async function GET(request) {
  await ensureFirebaseReady();
  const rl = rateLimit(request, { ...RATE_LIMITS.PUBLIC, key: 'site-visitors-get' });
  if (rl.limited) return tooManyRequests(rl);
  try {
    const docRef = doc(db, VISITORS_COLLECTION, VISITOR_STATS_DOC);
    const docSnap = await getDoc(docRef);

    if (docSnap.exists()) {
      const data = docSnap.data();
      return withCors(NextResponse.json({
        totalVisitors: data.totalUniqueVisitors || 0,
        lastUpdated: data.uniqueVisitorsUpdatedAt?.toDate?.() || null
      }));
    } else {
      return withCors(NextResponse.json({
        totalVisitors: 0,
        lastUpdated: null
      }));
    }
  } catch (error) {
    console.error('Error fetching visitor stats:', error);
    return withCors(NextResponse.json(
      { error: 'Failed to fetch visitor stats' },
      { status: 500 }
    ));
  }
}

// POST - เพิ่มจำนวนผู้เข้าชม
export async function POST(request) {
  await ensureFirebaseReady();
  const rl = rateLimit(request, { ...RATE_LIMITS.PUBLIC, key: 'site-visitors-post' });
  if (rl.limited) return tooManyRequests(rl);
  try {
    if (!adminDb) {
      return withCors(NextResponse.json(
        { error: 'Visitor tracking is temporarily unavailable' },
        { status: 503 }
      ));
    }

    const cookieValue = request.cookies.get(VISITOR_COOKIE_NAME)?.value;
    const visitorId = resolveVisitorId(cookieValue);
    const shouldSetCookie = !isValidVisitorId(cookieValue);
    const visitorKey = hashVisitorId(visitorId);
    const statsRef = adminDb.collection(VISITORS_COLLECTION).doc(VISITOR_STATS_DOC);
    const markerRef = adminDb.collection(VISITOR_KEYS_COLLECTION).doc(visitorKey);

    const result = await adminDb.runTransaction(async transaction => {
      const [markerSnap, statsSnap] = await Promise.all([
        transaction.get(markerRef),
        transaction.get(statsRef),
      ]);
      const previousTotal = statsSnap.exists
        ? Number(statsSnap.data()?.totalUniqueVisitors) || 0
        : 0;

      if (markerSnap.exists) {
        return {
          counted: false,
          totalVisitors: previousTotal,
          lastUpdated: statsSnap.data()?.uniqueVisitorsUpdatedAt?.toDate?.() || null,
        };
      }

      const totalVisitors = previousTotal + 1;
      const serverTimestamp = admin.firestore.FieldValue.serverTimestamp();
      transaction.create(markerRef, { firstSeenAt: serverTimestamp });
      transaction.set(statsRef, {
        totalUniqueVisitors: totalVisitors,
        uniqueVisitorsUpdatedAt: serverTimestamp,
      }, { merge: true });

      return { counted: true, totalVisitors, lastUpdated: new Date() };
    });

    const response = withCors(NextResponse.json(result));
    if (shouldSetCookie) {
      response.cookies.set(VISITOR_COOKIE_NAME, visitorId, visitorCookieOptions());
    }
    return response;
  } catch (error) {
    console.error('Error incrementing visitor count:', error);
    return withCors(NextResponse.json(
      { error: 'Failed to increment visitor count' },
      { status: 500 }
    ));
  }
}
