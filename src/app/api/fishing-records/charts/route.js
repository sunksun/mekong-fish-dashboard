import { ensureFirebaseReady } from '@/lib/firebase-ready';
import { NextResponse } from 'next/server';
import { db } from '@/lib/firebase';
import { collection, getDocs } from 'firebase/firestore';
import { rateLimit, tooManyRequests, RATE_LIMITS } from '@/lib/rate-limit';
import { withCors, corsPreflightResponse } from '@/lib/cors';
import { computeFishListTotals } from '@/lib/fish-value';
import {
  getFishCount,
  getFishName,
  getFishWeight,
  getRecordDate,
  isExcludedOrPlaceholder,
} from '@/lib/firestore-helpers';
import { bangkokYearMonthParts, recordMatchesAnalyticsRange } from '@/lib/fishing-analytics';
import { intersectWithPrimaryStudyRange, recordMatchesResearchDataset } from '@/lib/research-period';
import { formatFishName } from '@/lib/fish-name-format';

export async function OPTIONS() {
  return corsPreflightResponse();
}

const THAI_MONTH_SHORT = [
  'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.',
  'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'
];

export async function GET(request) {
  await ensureFirebaseReady();
  const rl = rateLimit(request, { ...RATE_LIMITS.AUTHENTICATED, key: 'fishing-charts' });
  if (rl.limited) return tooManyRequests(rl);
  try {
    const { searchParams } = new URL(request.url);
    const { minDate, maxDate } = intersectWithPrimaryStudyRange(
      searchParams.get('minDate'),
      searchParams.get('maxDate')
    );

    // Fetch fish species data for local_name + IUCN status lookup
    const fishSpeciesSnapshot = await getDocs(collection(db, 'fish_species'));
    const fishSpeciesMap = new Map();
    fishSpeciesSnapshot.forEach((doc) => {
      const data = doc.data();
      const thaiName = (data.thai_name || data.common_name_thai || '').trim();
      if (thaiName) {
        const speciesInfo = {
          local_name: data.local_name || '',
          iucn_status: (data.iucn_status || '').trim().toUpperCase(),
        };
        // local_name อาจเก็บชื่อพ้อง/ชื่อท้องถิ่นหลายชื่อคั่นด้วย comma เช่น "สวาย, เผาะ"
        // ต้อง split ให้แต่ละชื่อ map เข้า species เดียวกัน (สอดคล้องกับ caught-species/route.js
        // และ fishNameMatch.js) มิฉะนั้น record ที่ตั้งชื่อด้วยชื่อพ้องจะ map IUCN ไม่เจอ
        const aliases = [data.thai_name, data.common_name_thai]
          .concat(String(data.local_name || '').split(','))
          .map((name) => String(name || '').trim())
          .filter(Boolean);
        aliases.forEach((name) => fishSpeciesMap.set(name, speciesInfo));
      }
    });

    // IUCN status ที่ถือว่าเป็นปลา "หายาก" หรือใกล้สูญพันธุ์
    const RARE_IUCN_STATUSES = new Set(['CR', 'EN', 'VU', 'NT']);

    const snapshot = await getDocs(collection(db, 'fishingRecords'));

    const monthlyMap = {};
    const speciesMap = {};
    const methodMap = {};
    const waterSourceMap = {};
    const rareFishByYearMap = {}; // { species: { year: count } }

    snapshot.forEach((doc) => {
      const data = doc.data();
      if (!recordMatchesResearchDataset(data)) return;
      if (!recordMatchesAnalyticsRange(data, minDate, maxDate)) return;

      // --- Monthly trends (group by year-month) ---
      const dateObj = getRecordDate(data);
      const dateParts = bangkokYearMonthParts(dateObj);
      if (dateParts) {
        const yr = dateParts.year;
        const mo = dateParts.month - 1; // chart code uses 0-based months
        const key = `${yr}-${String(mo + 1).padStart(2, '0')}`;
        if (!monthlyMap[key]) monthlyMap[key] = { catches: 0, weight: 0, value: 0, yr, mo };
        monthlyMap[key].catches++;
        const totals = computeFishListTotals(data.fishList);
        monthlyMap[key].weight += totals.totalWeight;
        monthlyMap[key].value += totals.totalValue;
      }

      // --- Species distribution (from fishList) ---
      if (data.fishList && Array.isArray(data.fishList)) {
        data.fishList.forEach(fish => {
          const name = getFishName(fish);
          if (!fish || isExcludedOrPlaceholder(name)) return;
          if (!speciesMap[name]) speciesMap[name] = { count: 0, totalWeight: 0 };
          const cnt = getFishCount(fish);
          const w = getFishWeight(fish);

          speciesMap[name].count += cnt;
          speciesMap[name].totalWeight += w;

          // --- Rare fish by year (for rare fish chart) ---
          if (dateObj) {
            const beYear = dateParts.year + 543;
            if (!rareFishByYearMap[name]) rareFishByYearMap[name] = {};
            if (!rareFishByYearMap[name][beYear]) rareFishByYearMap[name][beYear] = 0;
            rareFishByYearMap[name][beYear] += cnt;
          }
        });
      }

      // --- Catch by fishing method ---
      const method = data.fishingGear?.name || data.method || 'ไม่ระบุ';
      methodMap[method] = (methodMap[method] || 0) + 1;

      // --- Catch by water source ---
      const waterSource = data.waterSource || data.location?.waterSource || 'ไม่ระบุ';
      waterSourceMap[waterSource] = (waterSourceMap[waterSource] || 0) + 1;
    });

    // Format: monthly trends sorted by date
    const monthlyTrends = Object.entries(monthlyMap)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, val]) => ({
        month: `${THAI_MONTH_SHORT[val.mo]} ${String(val.yr + 543).slice(-2)}`,
        catches: val.catches,
        weight: parseFloat(val.weight.toFixed(1)),
        value: isFinite(val.value) ? Math.round(val.value) : 0,
      }));

    // Format: species top 15 by count
    const speciesDistribution = Object.entries(speciesMap)
      .sort(([, a], [, b]) => b.count - a.count)
      .slice(0, 15)
      .map(([species, val]) => ({
        species,
        count: val.count,
        totalWeight: parseFloat(val.totalWeight.toFixed(1)),
      }));

    // Format: methods sorted by count desc
    const catchByMethod = Object.entries(methodMap)
      .sort(([, a], [, b]) => b - a)
      .map(([method, count]) => ({ method, count }));

    // Format: water sources sorted by count desc
    const catchByWaterSource = Object.entries(waterSourceMap)
      .sort(([, a], [, b]) => b - a)
      .map(([source, count]) => ({ source, count }));

    // Format: rare fish — ปลาในสถานะ IUCN (CR/EN/VU/NT) ที่จับได้น้อยที่สุด 10 ชนิด
    // เกณฑ์การหายาก = IUCN status บ่งชี้ใกล้สูญพันธุ์ + จับได้น้อย
    const rareFishByYear = Object.entries(speciesMap)
      .filter(([species]) => {
        const info = fishSpeciesMap.get(species);
        return info && RARE_IUCN_STATUSES.has(info.iucn_status);
      })
      .sort(([, a], [, b]) => a.count - b.count) // เรียงน้อยไปมาก
      .slice(0, 10)
      .map(([species]) => {
        const yearData = rareFishByYearMap[species] || {};
        const speciesInfo = fishSpeciesMap.get(species);
        const iucnStatus = speciesInfo?.iucn_status || '';
        const displayName = formatFishName(species, speciesInfo?.local_name);
        return { species, displayName, yearData, iucnStatus };
      });

    return withCors(NextResponse.json({
      success: true,
      charts: { monthlyTrends, speciesDistribution, catchByMethod, catchByWaterSource, rareFishByYear },
    }));
  } catch (error) {
    console.error('Error fetching chart data:', error);
    return withCors(NextResponse.json(
      { success: false, error: 'Failed to fetch chart data', message: error.message },
      { status: 500 }
    ));
  }
}
