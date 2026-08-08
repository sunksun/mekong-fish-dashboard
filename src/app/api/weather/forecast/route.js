// GET /api/weather/forecast?lat=&lng=&days=
// Server-side proxy for the Google Weather API (WeatherNext). Public endpoint
// (landing page cards) — so it is rate-limited per IP and cached in Firestore so
// that, no matter the anonymous traffic, the upstream Weather API is hit only
// ~twice a day per location (single Chiang Khan point).
//
// GUARDRAILS (see memory finding-public-assets / ENSO lessons):
//   - Return provider values as-is. NO self-built model/regression on top.
//   - Fail gracefully: on any upstream/quota error return { success:false,
//     source:'unavailable' } with HTTP 200, so cards degrade instead of the
//     page erroring.
//
// NOTE: the actual upstream fetch + field mapping is a TODO below — it needs the
// real WEATHER_API_KEY (being set in Secret Manager) and the confirmed Google
// Weather API response schema. Everything around it (validation, rate-limit,
// cache read/write, error shape) is in place.
import { NextResponse } from 'next/server';
import { rateLimit, tooManyRequests, RATE_LIMITS } from '@/lib/rate-limit';
import { adminDb } from '@/lib/firebase-admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_DAYS = 7;
const CACHE_TTL_MS = 12 * 60 * 60 * 1000; // 12h — public, freshness not critical
const CACHE_COLLECTION = 'weatherCache';

// Public endpoint: rate-limit per IP, a bit tighter than the general PUBLIC
// preset. The real quota guard is the Firestore cache, not this.
const WEATHER_RL = { max: 20, windowMs: 60_000 };

function unavailable(reason) {
  // HTTP 200 on purpose — cards check `success` and degrade quietly.
  return NextResponse.json(
    { success: false, source: 'unavailable', reason },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
}

function parseParams(searchParams) {
  const lat = Number(searchParams.get('lat'));
  const lng = Number(searchParams.get('lng'));
  let days = parseInt(searchParams.get('days') || '3', 10);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) return { error: 'invalid lat' };
  if (!Number.isFinite(lng) || lng < -180 || lng > 180) return { error: 'invalid lng' };
  if (!Number.isFinite(days) || days < 1) days = 3;
  if (days > MAX_DAYS) days = MAX_DAYS;
  return { lat, lng, days };
}

// Round coords so nearby points share a cache entry (~1km at 2 decimals).
const cacheKey = (lat, lng, days) => `${lat.toFixed(2)}_${lng.toFixed(2)}_${days}`;

async function readCache(key) {
  if (!adminDb) return null;
  try {
    const snap = await adminDb.collection(CACHE_COLLECTION).doc(key).get();
    if (!snap.exists) return null;
    const data = snap.data();
    if (!data?.fetchedAt || Date.now() - data.fetchedAt > CACHE_TTL_MS) return null;
    return data.payload || null;
  } catch (e) {
    console.warn('[weather] cache read failed:', e.message);
    return null; // cache is best-effort; fall through to fetch
  }
}

async function writeCache(key, payload) {
  if (!adminDb) return;
  try {
    await adminDb
      .collection(CACHE_COLLECTION)
      .doc(key)
      .set({ payload, fetchedAt: Date.now() });
  } catch (e) {
    console.warn('[weather] cache write failed:', e.message);
  }
}

// TODO(weather-api): implement once WEATHER_API_KEY + response schema confirmed.
// Must return the normalized shape:
//   { location:{lat,lng}, daily:[{ date, tempMax, tempMin,
//       precipitationProbability, precipitationMm, windSpeed, condition, icon }] }
// or throw on any upstream/quota error (caller maps that to `unavailable`).
async function fetchFromProvider(lat, lng, days) {
  const key = process.env.WEATHER_API_KEY;
  if (!key) throw new Error('WEATHER_API_KEY not configured');
  throw new Error('fetchFromProvider not implemented yet');
}

export async function GET(request) {
  const rl = rateLimit(request, { ...WEATHER_RL, key: 'weather-forecast' });
  if (rl.limited) return tooManyRequests(rl);

  const { searchParams } = new URL(request.url);
  const { lat, lng, days, error } = parseParams(searchParams);
  if (error) {
    return NextResponse.json({ success: false, error }, { status: 400 });
  }

  const key = cacheKey(lat, lng, days);

  // 1) cache
  const cached = await readCache(key);
  if (cached) {
    return NextResponse.json(
      { success: true, source: 'cache', ...cached },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  // 2) upstream (guardrail: values as-is; graceful failure)
  try {
    const payload = await fetchFromProvider(lat, lng, days);
    const body = { location: { lat, lng }, fetchedAt: Date.now(), ...payload };
    await writeCache(key, body);
    return NextResponse.json(
      { success: true, source: 'google-weather', ...body },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (e) {
    console.error('[weather] upstream failed:', e.message);
    return unavailable('upstream_error');
  }
}
