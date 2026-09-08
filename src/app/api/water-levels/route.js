import { NextResponse } from 'next/server';
import { rateLimit, tooManyRequests, RATE_LIMITS } from '@/lib/rate-limit';
import { withCors, corsPreflightResponse } from '@/lib/cors';
import { logger } from '@/lib/logger';

export async function OPTIONS() {
  return corsPreflightResponse();
}

// Enable caching with revalidation every 5 minutes (300 seconds)
export const revalidate = 300;

/**
 * Map a Firestore REST document into our flat record shape.
 */
function mapWaterLevelDoc(doc) {
  const fields = doc.fields || {};
  const number = (field) => {
    if (!field) return null;
    const raw = field.doubleValue ?? field.integerValue;
    if (raw === undefined || raw === null || raw === '') return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : null;
  };
  return {
    id: doc.name.split('/').pop(),
    date: fields.date?.stringValue || '',
    time: fields.time?.stringValue || '',
    waterLevel: number(fields.currentLevel) ?? number(fields.waterLevel),
    waterChange: number(fields.change) ?? number(fields.waterChange),
    rainfall: number(fields.rainfall),
    station: fields.station?.stringValue || '',
    location: fields.location?.stringValue || ''
  };
}

/**
 * Sort records by date and time descending (in memory).
 */
function sortByDateTimeDesc(records) {
  return records.sort((a, b) => {
    const dateCompare = b.date.localeCompare(a.date);
    if (dateCompare !== 0) return dateCompare;
    return b.time.localeCompare(a.time);
  });
}

/**
 * Fetch a single page of the waterLevels collection via Firestore REST API.
 * Returns { records, nextPageToken }.
 *
 * The REST API doesn't support orderBy in URL params easily, so callers
 * sort in memory. A page size of 300 keeps the number of round-trips low
 * (the collection is ~1000 docs).
 */
async function fetchWaterLevelsPage(pageToken = null, pageSize = 300) {
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;

  let url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/waterLevels?key=${apiKey}&pageSize=${pageSize}`;
  if (pageToken) url += `&pageToken=${encodeURIComponent(pageToken)}`;

  const response = await fetch(url, { cache: 'no-store' });
  if (!response.ok) return { records: [], nextPageToken: null };

  const data = await response.json();
  const records = (data.documents || []).map(mapWaterLevelDoc);
  return { records, nextPageToken: data.nextPageToken || null };
}

/**
 * Default behavior: return the latest N records (sorted date/time desc).
 * Only the first page is needed because pageSize (300) >> limitCount (30),
 * preserving the original single-request behavior exactly.
 */
async function fetchWaterLevels(limitCount = 30) {
  try {
    const { records } = await fetchWaterLevelsPage();
    return sortByDateTimeDesc(records).slice(0, limitCount);
  } catch (error) {
    console.error('Error fetching water levels:', error);
    return [];
  }
}

/**
 * Year mode: fetch the ENTIRE collection (paginating through every page)
 * and return all records whose date falls in the given year — no slice.
 * date is stored as "YYYY-MM-DD" (verified across all 945 docs), so
 * startsWith(year + '-') is a safe filter.
 */
async function fetchWaterLevelsByYear(year) {
  try {
    const prefix = `${year}-`;
    let all = [];
    let token = null;
    let pages = 0;
    const MAX_PAGES = 50; // safety cap against a runaway loop

    do {
      const { records, nextPageToken } = await fetchWaterLevelsPage(token);
      all = all.concat(records.filter(r => r.date.startsWith(prefix)));
      token = nextPageToken;
      pages++;
    } while (token && pages < MAX_PAGES);

    return sortByDateTimeDesc(all);
  } catch (error) {
    console.error('Error fetching water levels by year:', error);
    return [];
  }
}

export async function GET(request) {
  const rl = rateLimit(request, { ...RATE_LIMITS.PUBLIC, key: 'water-levels' });
  if (rl.limited) return tooManyRequests(rl);
  try {
    // ?year=YYYY → return every record for that year (no 30-record slice).
    // No ?year= → preserve original behavior exactly (latest 30 records).
    const yearParam = new URL(request.url).searchParams.get('year');
    const year = yearParam && /^\d{4}$/.test(yearParam) ? yearParam : null;

    const records = year
      ? await fetchWaterLevelsByYear(year)
      : await fetchWaterLevels(30);

    if (records.length === 0) {
      logger.warn('API: No water level data found');
      return withCors(NextResponse.json({
        success: true,
        data: [],
        message: 'No water level data available'
      }));
    }

    return withCors(NextResponse.json({
      success: true,
      data: records
    }));

  } catch (error) {
    console.error('API Error fetching water levels:', error);
    return withCors(NextResponse.json(
      {
        success: false,
        error: error.message,
        data: []
      },
      { status: 500 }
    ));
  }
}
