import { ensureFirebaseReady } from '@/lib/firebase-ready';
import { NextResponse } from 'next/server';
import { rateLimit, tooManyRequests, RATE_LIMITS } from '@/lib/rate-limit';
import { withCors, corsPreflightResponse } from '@/lib/cors';
import { getCachedFishingRecordsDocs } from '@/lib/fishing-records-cache';
import { getCachedFeaturedFishPhotos } from '@/lib/featured-fish-photos-cache';
import { bangkokYearMonth } from '@/lib/avg-income-per-fisher';
import { getFishCount, isExcludedOrPlaceholder } from '@/lib/firestore-helpers';
import { recordMatchesResearchDataset } from '@/lib/research-period';

export async function OPTIONS() {
  return corsPreflightResponse();
}

export async function GET(request) {
  await ensureFirebaseReady();
  const rl = rateLimit(request, { ...RATE_LIMITS.PUBLIC, key: 'fish-prices' });
  if (rl.limited) return tooManyRequests(rl);
  try {
    const { searchParams } = new URL(request.url);
    const month = searchParams.get('month'); // format: YYYY-MM
    const date = searchParams.get('date');   // format: YYYY-MM-DD (กรองเฉพาะวัน)
    const latest = searchParams.get('latest'); // '1' = หาวันล่าสุดที่มีข้อมูลราคา
    const requestedName = searchParams.get('name')?.trim();
    const fishOnly = searchParams.get('fishOnly') === '1';
    // series=N → คืนราคาเฉลี่ยรายเดือนย้อนหลัง N เดือน (นับรวมเดือนปัจจุบัน) ของปลาที่ระบุ
    // ใน request เดียว — เดิม dashboard ยิง 6 request ต่อการเลือกปลาหนึ่งชนิด
    const seriesMonths = Number.parseInt(searchParams.get('series') || '', 10);
    // above=N → รายการปลา (ราย fishList item) ที่ราคา/กก. สูงกว่า N พร้อม record id
    // สำหรับหน้า /fish-prices ให้ admin ไล่แก้ราคาที่กรอกผิด (เพดานจริงในพื้นที่ ~400–500)
    const aboveRaw = searchParams.get('above');
    const abovePrice = aboveRaw != null && aboveRaw !== '' ? Number(aboveRaw) : null;
    if (aboveRaw != null && aboveRaw !== '' && !(Number.isFinite(abovePrice) && abovePrice >= 0)) {
      return withCors(NextResponse.json({ success: false, error: 'Invalid above value' }, { status: 400 }));
    }

    if (month && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
      return withCors(NextResponse.json({ success: false, error: 'Invalid month format' }, { status: 400 }));
    }
    if (date && !/^\d{4}-(0[1-9]|1[0-2])-([0-2]\d|3[01])$/.test(date)) {
      return withCors(NextResponse.json({ success: false, error: 'Invalid date format' }, { status: 400 }));
    }

    // ดึงทุก records แล้ว filter ใน JS (รองรับทั้ง catchDate และ date field) — ใช้ cache 5 นาที
    // โหมด above= เป็นเครื่องมือตรวจแก้ข้อมูลของ admin — ต้องเห็นผลหลังแก้ทันที ไม่รอ cache 15 นาที
    const [allDocs, featuredPhotos] = await Promise.all([
      getCachedFishingRecordsDocs({ fresh: abovePrice != null }),
      getCachedFeaturedFishPhotos(),
    ]);

    // helper: แปลง raw date (Firestore Timestamp หรือ string) → Date | null
    const toDate = (raw) => {
      if (!raw) return null;
      const ts = raw.toDate ? raw.toDate() : new Date(raw);
      return isNaN(ts.getTime()) ? null : ts;
    };
    const bangkokDayKey = (value) => {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit',
      }).formatToParts(value);
      const part = (type) => parts.find(p => p.type === type)?.value;
      return `${part('year')}-${part('month')}-${part('day')}`;
    };

    const primaryDocs = allDocs.filter(doc => recordMatchesResearchDataset(doc.data()));

    if (abovePrice != null) {
      // มัธยฐานราคาต่อชนิดจากรายการที่ราคา ≤ เพดาน — ให้ผู้แก้เห็นว่าค่าปกติของชนิดนั้นคือเท่าไร
      const normalBySpecies = {};
      primaryDocs.forEach(doc => {
        (doc.data().fishList || []).forEach(fish => {
          const p = parseFloat(fish.price);
          if (p > 0 && p <= abovePrice) (normalBySpecies[(fish.name || fish.commonName || '').toString().trim()] ||= []).push(p);
        });
      });
      const median = (arr) => { const a = [...arr].sort((x, y) => x - y); const m = Math.floor(a.length / 2); return a.length ? (a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2) : null; };
      const items = [];
      primaryDocs.forEach(doc => {
        const data = doc.data();
        const ts = toDate(data.catchDate || data.date || data.timestamp);
        (data.fishList || []).forEach((fish, index) => {
          const price = parseFloat(fish.price);
          if (!(price > abovePrice)) return;
          const name = (fish.name || fish.commonName || '').toString().trim();
          const weight = parseFloat(fish.weight) || 0;
          items.push({
            recordId: doc.id,
            index,
            date: ts ? bangkokDayKey(ts) : null,
            fisherName: data.fisherInfo?.name || data.fisherName || null,
            verified: data.verified === true,
            name,
            localName: fish.localName || '',
            price,
            weight,
            count: getFishCount(fish),
            value: Math.round(price * weight * 100) / 100,
            speciesMedianPrice: median(normalBySpecies[name] || []),
          });
        });
      });
      items.sort((a, b) => b.price - a.price);
      return withCors(NextResponse.json({ success: true, above: abovePrice, count: items.length, data: items }));
    }

    if (Number.isInteger(seriesMonths) && seriesMonths > 0) {
      if (!requestedName) {
        return withCors(NextResponse.json({ success: false, error: 'series requires name' }, { status: 400 }));
      }
      const months = Math.min(seriesMonths, 36);
      const nowKey = bangkokYearMonth(new Date());
      const [nowY, nowM] = nowKey.split('-').map(Number);
      const keys = Array.from({ length: months }, (_, i) => {
        const d = new Date(Date.UTC(nowY, nowM - 1 - (months - 1 - i), 1));
        return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      });
      const pricesByMonth = Object.fromEntries(keys.map(k => [k, []]));
      primaryDocs.forEach(doc => {
        const data = doc.data();
        const ts = toDate(data.catchDate || data.date || data.timestamp);
        if (!ts) return;
        const key = bangkokYearMonth(ts);
        if (!pricesByMonth[key]) return;
        (data.fishList || []).forEach(fish => {
          const name = (fish.name || fish.commonName || '').toString().trim();
          if (name !== requestedName) return;
          const price = parseFloat(fish.price);
          if (Number.isFinite(price) && price > 0) pricesByMonth[key].push(price);
        });
      });
      const series = keys.map(key => {
        const prices = pricesByMonth[key];
        const avgPrice = prices.length ? Math.round((prices.reduce((a, b) => a + b, 0) / prices.length) * 100) / 100 : null;
        return { month: key, avgPrice, sampleCount: prices.length };
      });
      return withCors(NextResponse.json({ success: true, name: requestedName, series }));
    }

    let snapshot = { forEach: (fn) => primaryDocs.forEach(fn) };
    let resolvedDate = null; // วันที่จริงที่ใช้ (ISO YYYY-MM-DD) — คืนกลับใน response

    if (latest === '1') {
      // หาวันล่าสุดที่มี record ซึ่งมีราคาปลาอย่างน้อย 1 รายการ (price > 0)
      // ทำใน JS จาก docs ที่มีอยู่แล้ว — ไม่ query เพิ่ม
      let latestTs = null;
      primaryDocs.forEach(doc => {
        const d = doc.data();
        const ts = toDate(d.catchDate || d.date || d.timestamp);
        if (!ts) return;
        const hasPrice = (d.fishList || []).some(f => (parseFloat(f.price) || 0) > 0);
        if (!hasPrice) return;
        if (!latestTs || ts > latestTs) latestTs = ts;
      });

      if (latestTs) {
        resolvedDate = bangkokDayKey(latestTs);
        const filtered = primaryDocs.filter(doc => {
          const data = doc.data();
          const ts = toDate(data.catchDate || data.date || data.timestamp);
          return ts && bangkokDayKey(ts) === resolvedDate;
        });
        snapshot = { forEach: (fn) => filtered.forEach(fn) };
      } else {
        // ไม่มี record ไหนมีราคาเลย — คืน data ว่าง ให้ client แสดง "ไม่พบข้อมูลราคา"
        snapshot = { forEach: () => {} };
      }
    } else if (date || month) {
      const filtered = primaryDocs.filter(doc => {
        const data = doc.data();
        const ts = toDate(data.catchDate || data.date || data.timestamp);
        if (!ts) return false;
        return date ? bangkokDayKey(ts) === date : bangkokYearMonth(ts) === month;
      });
      snapshot = { forEach: (fn) => filtered.forEach(fn) };
    }

    // Aggregate fish prices grouped by fish name
    const fishMap = new Map();

    snapshot.forEach((docSnapshot) => {
      const data = docSnapshot.data();
      const fishList = data.fishList || [];

      fishList.forEach((fish) => {
        const name = (fish.name || fish.commonName || 'ไม่ระบุ').toString().trim();
        if (fishOnly && isExcludedOrPlaceholder(name)) return;
        if (requestedName && name !== requestedName) return;
        const price = parseFloat(fish.price) || 0;
        const weight = parseFloat(fish.weight) || 0;
        // ใช้ helper เดียวกับทั้งระบบ (รองรับ quantity และ default 1 เมื่อไม่ได้กรอก)
        // เดิม parseInt(fish.count) || 0 ทำให้ totalCount ต่ำกว่าหน้าอื่น
        const count = getFishCount(fish);

        if (!fishMap.has(name)) {
          fishMap.set(name, {
            name,
            localName: fish.localName || '',
            photo: null,
            prices: [],
            totalWeight: 0,
            totalCount: 0,
            // นับ record ไม่ซ้ำ (ระดับ doc) ไม่ใช่ต่อ fishList item — ให้คอลัมน์
            // "จำนวนบันทึก" ตรงกับความหมาย และ "น้ำหนักรวมเฉลี่ย" = น้ำหนักต่อบันทึกจริง
            recordIds: new Set()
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
        entry.recordIds.add(docSnapshot.id);
      });
    });

    // Compute averages and filter to fish that have at least one price
    const results = [];
    fishMap.forEach((entry) => {
      if (entry.prices.length === 0) return;

      const avgPrice = entry.prices.reduce((a, b) => a + b, 0) / entry.prices.length;
      const avgPriceVal = isNaN(avgPrice) ? 0 : Math.round(avgPrice * 100) / 100;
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
        recordCount: entry.recordIds.size,
        // จำนวนรายการที่มีราคา — ตัวหารของ avgPrice (ค่าเฉลี่ยแบบไม่ถ่วงน้ำหนัก)
        priceSampleCount: entry.prices.length
      });
    });

    // Sort by avgPrice descending, take top 10
    results.sort((a, b) => b.avgPrice - a.avgPrice);
    // การขอชื่อปลาเฉพาะเจาะจงต้องคืนผลเสมอ ไม่ควรถูกตัดเพราะอยู่นอก Top 30
    const top10 = requestedName ? results : results.slice(0, 30);

    return withCors(NextResponse.json({ success: true, data: top10, date: resolvedDate }));
  } catch (error) {
    console.error('Error fetching fish prices:', error);
    return withCors(NextResponse.json({ success: false, error: error.message }, { status: 500 }));
  }
}
