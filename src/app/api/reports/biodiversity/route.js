import { ensureFirebaseReady } from '@/lib/firebase-ready';
import { NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import { getRecordDate, getFishName, isExcludedOrPlaceholder } from '@/lib/firestore-helpers';
import { SIMPSON_FORM, SIMPSON_FORM_LABEL, isCountData, shannonWiener, simpsonD } from '@/lib/biodiversity-helpers';
import { rateLimit, tooManyRequests, RATE_LIMITS } from '@/lib/rate-limit';
import { withCors, corsPreflightResponse } from '@/lib/cors';
import { requireAuth } from '@/lib/api-auth';
import { bangkokMonthKey, bangkokYear, buildSpeciesResolver, monthCoverage, numberOrNull } from '@/lib/research-report-helpers';
import { PRIMARY_STUDY_YEAR, recordMatchesResearchDataset } from '@/lib/research-period';

export async function OPTIONS() {
  return corsPreflightResponse();
}


export async function GET(request) {
  await ensureFirebaseReady();
  const rl = rateLimit(request, { ...RATE_LIMITS.AUTHENTICATED, key: 'reports-biodiversity' });
  if (rl.limited) return tooManyRequests(rl);
  const auth = await requireAuth(request);
  if (auth instanceof NextResponse) return auth;
  try {
    const { searchParams } = new URL(request.url);
    const mode = searchParams.get('mode') || 'monthly';
    const metric = searchParams.get('metric') || 'abundance';
    const year = searchParams.get('year') || String(PRIMARY_STUDY_YEAR);
    if (!['monthly', 'yearly'].includes(mode) || !['abundance', 'biomass', 'occurrence'].includes(metric) || year !== String(PRIMARY_STUDY_YEAR)) {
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

    // จำนวนบันทึกต่อช่วงเวลา — ต้องแสดงคู่กับ S เสมอ เพราะจำนวนชนิดที่พบ
    // ขึ้นกับความพยายามในการเก็บข้อมูลโดยตรง
    const recordsByPeriod = {};
    let includedVerifiedRecords = 0, unverified = 0, invalidDate = 0, excludedOutsideStudy = 0, unmatchedSpecies = 0, fractionalCounts = 0, invalidCounts = 0, missingWeightEntries = 0;
    allSnap.forEach(doc => {
      const d = doc.data();
      const ts = getRecordDate(d);
      if (!ts) { invalidDate++; return; }
      if (!recordMatchesResearchDataset(d)) { excludedOutsideStudy++; return; }
      if (d.verified !== true) { unverified++; return; }

      let key;
      if (mode === 'monthly') {
        if (bangkokYear(ts) !== year) return;
        key = bangkokMonthKey(ts);
      } else {
        key = String(PRIMARY_STUDY_YEAR);
      }

      includedVerifiedRecords++;
      recordsByPeriod[key] = (recordsByPeriod[key] || 0) + 1;
      if (!buckets[key]) buckets[key] = {};
      const speciesSeenInRecord = new Set();
      (d.fishList || []).forEach(fish => {
        const resolved = resolveSpecies(fish);
        const name = resolved.name || getFishName(fish);
        if (isExcludedOrPlaceholder(name)) return; // ตัดกุ้งและปลาไม่ทราบชื่อ/placeholder ออกจากรายงาน
        if (!resolved.speciesId) unmatchedSpecies++;
        const count = numberOrNull(fish.count ?? fish.quantity);
        if (count === null || count < 0) { invalidCounts++; return; }
        if (!Number.isInteger(count)) fractionalCounts++;
        let contribution = count;
        if (metric === 'biomass') {
          const weight = numberOrNull(fish.weight);
          if (weight === null || weight < 0) { missingWeightEntries++; return; }
          contribution = weight;
        } else if (metric === 'occurrence') {
          if (count <= 0) return;
          if (speciesSeenInRecord.has(name)) return;
          speciesSeenInRecord.add(name);
          contribution = 1;
        }
        if (contribution > 0) buckets[key][name] = (buckets[key][name] || 0) + contribution;
      });
    });

    // โหมดมวลชีวภาพส่งน้ำหนักเป็นกิโลกรัม ซึ่งเป็นค่าต่อเนื่อง สูตร Simpson แบบ
    // unbiased นิยามไว้สำหรับจำนวนตัวที่เป็นจำนวนเต็มเท่านั้น ถ้าใช้กับน้ำหนักจะได้
    // ค่าหลุดช่วง [0,1] จึงบังคับใช้สูตร Gini–Simpson สำหรับโหมดนี้
    //
    // สำคัญ: ต้องเลือกสูตรครั้งเดียวสำหรับทั้งชุดข้อมูล ไม่ใช่แยกตามช่วงเวลา
    // มิฉะนั้นเส้นกราฟเส้นเดียวกันอาจสลับสูตรระหว่างเดือน ทำให้ค่าที่นำมาเทียบกัน
    // ไม่ได้มาจากนิยามเดียวกัน (เดือนที่มีจำนวนปลาเป็นทศนิยมเพียงเดือนเดียว
    // ก็ทำให้ทั้งอนุกรมต้องใช้ Gini–Simpson เพื่อให้เทียบกันได้)
    const allBucketCounts = Object.values(buckets).flatMap(speciesCounts => Object.values(speciesCounts));
    const simpsonForm = metric === 'biomass' || !isCountData(allBucketCounts)
      ? SIMPSON_FORM.BIASED
      : SIMPSON_FORM.UNBIASED;

    const results = Object.entries(buckets)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([period, speciesCounts]) => {
        const counts = Object.values(speciesCounts);
        const S = counts.length;
        const H = shannonWiener(counts);
        const D = simpsonD(counts, simpsonForm);
        const total = counts.reduce((a, b) => a + b, 0);
        return {
          period,
          S,
          H: Math.round(H * 1000) / 1000,
          D: Math.round(D * 1000) / 1000,
          simpsonForm,
          records: recordsByPeriod[period] || 0,
          totalIsCountData: metric !== 'biomass',
          totalIndividuals: total,
          species: Object.entries(speciesCounts)
            .sort(([, a], [, b]) => b - a)
            .slice(0, 15)
            .map(([name, count]) => ({ name, count }))
        };
      });

    const coverage = monthCoverage(mode === 'monthly' ? Object.keys(buckets) : []);
    return withCors(NextResponse.json({
      success: true, data: results, mode, metric, year,
      quality: {
        sourceRecords: allSnap.size, includedVerifiedRecords, excludedOutsideStudy, unverified,
        invalidDate, unmatchedSpecies, fractionalCounts, invalidCounts, missingWeightEntries, coverage,
        // สูตร Simpson ที่ใช้จริงในรอบนี้ — สูตรเดียวตลอดทั้งชุดข้อมูล
        simpsonForm,
        simpsonFormLabel: SIMPSON_FORM_LABEL[simpsonForm],
        // จำนวนบันทึกที่อยู่เบื้องหลังแต่ละช่วงเวลา ใช้ประกอบการอ่านค่า S
        recordsByPeriod,
      },
    }));
  } catch (error) {
    console.error('Biodiversity API error:', error);
    return withCors(NextResponse.json({ success: false, error: 'ไม่สามารถวิเคราะห์ความหลากหลายได้' }, { status: 500 }));
  }
}
