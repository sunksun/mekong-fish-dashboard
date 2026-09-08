import { NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import { getRecordDate, getFishName, isExcludedOrPlaceholder } from '@/lib/firestore-helpers';
import { shannonWiener, simpsonD } from '@/lib/biodiversity-helpers';
import { rateLimit, tooManyRequests, RATE_LIMITS } from '@/lib/rate-limit';
import { withCors, corsPreflightResponse } from '@/lib/cors';
import { requireAuth } from '@/lib/api-auth';
import { bangkokMonthKey, bangkokYear, buildSpeciesResolver, monthCoverage, numberOrNull } from '@/lib/research-report-helpers';

export async function OPTIONS() {
  return corsPreflightResponse();
}


export async function GET(request) {
  const rl = rateLimit(request, { ...RATE_LIMITS.AUTHENTICATED, key: 'reports-biodiversity' });
  if (rl.limited) return tooManyRequests(rl);
  const auth = await requireAuth(request);
  if (auth instanceof NextResponse) return auth;
  try {
    const { searchParams } = new URL(request.url);
    const mode = searchParams.get('mode') || 'monthly';
    const year = searchParams.get('year') || bangkokYear(new Date());
    if (!['monthly', 'yearly'].includes(mode) || !/^20\d{2}$/.test(year)) {
      return withCors(NextResponse.json({ success: false, error: 'ตัวกรองไม่ถูกต้อง' }, { status: 400 }));
    }
    if (!adminDb) throw new Error('Server not configured for data access');

    const [allSnap, speciesSnap] = await Promise.all([
      adminDb.collection('fishingRecords').get(),
      adminDb.collection('fish_species').get(),
    ]);
    const resolveSpecies = buildSpeciesResolver(speciesSnap.docs.map(doc => ({ id: doc.id, ...doc.data() })));

    // Bucket records by period
    const buckets = {};

    let includedVerifiedRecords = 0, unverified = 0, invalidDate = 0, unmatchedSpecies = 0, fractionalCounts = 0, invalidCounts = 0;
    allSnap.forEach(doc => {
      const d = doc.data();
      if (d.verified !== true) { unverified++; return; }
      const ts = getRecordDate(d);
      if (!ts) { invalidDate++; return; }

      let key;
      if (mode === 'monthly') {
        if (bangkokYear(ts) !== year) return;
        key = bangkokMonthKey(ts);
      } else {
        key = bangkokYear(ts);
      }

      includedVerifiedRecords++;
      if (!buckets[key]) buckets[key] = {};
      (d.fishList || []).forEach(fish => {
        const resolved = resolveSpecies(fish);
        const name = resolved.name || getFishName(fish);
        if (isExcludedOrPlaceholder(name)) return; // ตัดกุ้งและปลาไม่ทราบชื่อ/placeholder ออกจากรายงาน
        if (!resolved.speciesId) unmatchedSpecies++;
        const count = numberOrNull(fish.count ?? fish.quantity);
        if (count === null || count < 0) { invalidCounts++; return; }
        if (!Number.isInteger(count)) fractionalCounts++;
        buckets[key][name] = (buckets[key][name] || 0) + count;
      });
    });

    const results = Object.entries(buckets)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([period, speciesCounts]) => {
        const counts = Object.values(speciesCounts);
        const S = counts.length;
        const H = shannonWiener(counts);
        const D = simpsonD(counts);
        const total = counts.reduce((a, b) => a + b, 0);
        return {
          period,
          S,
          H: Math.round(H * 1000) / 1000,
          D: Math.round(D * 1000) / 1000,
          totalIndividuals: total,
          species: Object.entries(speciesCounts)
            .sort(([, a], [, b]) => b - a)
            .slice(0, 15)
            .map(([name, count]) => ({ name, count }))
        };
      });

    const coverage = monthCoverage(mode === 'monthly' ? Object.keys(buckets) : []);
    return withCors(NextResponse.json({
      success: true, data: results, mode, year,
      quality: { sourceRecords: allSnap.size, includedVerifiedRecords, unverified, invalidDate, unmatchedSpecies, fractionalCounts, invalidCounts, coverage },
    }));
  } catch (error) {
    console.error('Biodiversity API error:', error);
    return withCors(NextResponse.json({ success: false, error: 'ไม่สามารถวิเคราะห์ความหลากหลายได้' }, { status: 500 }));
  }
}
