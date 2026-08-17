import { db } from '@/lib/firebase';
import { collection, getDocs } from 'firebase/firestore';

let aliasCache = null;
let aliasCacheAt = 0;
const CACHE_TTL_MS = 5 * 60 * 1000;

/**
 * Build an alias → canonical-name map from the fish_species collection:
 * thai_name / common_name_thai map to themselves, and each comma-split
 * local_name token maps to the same canonical name. Mirrors the alias
 * logic already used in /api/fishing-records/caught-species/route.js so
 * matching stays consistent with how species stats are computed elsewhere.
 */
export async function getSpeciesAliasMap() {
  const now = Date.now();
  if (aliasCache && now - aliasCacheAt < CACHE_TTL_MS) return aliasCache;

  const snapshot = await getDocs(collection(db, 'fish_species'));
  const map = new Map(); // alias (trimmed) -> canonical name as stored in fishingRecords.fishList[].name

  snapshot.forEach((doc) => {
    const d = doc.data();
    const canonical = (d.thai_name || d.common_name_thai || '').trim();
    if (!canonical) return;

    map.set(canonical, canonical);
    if (d.common_name_thai) map.set(String(d.common_name_thai).trim(), canonical);
    if (d.local_name) {
      String(d.local_name).split(',').forEach((alias) => {
        const a = alias.trim();
        if (a) map.set(a, canonical);
      });
    }
  });

  aliasCache = map;
  aliasCacheAt = now;
  return map;
}

/**
 * Find a known species name/alias mentioned in free-text Thai. Returns the
 * canonical name (matching fishingRecords.fishList[].name) or null.
 * Picks the longest matching alias to avoid short-alias false positives.
 */
export function extractSpeciesFromText(text, aliasMap) {
  if (!text) return null;
  let best = null;
  for (const [alias, canonical] of aliasMap.entries()) {
    if (alias.length < 2) continue; // skip 1-char aliases — too noisy to match reliably
    if (text.includes(alias)) {
      if (!best || alias.length > best.alias.length) best = { alias, canonical };
    }
  }
  return best ? best.canonical : null;
}
