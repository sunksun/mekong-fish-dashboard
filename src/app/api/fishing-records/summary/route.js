import { ensureFirebaseReady } from '@/lib/firebase-ready';
import { NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import { requireAuth } from '@/lib/api-auth';
import { rateLimit, tooManyRequests, RATE_LIMITS } from '@/lib/rate-limit';
import { bangkokMonthKey, bangkokYear, buildSpeciesResolver, monthCoverage } from '@/lib/research-report-helpers';
import { PRIMARY_STUDY_YEAR, recordMatchesResearchDataset } from '@/lib/research-period';
import { getFishingGear } from '@/lib/fishing-gear';
import { normalizeIucnStatus } from '@/lib/iucn-conservation';

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/fishing-records/summary
//
// Minimal, PII-free aggregation source for the client-side report pages
// (Trends / Correlation / Forecast). These pages used to query the
// `fishingRecords` collection directly with the client SDK, which shipped the
// FULL document (userId, recordedBy, location.coordinates, ...) to the browser.
// This endpoint reads with the Admin SDK on the server and returns ONLY the
// fields the reports consume, including canonical species/spot identifiers and
// Bangkok calendar keys. Personal and precise-location fields are omitted.
//
// Auth: any signed-in Firebase user (no role check) — see requireAuth.
// ─────────────────────────────────────────────────────────────────────────────

// Compute a record's calendar YEAR in Thailand time (Asia/Bangkok, UTC+7).
//
// WHY THIS EXISTS — do not "simplify" to ts.getFullYear():
// The report pages historically compute the year in the BROWSER, i.e. the
// user's local timezone (this project is Thai → UTC+7). This route runs on the
// server, where Firebase App Hosting / Cloud Run defaults to UTC (no TZ set).
// getFullYear() on the server would therefore bucket a catch made at, say,
// 2026-01-01T03:00+07:00 (= 2025-12-31T20:00Z) into 2025 — one year off from
// what the client showed. We use the built-in Intl formatter (no extra
// dependency; date-fns-tz is NOT installed) to pin the boundary to Bangkok.
// Mirror of getRecordDate() in @/lib/firestore-helpers — kept inline here so the
// server response matches exactly what the reports compute today.
// Admin SDK Timestamps expose toDate() just like the client SDK.
function getRecordDate(data) {
  if (!data) return null;
  const raw = data.catchDate || data.date || data.timestamp;
  if (!raw) return null;

  if (typeof raw.toDate === 'function') {
    const d = raw.toDate();
    return isNaN(d.getTime()) ? null : d;
  }

  const d = new Date(raw);
  return isNaN(d.getTime()) ? null : d;
}

// Mirror of getFishName() — trims and falls back to name || commonName.
function getFishName(fish) {
  if (!fish) return 'ไม่ระบุ';
  return (fish.name || fish.commonName || 'ไม่ระบุ').toString().trim();
}

// Research summaries must not invent one fish when count/quantity is absent.
function getFishCount(fish) {
  if (!fish) return 0;
  const v = fish.count ?? fish.quantity;
  if (v === '' || v == null) return null;
  const parsed = Number(v);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

// น้ำหนักเป็นค่าที่ไม่บังคับกรอกในแอปมือถือ
//
// เดิมฟังก์ชันนี้คืน 0 เมื่อไม่มีน้ำหนัก ทำให้ปลาที่ไม่ได้ชั่งถูกนับเป็น "หนัก 0 กก."
// ผลคือน้ำหนักรวมต่ำกว่าความจริง และน้ำหนักเฉลี่ยต่อตัว (น้ำหนักรวม ÷ จำนวนตัว)
// ต่ำกว่าความจริงเสมอ เพราะตัวหารนับปลาที่ยังไม่ได้ชั่งเข้าไปด้วย
//
// ตอนนี้แยก "ไม่มีข้อมูล" (null) ออกจาก "ชั่งแล้วได้ 0" อย่างชัดเจน
// ผู้เรียกต้องตัดสินใจเองว่าจะรวมหรือไม่รวม และต้องรายงานจำนวนที่ไม่มีข้อมูลด้วย
function getFishWeight(fish) {
  if (!fish) return null;
  const raw = fish.weight;
  if (raw === '' || raw == null) return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

export async function GET(request) {
  await ensureFirebaseReady();
  const rl = rateLimit(request, { ...RATE_LIMITS.AUTHENTICATED, key: 'fishing-records-summary' });
  if (rl.limited) return tooManyRequests(rl);

  // Require a valid Firebase Auth token (any role).
  const auth = await requireAuth(request);
  if (auth instanceof NextResponse) return auth;

  try {
    if (!adminDb) {
      return NextResponse.json(
        { success: false, error: 'Server not configured for data access' },
        { status: 500 }
      );
    }

    const { searchParams } = new URL(request.url);
    const year = searchParams.get('year') || String(PRIMARY_STUDY_YEAR);
    if (year !== String(PRIMARY_STUDY_YEAR)) {
      return NextResponse.json({ success: false, error: 'รายงานหลักรองรับข้อมูลปี พ.ศ. 2569 เท่านั้น' }, { status: 400 });
    }

    // Read all records with the Admin SDK (bypasses Firestore rules on the server).
    // No default limit — reports need the full series (avoids the /api/water-levels
    // and fishing-records GET default-limit=10 class of silent-truncation bug).
    const [snapshot, speciesSnapshot, spotsSnapshot] = await Promise.all([
      adminDb.collection('fishingRecords').get(),
      adminDb.collection('fish_species').get(),
      adminDb.collection('fishingSpots').get(),
    ]);
    const resolveSpecies = buildSpeciesResolver(speciesSnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
    // speciesId → สถานะ IUCN (normalize แล้ว; '' ถ้าไม่มีข้อมูล)
    // ใช้สำหรับให้รายงานเน้นปลาเชิงอนุรักษ์ (CR/EN/VU/NT) ที่จับได้ไม่บ่อยแต่สำคัญ
    const iucnById = new Map();
    speciesSnapshot.docs.forEach(doc => {
      const d = doc.data();
      iucnById.set(doc.id, normalizeIucnStatus(d.iucn_status || d.conservation_status) || '');
    });
    const spotsByName = new Map();
    spotsSnapshot.docs.forEach(doc => {
      const name = String(doc.data().spotName || '').trim();
      if (!name) return;
      if (!spotsByName.has(name)) spotsByName.set(name, { id: doc.id, name });
      else spotsByName.set(name, null);
    });

    const data = [];
    let unverified = 0, invalidDate = 0, excludedOutsideStudy = 0, unmatchedSpecies = 0, missingSpot = 0, fractionalCounts = 0, invalidCounts = 0;
    // นับเชิงพรรณนาของเครื่องมือ — ไม่ได้ใช้คำนวณดัชนีใด ๆ แล้ว
    let gillnetRecords = 0, gillnetMissingLengthRecords = 0, nonGillnetRecords = 0;
    // รายการปลาที่ไม่ได้บันทึกน้ำหนัก — ต้องรายงานเพราะมีผลต่อน้ำหนักเฉลี่ยต่อตัว
    let missingWeightEntries = 0, missingWeightFishCount = 0;
    snapshot.forEach((docSnap) => {
      const d = docSnap.data();
      const ts = getRecordDate(d);
      if (!ts) { invalidDate++; return; }
      if (!recordMatchesResearchDataset(d)) { excludedOutsideStudy++; return; }
      if (d.verified !== true) { unverified++; return; }

      // Server-side year filter, using Bangkok-local year (see getBangkokYear)
      // so the boundary matches what the client browser computed historically.
      if (year && bangkokYear(ts) !== String(year)) return;

      const fishList = (d.fishList || []).flatMap((f) => {
        const resolved = resolveSpecies(f);
        if (!resolved.speciesId) unmatchedSpecies++;
        const count = getFishCount(f);
        if (count === null) {
          invalidCounts++;
          return [];
        }
        if (!Number.isInteger(count)) fractionalCounts++;
        const minLength = Number(f.minLength);
        const maxLength = Number(f.maxLength);
        const weight = getFishWeight(f);
        if (weight === null) {
          missingWeightEntries++;
          missingWeightFishCount += count;
        }
        return [{
          speciesId: resolved.speciesId,
          name: resolved.name || getFishName(f),
          iucn: resolved.speciesId ? (iucnById.get(resolved.speciesId) || '') : '',
          count,
          weight,
          // จำนวนตัวที่ "ชั่งน้ำหนักแล้ว" — ใช้เป็นตัวหารของน้ำหนักเฉลี่ยต่อตัว
          weighedCount: weight === null ? 0 : count,
          minLength: Number.isFinite(minLength) && minLength > 0 ? minLength : null,
          maxLength: Number.isFinite(maxLength) && maxLength > 0 ? maxLength : null,
        }];
      });

      const gear = getFishingGear(d);
      if (gear.gearFamily === 'gillnet') {
        gillnetRecords++;
        if (gear.totalDeployedLengthMeters === null) gillnetMissingLengthRecords++;
      } else nonGillnetRecords++;
      const rawSpotName = String(d.location?.spotName || '').trim();
      const matchedSpot = spotsByName.get(rawSpotName);
      const spotId = String(d.spotId || d.location?.spotId || matchedSpot?.id || '').trim() || null;
      const spotName = matchedSpot?.name || rawSpotName || 'ไม่ระบุจุด';
      if (!spotId) missingSpot++;

      // date as ISO string; getRecordDate on the client accepts an ISO string.
      data.push({
        id: docSnap.id,
        date: ts.toISOString(),
        month: bangkokMonthKey(ts),
        spotId,
        spotName,
        fishList,
        gear: {
          family: gear.gearFamily,
          name: gear.gearName,
          totalDeployedLengthMeters: gear.totalDeployedLengthMeters,
          netDepthMeters: gear.netDepthMeters,
          netDepthPlausible: gear.netDepthPlausible,
          meshSizesCm: gear.meshSizesCm,
        },
      });
    });

    // Response contains report-safe identifiers and aggregates — no userId,
    // recordedBy, location, fisher PII, payment, verified, or source fields.
    return NextResponse.json({
      success: true,
      data,
      quality: {
        sourceRecords: snapshot.size,
        includedVerifiedRecords: data.length,
        unverified,
        invalidDate,
        excludedOutsideStudy,
        unmatchedSpecies,
        missingSpot,
        fractionalCounts,
        invalidCounts,
        missingWeightEntries,
        missingWeightFishCount,
        gillnetRecords,
        gillnetMissingLengthRecords,
        nonGillnetRecords,
        coverage: monthCoverage(data.map(row => row.month)),
      },
    });
  } catch (error) {
    console.error('Error fetching fishing records summary:', error);
    return NextResponse.json(
      { success: false, error: 'ไม่สามารถโหลดข้อมูลสรุปการจับปลาได้' },
      { status: 500 }
    );
  }
}
