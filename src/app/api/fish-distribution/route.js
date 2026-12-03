import { ensureFirebaseReady } from '@/lib/firebase-ready';
import { NextResponse } from 'next/server';
import { db } from '@/lib/firebase';
import { collection, getDocs } from 'firebase/firestore';
import { rateLimit, tooManyRequests, RATE_LIMITS } from '@/lib/rate-limit';
import { withCors, corsPreflightResponse } from '@/lib/cors';
import { recordMatchesResearchDataset } from '@/lib/research-period';
import { buildFamilyColorMap, familyColor } from '@/lib/fish-family-colors';
import { isExcludedOrPlaceholder } from '@/lib/firestore-helpers';

export async function OPTIONS() {
  return corsPreflightResponse();
}

// Force dynamic rendering because this route uses request.url
export const dynamic = 'force-dynamic';

// Deterministic pseudo-random offset (~±20m) derived from a stable seed string.
// Using a hash instead of Math.random() keeps each fish marker at a FIXED jittered
// position: markers at the same coordinate still fan out when zoomed in, but they no
// longer jump to new spots every time the cached response is regenerated.
function seededOffset(seed) {
  let h = 2166136261; // FNV-1a
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  // Map to [-0.0001, 0.0001] (~±11m at this latitude)
  return ((h >>> 0) / 0xffffffff - 0.5) * 0.0002;
}

// Enable caching with revalidation every 2 minutes (120 seconds)
// Fish distribution data changes more frequently, so use shorter cache
export const revalidate = 120;

// GET: Fetch fish distribution data from fishingRecords
export async function GET(request) {
  await ensureFirebaseReady();
  const rl = rateLimit(request, { ...RATE_LIMITS.PUBLIC, key: 'fish-distribution' });
  if (rl.limited) return tooManyRequests(rl);
  try {
    // Read the complete collection, then apply the shared study-period rule.
    // This avoids silently truncating GIS markers once the primary dataset exceeds a fixed cap.
    // ดึง fish_species มาด้วยเพื่อ join ชื่อปลา → วงศ์ (สำหรับสีหมุดตามวงศ์)
    const [querySnapshot, speciesSnapshot] = await Promise.all([
      getDocs(collection(db, 'fishingRecords')),
      getDocs(collection(db, 'fish_species')),
    ]);

    // lookup: ชื่อไทย/ท้องถิ่น → วงศ์ (group=family_thai) — pattern เดียวกับ families API
    const familyByName = new Map();
    speciesSnapshot.forEach((doc) => {
      const d = doc.data();
      const family = d.group || d.family_thai || null;
      if (!family) return;
      for (const k of [d.thai_name, d.common_name_thai, d.local_name]) {
        for (const part of String(k || '').split(/[,/]/)) {
          const key = part.trim();
          if (key && !familyByName.has(key)) familyByName.set(key, family);
        }
      }
    });

    let fishData = [];
    let totalFishCount = 0;
    const speciesSet = new Set();
    const familyCountMap = new Map(); // วงศ์ → จำนวนหมุด (ไว้จัดอันดับสี)

    querySnapshot.forEach((doc) => {
      const record = doc.data();
      if (!recordMatchesResearchDataset(record)) return;

      // ตรวจสอบว่ามี fishList และ coordinates (location.latitude format from mobile app)
      if (record.fishList && record.fishList.length > 0 &&
          record.location?.latitude &&
          record.location?.longitude) {

        // ใช้พิกัดจริง (originalLatitude/Longitude) ถ้ามี ไม่งั้นใช้ตัวที่มี randomized
        const actualLat = record.location.originalLatitude || record.location.latitude;
        const actualLng = record.location.originalLongitude || record.location.longitude;

        const baseLocation = {
          latitude: actualLat,
          longitude: actualLng,
          address: record.location.address?.formattedAddress || record.location.spotName || '',
          province: record.location.address?.province || '',
          district: record.location.address?.district || '',
          village: record.location.address?.village || ''
        };

        // แปลงแต่ละปลาใน fishList ให้เป็น marker แยกกัน
        record.fishList.forEach((fish, index) => {
          // เพิ่ม offset เล็กน้อย (~±11 เมตร) เพื่อให้หมุดที่จุดเดียวกันแยกได้เมื่อ zoom เข้า
          // ใช้ค่า deterministic จาก doc.id+index เพื่อให้ตำแหน่งคงที่ ไม่เด้งทุกครั้งที่ cache regenerate
          const markerSeed = `${doc.id}-${fish.id || index}`;
          const smallOffset = seededOffset(`${markerSeed}-lat`);
          const smallOffsetLng = seededOffset(`${markerSeed}-lng`);

          const speciesName = fish.name || 'ไม่ระบุ';
          // กันกุ้ง/placeholder ออกจากหมุดปลา (สอดคล้อง landing/analytics)
          if (isExcludedOrPlaceholder(speciesName)) return;
          const family = familyByName.get(speciesName) || null;

          const fishItem = {
            id: `${doc.id}-${fish.id || index}`,
            recordId: doc.id,
            species: speciesName,
            family, // วงศ์ปลา (null ถ้า join ไม่ติด)
            quantity: parseInt(fish.count) || 0,
            weight: parseFloat(fish.weight) || 0,
            minLength: parseFloat(fish.minLength) || 0,
            maxLength: parseFloat(fish.maxLength) || 0,
            price: parseFloat(fish.price) || 0,
            totalValue: (parseFloat(fish.price) || 0) * (parseFloat(fish.weight) || 0),
            photo: fish.photo || null,

            // ใช้พิกัดจริง + offset เล็กน้อยเพื่อแยกหมุด
            latitude: baseLocation.latitude + smallOffset,
            longitude: baseLocation.longitude + smallOffsetLng,
            originalLatitude: baseLocation.latitude,
            originalLongitude: baseLocation.longitude,

            // Additional info
            location: baseLocation,
            catchDate: record.date?.toDate?.()?.toISOString() || record.date,
            timeOfDay: `${record.startTime || ''} - ${record.endTime || ''}`.trim(),
            weather: record.weather || '',
            waterLevel: record.waterLevel || '',
            waterSource: record.waterSource || '',
            fishingGear: record.fishingGear?.name || '',
            fishingGearDetails: record.fishingGear?.details || null,

            createdAt: record.createdAt?.toDate?.()?.toISOString() || record.createdAt
          };

          fishData.push(fishItem);
          totalFishCount += fishItem.quantity;
          speciesSet.add(fishItem.species);
          if (family) familyCountMap.set(family, (familyCountMap.get(family) || 0) + 1);
        });
      }
    });

    // จัดสีตามวงศ์: Top-8 วงศ์ที่มีหมุดมากสุดได้สีเฉพาะ ที่เหลือ+ไม่ระบุ = เทา "อื่นๆ"
    const familyCounts = Array.from(familyCountMap.entries()).map(([family, count]) => ({ family, count }));
    const { colorByFamily, legend: familyLegend } = buildFamilyColorMap(familyCounts);
    // stamp สีลงแต่ละหมุด เพื่อให้ client วาดได้เลยไม่ต้องคำนวณซ้ำ
    fishData.forEach((item) => { item.familyColor = familyColor(colorByFamily, item.family); });

    // Calculate stats
    const stats = {
      total: fishData.length,
      totalRecords: new Set(fishData.map(item => item.recordId)).size,
      totalFishCount: totalFishCount,
      uniqueSpecies: speciesSet.size,
      speciesList: Array.from(speciesSet).sort()
    };

    return withCors(NextResponse.json({
      success: true,
      data: fishData,
      stats,
      familyLegend
    }));

  } catch (error) {
    console.error('Error fetching fish distribution:', error);
    return withCors(NextResponse.json(
      {
        success: false,
        error: 'Failed to fetch fish distribution',
        message: error.message
      },
      { status: 500 }
    ));
  }
}
