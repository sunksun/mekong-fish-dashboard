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
import { NextResponse } from 'next/server';
import { rateLimit, tooManyRequests } from '@/lib/rate-limit';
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
// CACHE_VERSION prefixes the key so a payload-shape/fetch fix (e.g. the pageSize
// bug that cached only 5 days) invalidates old docs without manual deletion.
const CACHE_VERSION = 'v2';
const cacheKey = (lat, lng, days) =>
  `${CACHE_VERSION}_${lat.toFixed(2)}_${lng.toFixed(2)}_${days}`;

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

const PROVIDER_URL = 'https://weather.googleapis.com/v1/forecast/days:lookup';
const PROVIDER_TIMEOUT_MS = 5000;

// Map one forecastDay (real schema — see the raw sample we captured) to our
// normalized daily entry. Guardrail: values are passed through as-is, no derived
// modeling. Daytime part is used for the headline precip/wind/condition (the
// user-facing "today's weather"); temps are day-level max/min.
function mapForecastDay(fd) {
  const day = fd.daytimeForecast || {};
  const displayDate = fd.displayDate || {};
  // displayDate is {year,month,day} (not a string) — build an ISO date.
  const iso =
    displayDate.year && displayDate.month && displayDate.day
      ? `${displayDate.year}-${String(displayDate.month).padStart(2, '0')}-${String(
          displayDate.day
        ).padStart(2, '0')}`
      : null;

  return {
    date: iso,
    tempMax: fd.maxTemperature?.degrees ?? null,
    tempMin: fd.minTemperature?.degrees ?? null,
    tempUnit: fd.maxTemperature?.unit || 'CELSIUS',
    precipitationProbability: day.precipitation?.probability?.percent ?? null,
    precipitationMm: day.precipitation?.qpf?.quantity ?? null,
    windSpeed: day.wind?.speed?.value ?? null,
    windUnit: day.wind?.speed?.unit || 'KILOMETERS_PER_HOUR',
    humidity: day.relativeHumidity ?? null,
    condition: day.weatherCondition?.description?.text || null,
    conditionType: day.weatherCondition?.type || null,
    // Base URI — the client appends theme + extension, e.g. `${iconBaseUri}.svg`
    // or `${iconBaseUri}_dark.svg` per Google's icon docs.
    iconBaseUri: day.weatherCondition?.iconBaseUri || null,
  };
}

// Fetch daily forecast from the Google Weather API and normalize. Throws on any
// upstream/quota/timeout error so the caller returns `unavailable` (HTTP 200).
async function fetchFromProvider(lat, lng, days) {
  const key = process.env.WEATHER_API_KEY;
  if (!key) {
    const err = new Error('WEATHER_API_KEY not configured');
    err.code = 'missing_api_key';
    throw err;
  }

  // pageSize defaults to 5 upstream — without it, days>5 silently returns only
  // the first 5 days. days is clamped to MAX_DAYS (7) <= the API max (10), so a
  // single page returns everything; no pagination needed.
  const url =
    `${PROVIDER_URL}?key=${encodeURIComponent(key)}` +
    `&location.latitude=${lat}&location.longitude=${lng}` +
    `&days=${days}&pageSize=${days}&unitsSystem=METRIC`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROVIDER_TIMEOUT_MS);
  let res;
  try {
    res = await fetch(url, { signal: controller.signal, cache: 'no-store' });
  } catch (e) {
    const err = new Error(`weather provider fetch failed: ${e.message}`);
    err.code = e.name === 'AbortError' ? 'provider_timeout' : 'provider_unreachable';
    throw err;
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    // 429 = quota; 403 = key invalid/API not enabled/billing; อื่น ๆ = upstream ล่ม
    const err = new Error(`weather provider HTTP ${res.status}`);
    err.code = `provider_http_${res.status}`;
    throw err;
  }
  const json = await res.json();
  const daily = (json.forecastDays || []).map(mapForecastDay);
  if (daily.length === 0) {
    const err = new Error('weather provider returned no days');
    err.code = 'provider_empty';
    throw err;
  }
  return { daily, timeZone: json.timeZone?.id || null };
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
    // reason เป็นรหัสสาเหตุอย่างเดียว ไม่มีค่า key หรือรายละเอียดลับปนออกไป
    console.error('[weather] upstream failed:', e.code || 'upstream_error', '-', e.message);
    return unavailable(e.code || 'upstream_error');
  }
}
