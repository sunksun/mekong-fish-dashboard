/**
 * Water Quality Analysis — aggregate + WQI + correlation + anomalies
 *
 * GET /api/reports/water-quality-analysis
 */

import { NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import {
  computeWQI, classifyWQI, checkStandard, MRC_STANDARDS,
  mean, pearson, detectAnomalies, monthlySummary, groupByMonth,
} from '@/lib/water-quality-helpers';
import { getRecordDate, getFishName, isExcludedOrPlaceholder } from '@/lib/firestore-helpers';
import { rateLimit, tooManyRequests, RATE_LIMITS } from '@/lib/rate-limit';
import { withCors, corsPreflightResponse } from '@/lib/cors';
import { requireAuth } from '@/lib/api-auth';
import { bangkokDayKey, bangkokMonthKey, buildSpeciesResolver, numberOrNull } from '@/lib/research-report-helpers';
import { recordMatchesResearchDataset } from '@/lib/research-period';
import { getFishingGearEffort } from '@/lib/fishing-effort';

export const revalidate = 300;
export async function OPTIONS() { return corsPreflightResponse(); }

const KNOWN_WATERBODIES = ['แม่น้ำโขง', 'แม่น้ำเลย'];

function toDate(v) {
  if (!v) return null;
  if (typeof v.toDate === 'function') return v.toDate();
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d;
}

export async function GET(request) {
  const rl = rateLimit(request, { ...RATE_LIMITS.PUBLIC, key: 'water-quality-analysis' });
  if (rl.limited) return tooManyRequests(rl);
  const auth = await requireAuth(request);
  if (auth instanceof NextResponse) return auth;

  try {
    if (!adminDb) throw new Error('Server not configured for data access');
    const [wqSnap, fishSnap, speciesSnap] = await Promise.all([
      adminDb.collection('waterQuality').get(),
      adminDb.collection('fishingRecords').get(),
      adminDb.collection('fish_species').get(),
    ]);
    const resolveSpecies = buildSpeciesResolver(speciesSnap.docs.map(doc => ({ id: doc.id, ...doc.data() })));

    // 2) Parse waterQuality
    const records = [];
    let invalidWaterQualityRows = 0, emptyMeasurementRows = 0;
    wqSnap.forEach(doc => {
      const d = doc.data();
      const dt = toDate(d.measuredDate);
      if (!dt || !KNOWN_WATERBODIES.includes(d.waterbody)) { invalidWaterQualityRows++; return; }
      const parsed = {
        id: doc.id,
        waterbody: d.waterbody,
        stationName: d.stationName || '',
        measuredDate: dt,
        temperature: numberOrNull(d.temperature),
        pH: numberOrNull(d.pH),
        tss: numberOrNull(d.tss),
        ec: numberOrNull(d.ec),
        dissolvedOxygen: numberOrNull(d.dissolvedOxygen),
        arsenic: numberOrNull(d.arsenic),
      };
      if (['temperature', 'pH', 'tss', 'ec', 'dissolvedOxygen', 'arsenic'].every(p => parsed[p] === null)) emptyMeasurementRows++;
      records.push(parsed);
    });
    records.sort((a, b) => a.measuredDate - b.measuredDate);

    // 3) Monthly summary + WQI per waterbody
    const summary = monthlySummary(records);

    // 4) Standards compliance count
    const params = ['temperature', 'pH', 'tss', 'ec', 'dissolvedOxygen', 'arsenic'];
    const compliance = {};
    for (const wb of KNOWN_WATERBODIES) {
      compliance[wb] = {};
      const wbRecs = records.filter(r => r.waterbody === wb);
      for (const p of params) {
        let pass = 0, warning = 0, critical = 0, unknown = 0;
        for (const r of wbRecs) {
          const c = checkStandard(p, r[p]);
          if (c.level === 'pass') pass++;
          else if (c.level === 'warning') warning++;
          else if (c.level === 'critical') critical++;
          else unknown++;
        }
        compliance[wb][p] = { pass, warning, critical, unknown, total: wbRecs.length };
      }
    }

    // 5) Anomaly detection ต่อ parameter
    const anomalies = {};
    for (const wb of KNOWN_WATERBODIES) {
      anomalies[wb] = {};
      const wbRecs = records.filter(r => r.waterbody === wb);
      for (const p of params) {
        const values = wbRecs.map(r => r[p]);
        const detected = detectAnomalies(values, 2.5);
        anomalies[wb][p] = detected
          .map((info, i) => info.isAnomaly ? {
            date: bangkokMonthKey(wbRecs[i].measuredDate),
            value: info.value,
            zscore: info.zscore,
            fullDate: bangkokDayKey(wbRecs[i].measuredDate),
          } : null)
          .filter(Boolean);
      }
    }

    // 6) Water quality by month key (สำหรับ correlation กับ fishing)
    const wqByMonth = {}; // month -> waterbody -> avg values
    for (const wb of KNOWN_WATERBODIES) {
      const wbRecs = records.filter(r => r.waterbody === wb);
      const byMonth = groupByMonth(wbRecs);
      for (const [ym, recs] of Object.entries(byMonth)) {
        if (!wqByMonth[ym]) wqByMonth[ym] = {};
        wqByMonth[ym][wb] = {
          temperature: mean(recs.map(r => r.temperature)),
          pH: mean(recs.map(r => r.pH)),
          tss: mean(recs.map(r => r.tss)),
          ec: mean(recs.map(r => r.ec)),
          dissolvedOxygen: mean(recs.map(r => r.dissolvedOxygen)),
          arsenic: mean(recs.map(r => r.arsenic)),
        };
      }
    }

    // 7) Fishing aggregation (monthly)
    const fishingByMonth = {}; // ym -> { totalCount, speciesSet, records }
    let unverifiedRecords = 0, invalidFishingDates = 0, excludedOutsideStudy = 0, unmatchedSpecies = 0, invalidFishCounts = 0, fractionalFishCounts = 0;
    fishSnap.forEach(doc => {
      const d = doc.data();
      const dt = getRecordDate(d);
      if (!dt) { invalidFishingDates++; return; }
      if (!recordMatchesResearchDataset(d)) { excludedOutsideStudy++; return; }
      if (d.verified !== true) { unverifiedRecords++; return; }
      const key = bangkokMonthKey(dt);
      if (!fishingByMonth[key]) fishingByMonth[key] = { totalCount: 0, species: new Set(), records: 0, effortCount: 0, effortUnits100m: 0, nominalEligibleRecords: 0, missingNetLengthRecords: 0 };
      fishingByMonth[key].records++;
      let recordCount = 0;
      let hasAnalyzedFish = false;
      (d.fishList || []).forEach(fish => {
        const rawName = getFishName(fish);
        const resolved = resolveSpecies(fish);
        const name = resolved.name || rawName;
        if (isExcludedOrPlaceholder(name)) return;
        if (!resolved.speciesId) unmatchedSpecies++;
        const count = numberOrNull(fish.count ?? fish.quantity);
        if (count === null || count < 0) { invalidFishCounts++; return; }
        if (!Number.isInteger(count)) fractionalFishCounts++;
        hasAnalyzedFish = true;
        recordCount += count;
        fishingByMonth[key].totalCount += count;
        fishingByMonth[key].species.add(name);
      });
      const effort = getFishingGearEffort(d);
      if (hasAnalyzedFish && effort.eligible) {
        fishingByMonth[key].effortCount += recordCount;
        fishingByMonth[key].effortUnits100m += effort.lengthUnits100m;
        fishingByMonth[key].nominalEligibleRecords++;
      } else if (hasAnalyzedFish && effort.gearFamily === 'gillnet') fishingByMonth[key].missingNetLengthRecords++;
    });

    // 8) Correlation ระหว่าง water quality (โขง) กับ fishing
    // เลือกใช้ waterbody = แม่น้ำโขง เพราะเป็นแหล่งหลัก
    const candidateMonths = Object.keys(wqByMonth)
      .filter(m => fishingByMonth[m])
      .sort();

    const corrArr = { temperature: [], pH: [], dissolvedOxygen: [], tss: [], ec: [], arsenic: [] };
    const fishCountArr = [];
    const nominalCountArr = [];
    const speciesRichnessArr = [];
    const commonMonths = [];
    for (const m of candidateMonths) {
      const wq = wqByMonth[m]['แม่น้ำโขง'];
      if (!wq) continue;
      commonMonths.push(m);
      for (const p of Object.keys(corrArr)) corrArr[p].push(wq[p]);
      fishCountArr.push(fishingByMonth[m].totalCount);
      nominalCountArr.push(fishingByMonth[m].effortUnits100m > 0 ? fishingByMonth[m].effortCount / fishingByMonth[m].effortUnits100m : null);
      speciesRichnessArr.push(fishingByMonth[m].species.size);
    }

    const correlations = {
      note: `${commonMonths.length} เดือนที่มีข้อมูลตรงกัน; ข้อมูลการจับรวมทุกจุดจึงเป็นการวิเคราะห์เชิงสำรวจ`,
      n: commonMonths.length,
      nByParameter: {},
      vsFishCount: {},
      vsNominalCountIndex: {},
      vsSpeciesRichness: {},
      nByParameterNominal: {},
    };
    for (const p of Object.keys(corrArr)) {
      correlations.vsFishCount[p] = pearson(corrArr[p], fishCountArr);
      correlations.vsNominalCountIndex[p] = pearson(corrArr[p], nominalCountArr);
      correlations.vsSpeciesRichness[p] = pearson(corrArr[p], speciesRichnessArr);
      correlations.nByParameter[p] = corrArr[p].filter((value, index) =>
        value != null && !isNaN(value) && fishCountArr[index] != null
      ).length;
      correlations.nByParameterNominal[p] = corrArr[p].filter((value, index) =>
        value != null && !isNaN(value) && nominalCountArr[index] != null
      ).length;
    }

    // 9) Overall stats
    const overallStats = {};
    for (const wb of KNOWN_WATERBODIES) {
      const wbRecs = records.filter(r => r.waterbody === wb);
      overallStats[wb] = {
        n: wbRecs.length,
        dateRange: wbRecs.length > 0 ? {
          start: bangkokDayKey(wbRecs[0].measuredDate),
          end: bangkokDayKey(wbRecs[wbRecs.length - 1].measuredDate),
        } : null,
        avg: {},
      };
      for (const p of params) {
        overallStats[wb].avg[p] = mean(wbRecs.map(r => r[p]));
      }
    }

    return withCors(NextResponse.json({
      success: true,
      generatedAt: new Date().toISOString(),
      waterbodies: KNOWN_WATERBODIES,
      standards: MRC_STANDARDS,
      totalRecords: records.length,
      overallStats,
      monthlySummary: summary,
      compliance,
      anomalies,
      correlations,
      commonMonths,
      waterQualityAudit: {
        sourceRows: wqSnap.size,
        includedRows: records.length,
        excludedMalformedRows: invalidWaterQualityRows,
        emptyMeasurementRows,
      },
      fishingQuality: {
        sourceRecords: fishSnap.size,
        includedVerifiedRecords: fishSnap.size - unverifiedRecords - invalidFishingDates - excludedOutsideStudy,
        excludedOutsideStudy,
        unverifiedRecords,
        invalidDates: invalidFishingDates,
        unmatchedSpecies,
        invalidCounts: invalidFishCounts,
        fractionalCounts: fractionalFishCounts,
        nominalIndexEligibleRecords: Object.values(fishingByMonth).reduce((sum, month) => sum + month.nominalEligibleRecords, 0),
        missingNetLengthRecords: Object.values(fishingByMonth).reduce((sum, month) => sum + month.missingNetLengthRecords, 0),
        tripCountCollected: false,
      },
    }));
  } catch (error) {
    console.error('water-quality-analysis error:', error);
    return withCors(NextResponse.json(
      { success: false, error: 'ไม่สามารถวิเคราะห์คุณภาพน้ำได้' },
      { status: 500 }
    ));
  }
}
