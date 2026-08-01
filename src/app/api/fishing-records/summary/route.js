import { NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import { requireAuth } from '@/lib/api-auth';
import { rateLimit, tooManyRequests, RATE_LIMITS } from '@/lib/rate-limit';

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/fishing-records/summary
//
// Minimal, PII-free aggregation source for the client-side report pages
// (Trends / Correlation / Forecast). These pages used to query the
// `fishingRecords` collection directly with the client SDK, which shipped the
// FULL document (userId, recordedBy, location.coordinates, ...) to the browser.
// This endpoint reads with the Admin SDK on the server and returns ONLY the
// three fields the reports actually consume: { date, fishList:[{name,count,weight}] }.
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
const BANGKOK_YEAR = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Bangkok',
  year: 'numeric',
});
function getBangkokYear(date) {
  return BANGKOK_YEAR.format(date);
}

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

// Mirror of getFishCount() — coerces to number the same safe way the reports
// rely on (avoids the "5"+3 string-concat class of bug).
function getFishCount(fish) {
  if (!fish) return 0;
  const v = fish.count ?? fish.quantity ?? 1;
  return typeof v === 'number' ? v : (parseInt(v) || 1);
}

// Weight is optional on mobile records. Match CorrelationReportContent EXACTLY,
// which sums weight inline as `parseFloat(f.weight) || 0` (NOT via the
// getFishWeight helper — that helper is never called by the reports). So a
// missing/undefined/null/unparseable weight yields 0, and the record is still
// counted; nothing is filtered out on account of weight.
function getFishWeight(fish) {
  if (!fish) return 0;
  return parseFloat(fish.weight) || 0;
}

export async function GET(request) {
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
    const year = searchParams.get('year'); // optional, e.g. "2026"

    // Read all records with the Admin SDK (bypasses Firestore rules on the server).
    // No default limit — reports need the full series (avoids the /api/water-levels
    // and fishing-records GET default-limit=10 class of silent-truncation bug).
    const snapshot = await adminDb.collection('fishingRecords').get();

    const data = [];
    snapshot.forEach((docSnap) => {
      const d = docSnap.data();
      const ts = getRecordDate(d);
      if (!ts) return;

      // Server-side year filter, using Bangkok-local year (see getBangkokYear)
      // so the boundary matches what the client browser computed historically.
      if (year && getBangkokYear(ts) !== String(year)) return;

      const fishList = (d.fishList || []).map((f) => ({
        name: getFishName(f),
        count: getFishCount(f),
        weight: getFishWeight(f),
      }));

      // date as ISO string; getRecordDate on the client accepts an ISO string.
      data.push({ date: ts.toISOString(), fishList });
    });

    // Response contains ONLY { date, fishList:[{name,count,weight}] } — no userId,
    // recordedBy, location, fisher PII, payment, verified, or source fields.
    return NextResponse.json({ success: true, data });
  } catch (error) {
    console.error('Error fetching fishing records summary:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to fetch fishing records summary', message: error.message },
      { status: 500 }
    );
  }
}
