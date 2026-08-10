import { NextResponse } from 'next/server';
import { rateLimit, tooManyRequests, RATE_LIMITS } from '@/lib/rate-limit';
import { withCors, corsPreflightResponse } from '@/lib/cors';
import { getCachedFishingRecordsDocs } from '@/lib/fishing-records-cache';
import { getCachedFeaturedFishPhotos } from '@/lib/featured-fish-photos-cache';

export async function OPTIONS() {
  return corsPreflightResponse();
}

export async function GET(request) {
  const rl = rateLimit(request, { ...RATE_LIMITS.PUBLIC, key: 'fish-prices' });
  if (rl.limited) return tooManyRequests(rl);
  try {
    const { searchParams } = new URL(request.url);
    const month = searchParams.get('month'); // format: YYYY-MM
    const date = searchParams.get('date');   // format: YYYY-MM-DD (กรองเฉพาะวัน)
    const latest = searchParams.get('latest'); // '1' = หาวันล่าสุดที่มีข้อมูลราคา

    // ดึงทุก records แล้ว filter ใน JS (รองรับทั้ง catchDate และ date field) — ใช้ cache 5 นาที
    const [allDocs, featuredPhotos] = await Promise.all([
      getCachedFishingRecordsDocs(),
      getCachedFeaturedFishPhotos(),
    ]);

    // helper: แปลง raw date (Firestore Timestamp หรือ string) → Date | null
    const toDate = (raw) => {
      if (!raw) return null;
      const ts = raw.toDate ? raw.toDate() : new Date(raw);
      return isNaN(ts.getTime()) ? null : ts;
    };

    let snapshot = { forEach: (fn) => allDocs.forEach(fn) };
    let resolvedDate = null; // วันที่จริงที่ใช้ (ISO YYYY-MM-DD) — คืนกลับใน response

    if (latest === '1') {
      // หาวันล่าสุดที่มี record ซึ่งมีราคาปลาอย่างน้อย 1 รายการ (price > 0)
      // ทำใน JS จาก docs ที่มีอยู่แล้ว — ไม่ query เพิ่ม
      let latestTs = null;
      allDocs.forEach(doc => {
        const d = doc.data();
        const ts = toDate(d.catchDate || d.date);
        if (!ts) return;
        const hasPrice = (d.fishList || []).some(f => (parseFloat(f.price) || 0) > 0);
        if (!hasPrice) return;
        if (!latestTs || ts > latestTs) latestTs = ts;
      });

      if (latestTs) {
        const y = latestTs.getFullYear();
        const m = latestTs.getMonth();
        const day = latestTs.getDate();
        const startDate = new Date(y, m, day, 0, 0, 0);
        const endDate = new Date(y, m, day, 23, 59, 59);
        resolvedDate = `${y}-${String(m + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        const filtered = allDocs.filter(doc => {
          const ts = toDate(doc.data().catchDate || doc.data().date);
          return ts && ts >= startDate && ts <= endDate;
        });
        snapshot = { forEach: (fn) => filtered.forEach(fn) };
      } else {
        // ไม่มี record ไหนมีราคาเลย — คืน data ว่าง ให้ client แสดง "ไม่พบข้อมูลราคา"
        snapshot = { forEach: () => {} };
      }
    } else if (date || month) {
      let startDate, endDate;
      if (date) {
        const [year, mon, day] = date.split('-').map(Number);
        startDate = new Date(year, mon - 1, day, 0, 0, 0);
        endDate = new Date(year, mon - 1, day, 23, 59, 59);
      } else {
        const [year, mon] = month.split('-').map(Number);
        startDate = new Date(year, mon - 1, 1);
        endDate = new Date(year, mon, 1);
      }

      const filtered = allDocs.filter(doc => {
        const ts = toDate(doc.data().catchDate || doc.data().date);
        return ts && ts >= startDate && ts <= endDate;
      });
      snapshot = { forEach: (fn) => filtered.forEach(fn) };
    }

    // Aggregate fish prices grouped by fish name
    const fishMap = new Map();

    snapshot.forEach((docSnapshot) => {
      const data = docSnapshot.data();
      const fishList = data.fishList || [];

      fishList.forEach((fish) => {
        const name = fish.name || fish.commonName || 'ไม่ระบุ';
        const price = parseFloat(fish.price) || 0;
        const weight = parseFloat(fish.weight) || 0;
        const count = parseInt(fish.count) || 0;

        if (!fishMap.has(name)) {
          fishMap.set(name, {
            name,
            localName: fish.localName || '',
            photo: null,
            prices: [],
            totalWeight: 0,
            totalCount: 0,
            recordCount: 0
          });
        }

        const entry = fishMap.get(name);
        if (!entry.photo && fish.photo) {
          entry.photo = fish.photo;
        }
        if (price > 0 && Number.isFinite(price)) {
          entry.prices.push(price);
        }
        if (Number.isFinite(weight)) {
          entry.totalWeight += weight;
        }
        entry.totalCount += count;
        entry.recordCount += 1;
      });
    });

    // Compute averages and filter to fish that have at least one price
    const results = [];
    fishMap.forEach((entry) => {
      if (entry.prices.length === 0) return;

      const avgPrice = entry.prices.reduce((a, b) => a + b, 0) / entry.prices.length;
      const avgPriceVal = isNaN(avgPrice) ? 0 : Math.round(avgPrice / 10) * 10;
      const minPriceVal = isNaN(Math.min(...entry.prices)) ? 0 : Math.min(...entry.prices);
      const maxPriceVal = isNaN(Math.max(...entry.prices)) ? 0 : Math.max(...entry.prices);
      // รูปเด่นที่ admin เลือกไว้ (exact match ตามชื่อปลา) มาก่อน ไม่มีค่อย fallback เป็นรูปแรกที่เจอ
      const featuredPhoto = featuredPhotos[entry.name];
      results.push({
        name: entry.name,
        localName: entry.localName || '',
        photo: featuredPhoto || entry.photo || null,
        avgPrice: avgPriceVal,
        minPrice: minPriceVal,
        maxPrice: maxPriceVal,
        totalWeight: isNaN(entry.totalWeight) ? 0 : Math.round(entry.totalWeight * 100) / 100,
        totalCount: entry.totalCount || 0,
        recordCount: entry.recordCount || 0
      });
    });

    // Sort by avgPrice descending, take top 10
    results.sort((a, b) => b.avgPrice - a.avgPrice);
    const top10 = results.slice(0, 30);

    return withCors(NextResponse.json({ success: true, data: top10, date: resolvedDate }));
  } catch (error) {
    console.error('Error fetching fish prices:', error);
    return withCors(NextResponse.json({ success: false, error: error.message }, { status: 500 }));
  }
}
