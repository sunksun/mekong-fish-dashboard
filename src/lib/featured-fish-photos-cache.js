import { db } from '@/lib/firebase';
import { collection, getDocs } from 'firebase/firestore';

// Shared in-memory cache for the `featuredFishPhotos` collection, same pattern
// as fishing-records-cache.js. TTL matches landing-data's revalidate = 900.
const CACHE_TTL_MS = 900 * 1000;
let cache = null;
let cacheTime = 0;

export async function getCachedFeaturedFishPhotos() {
  const now = Date.now();
  if (cache && now - cacheTime < CACHE_TTL_MS) {
    return cache;
  }
  const snapshot = await getDocs(collection(db, 'featuredFishPhotos'));
  const featured = {};
  snapshot.forEach((doc) => {
    const d = doc.data();
    if (d.species && d.photoUrl) featured[d.species] = d.photoUrl;
  });
  cache = featured;
  cacheTime = now;
  return cache;
}
