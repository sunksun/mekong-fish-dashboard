import { ensureFirebaseReady } from '@/lib/firebase-ready';
import { NextResponse } from 'next/server';
import { db } from '@/lib/firebase';
import { collection, getDocs } from 'firebase/firestore';
import { rateLimit, tooManyRequests, RATE_LIMITS } from '@/lib/rate-limit';
import { withCors, corsPreflightResponse } from '@/lib/cors';
import { intersectWithPrimaryStudyRange, recordMatchesResearchDataset } from '@/lib/research-period';
import { recordMatchesAnalyticsRange } from '@/lib/fishing-analytics';

export async function OPTIONS() {
  return corsPreflightResponse();
}

export async function GET(request) {
  await ensureFirebaseReady();
  const rl = rateLimit(request, { ...RATE_LIMITS.AUTHENTICATED, key: 'fish-detail' });
  if (rl.limited) return tooManyRequests(rl);
  try {
    const { searchParams } = new URL(request.url);
    const species = searchParams.get('species');
    const { minDate, maxDate } = intersectWithPrimaryStudyRange(searchParams.get('minDate'), searchParams.get('maxDate'));

    if (!species) {
      return NextResponse.json({ success: false, error: 'species is required' }, { status: 400 });
    }

    const snapshot = await getDocs(collection(db, 'fishingRecords'));

    const records = [];

    snapshot.forEach((doc) => {
      const data = doc.data();
      if (!recordMatchesResearchDataset(data) || !recordMatchesAnalyticsRange(data, minDate, maxDate)) return;

      // Search in fishList only (to avoid duplication)
      if (!data.fishList || !Array.isArray(data.fishList)) return;

      const matchingFish = data.fishList.filter(
        (f) => f?.name && String(f.name).trim() === species.trim()
      );

      if (matchingFish.length === 0) return;

      const weight = matchingFish.reduce((sum, f) => {
        // Handle weight: can be number or string
        let w = 0;
        if (typeof f.weight === 'number') {
          w = f.weight;
        } else if (f.weight !== null && f.weight !== undefined) {
          const parsed = parseFloat(f.weight);
          if (!isNaN(parsed)) w = parsed;
        }
        return sum + w;
      }, 0);

      const count = matchingFish.reduce((sum, f) => {
        // Handle count: can be number or string
        let c = 1; // default
        if (typeof f.count === 'number') {
          c = f.count;
        } else if (f.count !== null && f.count !== undefined) {
          const parsed = parseInt(f.count);
          if (!isNaN(parsed)) c = parsed;
        }
        return sum + c;
      }, 0);

      // Collect all photos for this species from this record
      const photos = matchingFish.map(f => f.photo).filter(Boolean);

      // Parse date
      let catchDate = null;
      const rawDate = data.date || data.catchDate;
      if (rawDate && typeof rawDate.toDate === 'function') {
        catchDate = rawDate.toDate().toISOString();
      } else if (typeof rawDate === 'string') {
        catchDate = rawDate;
      }

      records.push({
        recordId: doc.id,
        catchDate,
        waterSource: data.waterSource || data.location?.waterSource || '',
        province: data.location?.province || '',
        spotName: data.location?.spotName || '',
        weight: parseFloat(weight.toFixed(2)),
        count,
        photos,
        photo: photos[0] || null,
        verified: data.verified === true,
      });
    });

    // Sort by date descending (nulls last)
    records.sort((a, b) => {
      if (!a.catchDate && !b.catchDate) return 0;
      if (!a.catchDate) return 1;
      if (!b.catchDate) return -1;
      return b.catchDate.localeCompare(a.catchDate);
    });

    const totalCount = records.reduce((s, r) => s + r.count, 0);
    const totalWeight = parseFloat(records.reduce((s, r) => s + r.weight, 0).toFixed(2));
    const totalPhotos = records.reduce((s, r) => s + r.photos.length, 0);

    return withCors(NextResponse.json({
      success: true,
      species,
      stats: {
        recordCount: records.length,
        totalCount,
        totalWeight,
        totalPhotos,
      },
      records,
    }));
  } catch (err) {
    console.error('fish-detail API error:', err);
    return withCors(NextResponse.json({ success: false, error: err.message }, { status: 500 }));
  }
}
