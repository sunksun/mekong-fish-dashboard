/**
 * Landing page — aggregated data endpoint
 *
 * รวม 6 Firestore queries ที่หน้า landing เดิมเรียก client-side มาไว้ server-side
 * + cache ที่ Next.js layer 5 นาที
 *
 * ผลลัพธ์: ลด Firestore reads จาก ~1,400 reads/visitor เหลือ ~1 read/5min
 * (server ยิง Firestore แค่ครั้งเดียวต่อ cache window)
 *
 * GET /api/landing-data
 */

import { ensureFirebaseReady } from '@/lib/firebase-ready';
import { NextResponse } from 'next/server';
import { db } from '@/lib/firebase';
import {
  collection, getDocs, query, orderBy, limit as fbLimit,
} from 'firebase/firestore';
import { rateLimit, tooManyRequests, RATE_LIMITS } from '@/lib/rate-limit';
import { withCors, corsPreflightResponse } from '@/lib/cors';
import { getCachedFishingRecordsDocs } from '@/lib/fishing-records-cache';
import { buildWaterAlerts } from '@/lib/water-alerts';
import { formatThaiShort } from '@/lib/date-format';
import { getRecordDate, isVerified, isExcludedOrPlaceholder } from '@/lib/firestore-helpers';
import { recordMatchesResearchDataset } from '@/lib/research-period';
import { FAMILY_PALETTE, OTHER_FAMILY_COLOR } from '@/lib/fish-family-colors';
import {
  aggregateFishGalleryData,
  economicQuantityThreshold,
  isEconomicGallerySpecies,
} from '@/lib/fish-gallery';
import {
  IUCN_BOOK_COUNTS,
  normalizeIucnStatus,
  isThreatenedStatus,
  speciesDedupeKey,
  createPhotoUrlCollector,
} from '@/lib/iucn-conservation';

// Cache 15 นาที
export const revalidate = 900;

export async function OPTIONS() {
  return corsPreflightResponse();
}

export async function GET(request) {
  await ensureFirebaseReady();
  const rl = rateLimit(request, { ...RATE_LIMITS.PUBLIC, key: 'landing-data' });
  if (rl.limited) return tooManyRequests(rl);

  try {
    const [
      featuredSnap,
      speciesSnap,
      fullRecordsSnap,
      waterSnap,
      newsSnap,
      wisdomSnap,
      knowledgeSnap,
    ] = await Promise.all([
      getDocs(collection(db, 'featuredFishPhotos')),
      getDocs(collection(db, 'fish_species')),
      // Shared full-collection cache also feeds stats and threatened-fish alerts.
      getCachedFishingRecordsDocs(),
      getDocs(query(collection(db, 'waterLevels'), orderBy('date', 'desc'), orderBy('time', 'desc'), fbLimit(30))),
      getDocs(query(collection(db, 'newsArticles'), orderBy('publishedAt', 'desc'), fbLimit(10))),
      getDocs(query(collection(db, 'fishingWisdom'), orderBy('createdAt', 'desc'), fbLimit(3))),
      getDocs(query(collection(db, 'knowledgeArticles'), orderBy('createdAt', 'desc'), fbLimit(3))),
    ]);

    // ── Featured fish photos ─────────────────────────────────
    const featuredPhotos = {};
    featuredSnap.forEach(doc => {
      const d = doc.data();
      if (d.species && d.photoUrl) featuredPhotos[d.species] = d.photoUrl;
    });

    // ── Fish species lookup ─────────────────────────────────
    const speciesLookup = {};
    // Unique-species-per-status counts ("พบ x ชนิด" headers) — deduped by
    // scientific_name (case-insensitive) falling back to thai_name, per
    // speciesDedupeKey. Distinct from IUCN_BOOK_COUNTS (the printed field
    // guide's totals), which are fixed reference numbers, NOT derived from
    // Firestore doc counts.
    const databaseSpeciesCount = { CR: 0, EN: 0, VU: 0 };
    const iucnSeenKeys = { CR: new Set(), EN: new Set(), VU: new Set() };
    const iucnAllSpecies = { CR: [], EN: [], VU: [] };
    const familyMap = {}; // family -> Set<species>
    // Photo URLs per status, deduped across ALL sources (fishingRecords +
    // catalog) — populated incrementally below and after the fishingRecords
    // scan further down. See "photoCount" in the final response.
    const iucnPhotoCollectors = { CR: createPhotoUrlCollector(), EN: createPhotoUrlCollector(), VU: createPhotoUrlCollector() };

    speciesSnap.forEach(doc => {
      const data = doc.data();
      const name = (data.thai_name || data.common_name_thai || '').trim();
      const status = normalizeIucnStatus(data.iucn_status || data.conservation_status) || 'DD';
      const family = data.group || data.family_thai || 'วงศ์อื่นๆ';

      if (name) {
        speciesLookup[name] = {
          group: family,
          iucn_status: status,
          local_name: data.local_name || null,
          scientific_name: data.scientific_name || null,
        };
        if (!familyMap[family]) familyMap[family] = new Set();
        familyMap[family].add(name);
      }

      if (isThreatenedStatus(status)) {
        const dedupeKey = speciesDedupeKey(data);
        // Catalog photo (image_url or first of photos[]) — used as fallback only.
        // The primary photo comes from the latest fishingRecords entry (enriched below).
        const catalogPhoto = data.image_url
          || (Array.isArray(data.photos) && data.photos.length > 0 ? data.photos[0] : null)
          || null;
        iucnPhotoCollectors[status].add(data.image_url);
        if (Array.isArray(data.photos)) iucnPhotoCollectors[status].addAll(data.photos);

        // Only add each unique species once to the displayed list/count, even
        // if fish_species has duplicate docs for it (same scientific_name or
        // same thai_name with only whitespace/case differences).
        if (dedupeKey && !iucnSeenKeys[status].has(dedupeKey)) {
          iucnSeenKeys[status].add(dedupeKey);
          databaseSpeciesCount[status]++;
          iucnAllSpecies[status].push({
            thai_name: name,
            scientific_name: data.scientific_name || null,
            local_name: data.local_name || null,
            catalog_image_url: catalogPhoto,
            image_url: null, // filled after fishDataMap is built (latest catch photo)
            hasPhoto: false, // recomputed after enrichment below
          });
        }
      }
    });

    // จำนวนวงศ์/ชนิดในแคตตาล็อก fish_species (ใช้เป็น context เทียบกับการจับจริง)
    const totalCatalogFamilies = Object.keys(familyMap).length;
    const totalCatalogSpecies = Object.values(familyMap).reduce((s, set) => s + set.size, 0);
    // การ์ด "วงศ์ปลา" คำนวณจากการจับจริง (fishingRecords) ด้านล่าง หลังอ่าน allRecords
    // — ดู buildCaughtFamilies() ที่ตามหลัง allRecords

    // ── Fishing records → gallery + stats ────────────────────
    const allRecords = [];
    // ชาวประมงที่ "มีบันทึกจริง" — นับ distinct ตาม pattern เดียวกับ dashboard
    // (fisherInfo.id || userId): mobile ใช้ userId ของชาวประมง, web/FB ใช้ fisherInfo.id
    // ถ้ามี ไม่งั้น fallback userId (บัญชีผู้บันทึก). ต่างจากเดิมที่นับ users role=fisher
    // ซึ่งรวมบัญชีที่ยังไม่มีบันทึกด้วย
    const fisherIds = new Set();
    fullRecordsSnap.forEach(doc => {
      const data = doc.data();
      if (recordMatchesResearchDataset(data)) {
        allRecords.push({ id: doc.id, ...data });
        const fisherId = data.fisherInfo?.id || data.userId;
        if (fisherId) fisherIds.add(fisherId);
      }
    });
    const totalFishers = fisherIds.size;

    // ── การ์ด "วงศ์ปลาที่จับได้จริง" — นับจาก allRecords (การจับจริง) ไม่ใช่แคตตาล็อก ──
    // เกณฑ์เดียวกับ "การจับปลาทั้งหมด (ครั้ง)" = totalRecords: allRecords ผ่าน
    // recordMatchesResearchDataset แล้ว. นับ "ครั้ง" = จำนวน record ที่พบวงศ์นั้น
    // อย่างน้อย 1 ตัว (1 record ที่มีปลาวงศ์เดียวกัน 3 ตัว = 1 ครั้งของวงศ์นั้น)
    const totalCatches = allRecords.length; // = ตัวเลข "การจับปลาทั้งหมด (ครั้ง)"
    const caughtFamilyCatches = new Map();  // วงศ์ → จำนวนครั้ง (record)
    const caughtFamilySpecies = new Map();  // วงศ์ → Set<ชื่อชนิดที่จับได้จริง>
    for (const record of allRecords) {
      const fishList = record.fishData || record.fishList || [];
      if (!Array.isArray(fishList)) continue;
      const famsInRecord = new Set();
      for (const fish of fishList) {
        const name = (fish.species || fish.name || '').trim();
        // กรอง placeholder/excluded ให้ตรงกับ dashboard/analytics (เช่น ตัด "Palaemonidae"
        // ที่เป็นวงศ์กุ้ง ไม่ใช่ปลา) เพื่อให้จำนวนวงศ์สอดคล้องกับ "การจับปลาทั้งหมด (ครั้ง)"
        if (isExcludedOrPlaceholder(name)) continue;
        const family = speciesLookup[name]?.group; // group = family_thai
        if (!family) continue; // join วงศ์ไม่ติด → ไม่นับเข้าวงศ์ใด (สอดคล้อง 99.5% match)
        famsInRecord.add(family);
        if (!caughtFamilySpecies.has(family)) caughtFamilySpecies.set(family, new Set());
        caughtFamilySpecies.get(family).add(name);
      }
      for (const fam of famsInRecord) {
        caughtFamilyCatches.set(fam, (caughtFamilyCatches.get(fam) || 0) + 1);
      }
    }
    const FAMILY_CARD_LIMIT = 10;
    const sortedCaughtFamilies = [...caughtFamilyCatches.entries()]
      .map(([name, catches]) => ({ name, catches, speciesCount: caughtFamilySpecies.get(name)?.size || 0 }))
      .sort((a, b) => b.catches - a.catches);
    const totalCaughtFamilies = sortedCaughtFamilies.length;
    const fishFamilies = sortedCaughtFamilies
      .slice(0, FAMILY_CARD_LIMIT)
      .map((f, i) => ({
        name: f.name,
        count: f.catches,               // จำนวนครั้ง (record) — ตัวเลขหลักบนการ์ด
        speciesCount: f.speciesCount,   // จำนวนชนิดที่จับได้จริงในวงศ์นั้น
        percentage: totalCatches > 0 ? parseFloat(((f.catches / totalCatches) * 100).toFixed(1)) : 0,
        // การ์ดเกินจำนวนสีใน palette (8) → วนสีกลับ ไม่ให้สีหาย (undefined)
        color: FAMILY_PALETTE[i % FAMILY_PALETTE.length] || OTHER_FAMILY_COLOR,
      }));
    const hiddenCaughtFamilies = sortedCaughtFamilies.slice(FAMILY_CARD_LIMIT);
    const fishFamiliesMeta = {
      basis: 'caught',                  // ระบุชัดว่านับจากการจับจริง
      totalFamilies: totalCaughtFamilies, // วงศ์ที่จับได้จริง (เช่น 25)
      totalCatches,                     // = การจับปลาทั้งหมด (ครั้ง)
      shownFamilies: fishFamilies.length,
      hiddenFamilies: hiddenCaughtFamilies.length,
      hiddenCatches: hiddenCaughtFamilies.reduce((s, f) => s + f.catches, 0),
      // context: ทะเบียนแคตตาล็อกมีกี่วงศ์/ชนิด (ไว้เทียบ ไม่ใช่ตัวเลขหลัก)
      totalCatalogFamilies,
      totalCatalogSpecies,
    };

    const verifiedRecords = allRecords.filter(r => r.verified === true);
    const allSpecies = aggregateFishGalleryData(verifiedRecords, speciesLookup);
    const totalValue = verifiedRecords.reduce(
      (sum, record) => sum + (Number(record.totalValue) || 0),
      0
    );
    let earliestDate = null;
    let latestDate = null;

    // ── Enrich threatened species with their LATEST photo from fishingRecords ──
    // Priority for the IUCN photo strips: newest catch photo → catalog photo → icon (null).
    //
    // The same full-collection snapshot feeds the gallery, headline stats, and this
    // threatened-species pass, so rare CR/EN/VU photos remain discoverable regardless
    // of when their records were created.
    const threatenedNames = new Set(
      [...iucnAllSpecies.CR, ...iucnAllSpecies.EN, ...iucnAllSpecies.VU].map(s => s.thai_name)
    );
    const threatenedPhotoMap = new Map(); // name -> { url, dateMs }

    // ── Rare-fish alerts (landing-page notification bell) ────
    // Threatened species (CR/EN/VU) caught within the last 30 days.
    // Reuses the same full-scan pass below — no extra Firestore read.
    const STATUS_THAI = { CR: 'ใกล้สูญพันธุ์อย่างยิ่ง', EN: 'ใกล้สูญพันธุ์', VU: 'เสี่ยงต่อการสูญพันธุ์' };
    const thirtyDaysAgoMs = Date.now() - 30 * 24 * 60 * 60 * 1000;
    const rareFishAlerts = [];

    // Full-collection scan: needed both for threatened photos (rare species caught
    // long ago fall outside the 300-record window) AND for the headline stats
    // (total records / weight / verified count) which must reflect the WHOLE dataset,
    // not just the 300 most-recent gallery records.
    let fullTotalRecords = 0;
    let fullVerifiedCount = 0;
    let fullTotalWeight = 0;
    fullRecordsSnap.forEach(doc => {
      const record = doc.data();
      if (!recordMatchesResearchDataset(record)) return;
      fullTotalRecords++;
      // Weight totals cover ALL records (matches the fishing/records dashboard);
      // verified count is tracked separately.
      fullTotalWeight += Number(record.totalWeight) || 0;
      const verified = isVerified(record);
      if (verified) fullVerifiedCount++;
      // Threatened-species photos only come from verified records
      if (!verified) return;
      // The landing-page date range represents the complete verified dataset,
      // not the 300-record gallery window. getRecordDate supports both the web
      // (`catchDate`) and mobile (`date`) schemas, plus the legacy `timestamp`.
      const recordDate = getRecordDate(record);
      if (recordDate) {
        if (!earliestDate || recordDate < earliestDate) earliestDate = recordDate;
        if (!latestDate || recordDate > latestDate) latestDate = recordDate;
      }
      // fishData is the dashboard's field name, fishList is the mobile app's —
      // exactly one is populated per doc, never both, so this fallback is safe.
      const fishList = record.fishData || record.fishList || [];
      if (!Array.isArray(fishList)) return;
      const rawDate = record.catchDate || record.date;
      const dateMs = rawDate
        ? (rawDate.toDate ? rawDate.toDate().getTime() : new Date(rawDate).getTime())
        : 0;
      fishList.forEach((fish, idx) => {
        const name = (fish.species || fish.name || '').trim();
        if (!threatenedNames.has(name)) return;
        const photo = fish.photo || null;
        if (photo) {
          const existing = threatenedPhotoMap.get(name);
          // Keep the photo from the most recent catch date
          if (!existing || dateMs > existing.dateMs) {
            threatenedPhotoMap.set(name, { url: photo, dateMs: Number.isFinite(dateMs) ? dateMs : 0 });
          }
          // Photo-COUNT (distinct from the single cover photo above) tallies
          // every unique verified catch photo for this species' status —
          // used for the "มีภาพ x ภาพ" header, not just the newest one.
          const status = speciesLookup[name]?.iucn_status;
          if (status && iucnPhotoCollectors[status]) {
            iucnPhotoCollectors[status].add(photo);
          }
        }

        if (dateMs >= thirtyDaysAgoMs) {
          const status = speciesLookup[name]?.iucn_status;
          if (status && STATUS_THAI[status]) {
            const count = Number(fish.quantity || fish.count) || 1;
            rareFishAlerts.push({
              id: `rare-fish-${doc.id}-${idx}`,
              type: 'rare-fish',
              severity: status === 'CR' ? 'critical' : 'warning',
              title: `ตรวจพบปลาหายาก: ${name} (${STATUS_THAI[status]})`,
              detail: `${count} ตัว · ${new Date(dateMs).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' })}`,
              timestamp: dateMs,
            });
          }
        }
      });
    });

    for (const status of ['CR', 'EN', 'VU']) {
      for (const sp of iucnAllSpecies[status]) {
        const latestRecordPhoto = threatenedPhotoMap.get(sp.thai_name)?.url || null;
        sp.image_url = latestRecordPhoto || sp.catalog_image_url || null;
        sp.hasPhoto = Boolean(sp.image_url);
      }
    }

    // Photo counts per status ("มีภาพ x ภาพ") — unique real photo URLs across
    // fishingRecords catches (verified only) AND fish_species catalog images,
    // deduped so a photo appearing in both sources counts once. NOT the same
    // as counting species that have a photo (databaseSpeciesCount handles the
    // species-count side); this is the raw photo-URL count.
    const iucnPhotoCount = {
      CR: iucnPhotoCollectors.CR.size,
      EN: iucnPhotoCollectors.EN.size,
      VU: iucnPhotoCollectors.VU.size,
    };

    // ── ชนิดปลาที่จับได้จริง (ตัดกุ้งและชื่อที่ไม่ระบุชนิด เช่น "ไม่ทราบชื่อปลา") ──
    // ใช้เกณฑ์เดียวกับการนับชนิดในบทความ (isExcludedOrPlaceholder) เพื่อให้แกลเลอรี
    // และการ์ด IUCN นับเฉพาะปลา ไม่ปนกุ้ง/ชื่อ placeholder
    const caughtFishSpecies = allSpecies.filter(f => !isExcludedOrPlaceholder(f.species));
    // การ์ด IUCN (ตัวเลขหลัก): จำนวนชนิดที่ "จับได้จริง" ในแต่ละสถานภาพ
    const iucnCaughtCount = { CR: 0, EN: 0, VU: 0 };
    for (const f of caughtFishSpecies) {
      const st = normalizeIucnStatus(f.iucn_status);
      if (st in iucnCaughtCount) iucnCaughtCount[st]++;
    }

    // ── Economic-fish threshold (top 20% by quantity) ────────
    const gallerySpecies = caughtFishSpecies.filter(f => f.photosWithDates.length > 0);
    const quantityThreshold = economicQuantityThreshold(gallerySpecies);

    const fishGallery = gallerySpecies
      .sort((a, b) => {
        const dA = a.latestCatchDate ? new Date(a.latestCatchDate) : new Date(0);
        const dB = b.latestCatchDate ? new Date(b.latestCatchDate) : new Date(0);
        return dB - dA;
      })
      .map((fish, index) => {
        const featuredPhoto = featuredPhotos[fish.species];
        const displayPhoto = featuredPhoto || fish.photosWithDates[0]?.url;
        const displayPhotoEntry = featuredPhoto
          ? null
          : fish.photosWithDates.find(p => p.url === displayPhoto);
        return {
          id: index + 1,
          imageUrl: displayPhoto,
          thai_name: fish.species,
          local_name: fish.local_name,
          scientific_name: fish.scientific_name || '-',
          family_thai: fish.family || '-',
          iucn_status: fish.iucn_status,
          totalQuantity: fish.quantity,
          totalWeight: fish.weight.toFixed(1),
          totalValue: fish.estimatedValue,
          // Economic fish:
          // top 20% by quantity
          // and estimatedValue > 0
          isEconomicFish: isEconomicGallerySpecies(fish, quantityThreshold),
          photoCount: fish.photosWithDates.length,
          photos: fish.photosWithDates.map(p => p.url),
          photosWithDates: fish.photosWithDates,
          latestCatchDate: fish.latestCatchDate,
          displayCatchDate: displayPhotoEntry?.date || null,
        };
      });

    // ── Water levels ─────────────────────────────────────────
    const waterRecords = [];
    waterSnap.forEach(doc => {
      const d = doc.data();
      waterRecords.push({
        id: doc.id,
        date: d.date,
        time: d.time,
        currentLevel: d.currentLevel || 0,
        rainfall: parseFloat(d.rainfall) || 0,
        station: d.station || d.location || null,
      });
    });
    waterRecords.reverse(); // เก่า -> ใหม่

    let waterLevel = null;
    if (waterRecords.length >= 2) {
      const latest = waterRecords[waterRecords.length - 1];
      const previous = waterRecords[waterRecords.length - 2];
      const change = latest.currentLevel - previous.currentLevel;
      let trend = 'stable';
      if (change > 0.05) trend = 'rising';
      else if (change < -0.05) trend = 'falling';
      waterLevel = {
        current: latest.currentLevel,
        previous: previous.currentLevel,
        change,
        trend,
        date: latest.date,
      };
    } else if (waterRecords.length === 1) {
      waterLevel = {
        current: waterRecords[0].currentLevel,
        previous: 0,
        change: 0,
        trend: 'stable',
        date: waterRecords[0].date,
      };
    }

    const waterChart = waterRecords.map(r => {
      const dateObj = new Date(r.date);
      return {
        date: r.date,
        displayDate: `${dateObj.getDate()}/${dateObj.getMonth() + 1}`,
        level: r.currentLevel,
        rainfall: r.rainfall,
      };
    });

    // ── Water-level alerts (landing-page notification bell) ──
    // ใช้ helper กลาง buildWaterAlerts() ตัวเดียวกับกระดิ่ง Dashboard (topbar-alerts.js)
    // เพื่อให้ทั้งสองหน้าได้ water critical/warning/rapid-rise/rainfall ด้วยเกณฑ์เดียวกัน
    // (ก่อนหน้านี้ Landing มีแค่ water-critical ทำให้จำนวนแจ้งเตือนไม่ตรงกับ Dashboard)
    //
    // Dashboard ดึง waterLevels 14 records ล่าสุด (date desc) — cap ให้ตรงกันก่อนส่งเข้า helper
    const waterAlertRecords = waterRecords
      .slice()
      .reverse() // waterRecords ถูก reverse เป็น เก่า->ใหม่ ด้านบน; reverse กลับเป็น ใหม่->เก่า
      .slice(0, 14)
      .map(r => {
        const dt = new Date(r.date);
        return {
          id: r.id,
          date: dt,
          dateLabel: formatThaiShort(dt),
          level: parseFloat(r.currentLevel),
          rain: parseFloat(r.rainfall),
          station: r.station || 'เชียงคาน', // เผื่อรองรับหลายสถานีในอนาคต (schema: waterLevels.station)
        };
      });
    const waterAlerts = buildWaterAlerts(waterAlertRecords);

    const alerts = [...waterAlerts, ...rareFishAlerts].sort((a, b) => b.timestamp - a.timestamp);

    // ── News ────────────────────────────────────────────────
    const newsArticles = [];
    newsSnap.forEach(doc => {
      const d = doc.data();
      newsArticles.push({
        id: doc.id,
        title: d.title || '',
        summary: d.summary || '',
        category: d.category || 'ทั่วไป',
        image: d.image || null,
        date: d.date || '',
        autoGenerated: d.autoGenerated || false,
        isPinned: d.isPinned || false,
      });
    });
    newsArticles.sort((a, b) => {
      if (a.isPinned !== b.isPinned) return b.isPinned ? 1 : -1;
      return 0;
    });

    // ── Wisdom ──────────────────────────────────────────────
    const wisdomItems = [];
    wisdomSnap.forEach(doc => {
      const d = doc.data();
      if (d.status === 'active' || !d.status) {
        wisdomItems.push({ id: doc.id, ...d });
      }
    });

    // ── Knowledge Articles ───────────────────────────────────
    const knowledgeArticles = [];
    knowledgeSnap.forEach(doc => {
      const d = doc.data();
      if (d.status && d.status !== 'published') return; // กันไว้เผื่ออนาคตมี draft
      knowledgeArticles.push({
        id: doc.id,
        title: d.title || '',
        summary: d.summary || '',
        category: d.category || 'อื่นๆ',
        tags: Array.isArray(d.tags) ? d.tags : [],
        authorName: d.authorName || '',
        image: d.image || null,
        createdAt: d.createdAt?.toDate ? d.createdAt.toDate().toISOString() : null,
      });
    });

    return withCors(NextResponse.json({
      success: true,
      generatedAt: new Date().toISOString(),
      stats: {
        // Headline stats use the full primary-study subset, not a recent-record window.
        totalRecords: fullTotalRecords,
        totalWeight: parseFloat(fullTotalWeight.toFixed(1)),
        totalValue: parseFloat(totalValue.toFixed(1)),
        verifiedCount: fullVerifiedCount,
        totalFishers,
      },
      dateRange: {
        earliest: earliestDate?.toISOString() || null,
        latest: latestDate?.toISOString() || null,
      },
      iucn: {
        // bookCount: fixed reference totals from the printed field guide —
        // NEVER derived from Firestore, must not change as records are added.
        bookCount: IUCN_BOOK_COUNTS,
        // caughtCount: ชนิดปลาที่จับได้จริงในชุดข้อมูลวิจัย จำแนกตามสถานภาพ (ตัวเลขหลักบนการ์ด)
        caughtCount: iucnCaughtCount,
        // count: unique species actually found in fish_species right now
        // (deduped via speciesDedupeKey — see src/lib/iucn-conservation.js).
        count: databaseSpeciesCount,
        // photoCount: unique real photo URLs (fishingRecords + catalog, deduped).
        photoCount: iucnPhotoCount,
        species: iucnAllSpecies,
      },
      fishFamilies,
      fishFamiliesMeta,
      fishGallery,
      // ชนิดปลาที่มีภาพ / ชนิดปลาที่จับได้จริงทั้งหมด (ไม่นับกุ้งและชื่อไม่ระบุชนิด)
      fishGalleryMeta: {
        withPhoto: gallerySpecies.length,
        totalCaughtSpecies: caughtFishSpecies.length,
      },
      waterLevel,
      waterChart,
      newsArticles: newsArticles.slice(0, 3),
      wisdomItems: wisdomItems.slice(0, 3),
      knowledgeArticles: knowledgeArticles.slice(0, 3),
      alerts,
    }));
  } catch (error) {
    console.error('landing-data error:', error);
    return withCors(NextResponse.json(
      { success: false, error: error.message },
      { status: 500 }
    ));
  }
}
