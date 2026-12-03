/**
 * Fish families — วงศ์ปลาทั้งหมดในฐานข้อมูล พร้อมชนิดปลาในแต่ละวงศ์
 *
 * อ่าน fish_species ทั้ง collection แล้ว group ตาม field `group` (= family_thai)
 * คืนรายการวงศ์เรียงตามจำนวนชนิด (มาก→น้อย) พร้อมชนิดในวงศ์นั้น + สถานะ IUCN
 *
 * ใช้ palette 9 สีชุดเดียวกับ landing (fishFamilies) เพื่อให้สีวงศ์ตรงกันทั้งเว็บ
 *
 * GET /api/fish-species/families
 */

import { ensureFirebaseReady } from '@/lib/firebase-ready';
import { NextResponse } from 'next/server';
import { db } from '@/lib/firebase';
import { collection, getDocs } from 'firebase/firestore';
import { rateLimit, tooManyRequests, RATE_LIMITS } from '@/lib/rate-limit';
import { withCors, corsPreflightResponse } from '@/lib/cors';
import { normalizeIucnStatus } from '@/lib/iucn-conservation';
import { isExcludedOrPlaceholder } from '@/lib/firestore-helpers';

export async function OPTIONS() {
  return corsPreflightResponse();
}

// Cache 15 นาที — แคตตาล็อกเปลี่ยนไม่บ่อย
export const revalidate = 900;

// palette เดียวกับ landing-data/route.js (familyColors) — สีวงศ์ตรงกันทั้งเว็บ
const FAMILY_COLORS = ['#1976d2', '#f57c00', '#388e3c', '#d32f2f', '#9c27b0', '#00acc1', '#fbc02d', '#e91e63', '#757575'];
const FALLBACK_FAMILY = 'วงศ์อื่นๆ';

export async function GET(request) {
  await ensureFirebaseReady();
  const rl = rateLimit(request, { ...RATE_LIMITS.PUBLIC, key: 'fish-species-families' });
  if (rl.limited) return tooManyRequests(rl);
  try {
    const snap = await getDocs(collection(db, 'fish_species'));

    // family (ชื่อวงศ์) -> Map<thai_name, species>  (dedupe ชนิดซ้ำด้วยชื่อไทย)
    const familyMap = new Map();
    snap.forEach((doc) => {
      const d = doc.data();
      const name = (d.thai_name || d.common_name_thai || '').trim();
      if (!name) return; // ข้าม doc ที่ไม่มีชื่อ (สอดคล้องกับ landing)
      // กันสัตว์น้ำที่ไม่ใช่ปลา (กุ้ง 3 ชนิด) ออกจากสถิติ "วงศ์ปลา" — สอดคล้องกับ
      // landing/analytics ที่ใช้ exclude-list เดียวกัน (fish_species มีกุ้งปนอยู่)
      if (isExcludedOrPlaceholder(name)) return;
      const family = d.group || d.family_thai || FALLBACK_FAMILY;
      if (!familyMap.has(family)) familyMap.set(family, new Map());
      const species = familyMap.get(family);
      if (species.has(name)) return; // ชนิดซ้ำในวงศ์เดียวกัน นับครั้งเดียว
      species.set(name, {
        thai_name: name,
        local_name: d.local_name || null,
        scientific_name: d.scientific_name || null,
        family_english: d.family_english || null,
        iucn_status: normalizeIucnStatus(d.iucn_status || d.conservation_status) || 'DD',
        image_url: d.image_url || (Array.isArray(d.photos) && d.photos.length ? d.photos[0] : null),
      });
    });

    const totalSpecies = Array.from(familyMap.values()).reduce((s, m) => s + m.size, 0);

    const families = Array.from(familyMap.entries())
      .map(([name, speciesMap]) => ({
        name,
        family_english: [...speciesMap.values()][0]?.family_english || null,
        count: speciesMap.size,
        species: [...speciesMap.values()].sort((a, b) => a.thai_name.localeCompare(b.thai_name, 'th')),
      }))
      .sort((a, b) => {
        if (a.name === FALLBACK_FAMILY) return 1;
        if (b.name === FALLBACK_FAMILY) return -1;
        return b.count - a.count;
      })
      .map((f, i) => ({
        ...f,
        color: FAMILY_COLORS[i % FAMILY_COLORS.length],
        percentage: totalSpecies > 0 ? parseFloat(((f.count / totalSpecies) * 100).toFixed(1)) : 0,
      }));

    return withCors(NextResponse.json({
      success: true,
      families,
      meta: {
        totalFamilies: families.length,
        totalSpecies,
      },
    }));
  } catch (error) {
    console.error('Error fetching fish families:', error);
    return withCors(NextResponse.json(
      { success: false, error: 'Failed to fetch fish families', message: error.message },
      { status: 500 }
    ));
  }
}
