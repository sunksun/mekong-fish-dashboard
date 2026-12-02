import { ensureFirebaseReady } from '@/lib/firebase-ready';
import { NextResponse } from 'next/server';
import { db } from '@/lib/firebase';
import {
  collection,
  getDocs,
  query,
  where
} from 'firebase/firestore';
import { rateLimit, tooManyRequests, RATE_LIMITS } from '@/lib/rate-limit';
import { withCors, corsPreflightResponse } from '@/lib/cors';
import { computeFishListTotals } from '@/lib/fish-value';
import { recordMatchesAnalyticsRange } from '@/lib/fishing-analytics';
import { intersectWithPrimaryStudyRange, normalizeResearchDataset, recordMatchesResearchDataset } from '@/lib/research-period';

export async function OPTIONS() {
  return corsPreflightResponse();
}

// GET - Fetch fishing records statistics (no limit, calculates from all records)
export async function GET(request) {
  await ensureFirebaseReady();
  const rl = rateLimit(request, { ...RATE_LIMITS.AUTHENTICATED, key: 'fishing-records-stats' });
  if (rl.limited) return tooManyRequests(rl);
  try {
    const { searchParams } = new URL(request.url);

    // Extract query parameters
    const requestedMinDate = searchParams.get('minDate');
    const userId = searchParams.get('userId') || null;
    const dataset = normalizeResearchDataset(searchParams.get('dataset') || 'primary');

    // Build Firestore query
    let constraints = [];

    // Filter by userId (optional)
    if (userId) {
      constraints.push(where('userId', '==', userId));
    }

    // Date filtering is applied after reading so catchDate/date/timestamp are all supported.
    // Boundaries are Bangkok calendar dates, with maxDate exclusive.
    const requestedMaxDate = searchParams.get('maxDate');
    const { minDate, maxDate } = intersectWithPrimaryStudyRange(requestedMinDate, requestedMaxDate);

    // Create query WITHOUT limit to get all records
    const recordsRef = collection(db, 'fishingRecords');
    const q = query(recordsRef, ...constraints);

    // Execute query
    const querySnapshot = await getDocs(q);

    // Calculate statistics
    let totalRecords = 0;
    let totalWeight = 0;
    let totalValue = 0;
    let verifiedCount = 0;
    let unverifiedCount = 0;

    querySnapshot.forEach((doc) => {
      const data = doc.data();
      if (!recordMatchesResearchDataset(data, dataset)) return;
      if (dataset === 'primary' && !recordMatchesAnalyticsRange(data, minDate, maxDate)) return;

      totalRecords++;

      // fishList is the source of truth used by Dashboard and record writes.
      const recordTotals = computeFishListTotals(data.fishList);
      totalWeight += recordTotals.totalWeight;
      totalValue += recordTotals.totalValue;

      // Count verified and unverified
      if (data.verified === true) {
        verifiedCount++;
      } else {
        unverifiedCount++;
      }
    });

    return withCors(NextResponse.json({
      success: true,
      stats: {
        totalRecords,
        totalWeight: isFinite(totalWeight) ? parseFloat(totalWeight.toFixed(2)) : 0,
        totalValue: isFinite(totalValue) ? parseFloat(totalValue.toFixed(2)) : 0,
        verifiedCount,
        unverifiedCount
      }
    }));

  } catch (error) {
    console.error('Error fetching fishing records stats:', error);
    return withCors(NextResponse.json(
      {
        success: false,
        error: 'Failed to fetch statistics',
        message: error.message
      },
      { status: 500 }
    ));
  }
}
