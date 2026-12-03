import { ensureFirebaseReady } from '@/lib/firebase-ready';
import { NextResponse } from 'next/server';
import { db } from '@/lib/firebase';
import {
  doc,
  getDoc
} from 'firebase/firestore';
import { rateLimit, tooManyRequests, RATE_LIMITS } from '@/lib/rate-limit';
import { requireAuth, ROLES } from '@/lib/api-auth';

// GET - Get single user
export async function GET(request, { params }) {
  await ensureFirebaseReady();
  const rl = rateLimit(request, { ...RATE_LIMITS.AUTHENTICATED, key: 'user-get' });
  if (rl.limited) return tooManyRequests(rl);
  // Privacy remediation: user documents hold names and phone numbers, so only
  // staff or the person themselves may read one (previously unauthenticated).
  const auth = await requireAuth(request);
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  if (auth.uid !== id && ![ROLES.ADMIN, ROLES.RESEARCHER].includes(auth.role)) {
    return NextResponse.json({ success: false, error: 'Insufficient permissions' }, { status: 403 });
  }
  try {
    const userDoc = await getDoc(doc(db, 'users', id));

    if (!userDoc.exists()) {
      return NextResponse.json(
        {
          success: false,
          error: 'User not found'
        },
        { status: 404 }
      );
    }

    const user = {
      id: userDoc.id,
      ...userDoc.data(),
      createdAt: userDoc.data().createdAt?.toDate?.()?.toISOString() || userDoc.data().createdAt,
      lastLogin: userDoc.data().lastLogin?.toDate?.()?.toISOString() || userDoc.data().lastLogin
    };

    return NextResponse.json({
      success: true,
      user: user
    });
  } catch (error) {
    console.error('Error fetching user:', error);
    return NextResponse.json(
      {
        success: false,
        error: 'Failed to fetch user',
        message: error.message
      },
      { status: 500 }
    );
  }
}
