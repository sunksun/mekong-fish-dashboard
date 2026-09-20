import { db } from '@/lib/firebase';
import { collection, getDocs } from 'firebase/firestore';

// Shared in-memory cache for the full `fishingRecords` collection scan.
// /api/landing-data and /api/fish-prices need every doc (no query-side
// filter can serve either — landing-data needs whole-dataset stats/threatened-
// species photos, fish-prices needs to filter by arbitrary date/month per
// request) — so instead of each route running its own getDocs(), they both
// pull from this one cache to avoid scanning the collection twice per window.
//
// topbar-alerts.js (client component, dashboard TopBar) also calls this —
// there the cache lives in the browser's module scope, not shared with the
// server-side cache above, so it only dedupes re-fetches within one tab.
const CACHE_TTL_MS = 900 * 1000; // matches landing-data's revalidate = 900
let cache = null;
let cacheTime = 0;

// options.fresh = true → ข้าม cache แล้วอ่านใหม่ (และเติม cache ให้ด้วย) ใช้กับ
// เครื่องมือของ admin ที่ต้องเห็นผลการแก้ไขทันที เช่น /api/fish-prices?above=
export async function getCachedFishingRecordsDocs({ fresh = false } = {}) {
  const now = Date.now();
  if (!fresh && cache && now - cacheTime < CACHE_TTL_MS) {
    return cache;
  }
  const snap = await getDocs(collection(db, 'fishingRecords'));
  cache = snap.docs;
  cacheTime = now;
  return cache;
}
