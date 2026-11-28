/**
 * Shared pure helpers for the Landing page's IUCN conservation-status section
 * (summary cards + per-status fish strips). Extracted so the counting/dedup/
 * sort rules used by /api/landing-data and src/app/landing/page.js stay in
 * exactly one place and are unit-testable without Firebase.
 *
 * Reference numbers below come from the printed field guide "คู่มือจำแนกชนิด
 * ภาคสนาม พรรณปลาลุ่มน้ำโขงที่พบในประเทศไทย" — NOT from counting Firestore
 * documents, which will always undercount/overcount relative to the book as
 * records are added/edited over time.
 */
export const IUCN_BOOK_COUNTS = {
  CR: 5,
  EN: 8,
  VU: 15,
};

/**
 * Normalizes a raw IUCN status value for comparison: trims whitespace and
 * uppercases. Firestore data has been seen with variants like 'cr', ' CR ',
 * so status checks must never compare the raw field directly.
 *
 * @param {*} status
 * @returns {string} normalized status, e.g. 'CR' — '' if not a usable string
 */
export function normalizeIucnStatus(status) {
  if (typeof status !== 'string') return '';
  return status.trim().toUpperCase();
}

export function isThreatenedStatus(status) {
  const normalized = normalizeIucnStatus(status);
  return normalized === 'CR' || normalized === 'EN' || normalized === 'VU';
}

/**
 * Collapses whitespace runs and Unicode-normalizes a name string so that
 * cosmetic differences (double spaces, combining-character variants, NBSP)
 * don't cause the same species to be counted twice.
 */
function collapseWhitespace(value) {
  return value
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Builds the de-duplication key for one species record, per the priority
 * order: scientific_name (case-insensitive) → thai_name/common_name_thai →
 * skip (null) when neither identifies the species.
 *
 * @param {{scientific_name?: *, thai_name?: *, common_name_thai?: *}} species
 * @returns {string|null}
 */
export function speciesDedupeKey({ scientific_name, thai_name, common_name_thai } = {}) {
  if (typeof scientific_name === 'string') {
    const cleaned = collapseWhitespace(scientific_name);
    if (cleaned) return `sci:${cleaned.toLowerCase()}`;
  }

  const thaiName = typeof thai_name === 'string' ? collapseWhitespace(thai_name) : '';
  const commonName = typeof common_name_thai === 'string' ? collapseWhitespace(common_name_thai) : '';
  const fallback = thaiName || commonName;
  if (fallback) return `th:${fallback}`;

  return null;
}

/**
 * Counts unique species per IUCN status (CR/EN/VU) from a list of raw
 * fish_species-like records. Non-CR/EN/VU statuses and un-identifiable
 * records (speciesDedupeKey === null) are skipped.
 *
 * @param {Array<object>} speciesDocs - each with iucn_status/conservation_status,
 *   scientific_name, thai_name, common_name_thai
 * @returns {{CR: number, EN: number, VU: number}}
 */
export function countUniqueSpeciesByStatus(speciesDocs) {
  const seenByStatus = { CR: new Set(), EN: new Set(), VU: new Set() };

  for (const doc of speciesDocs || []) {
    const status = normalizeIucnStatus(doc?.iucn_status || doc?.conservation_status);
    if (!isThreatenedStatus(status)) continue;

    const key = speciesDedupeKey(doc);
    if (!key) continue;

    seenByStatus[status].add(key);
  }

  return {
    CR: seenByStatus.CR.size,
    EN: seenByStatus.EN.size,
    VU: seenByStatus.VU.size,
  };
}

/**
 * Whether a value is a usable photo URL: a non-empty string after trimming.
 * Placeholder/icon fallbacks in this codebase are rendered client-side (e.g.
 * '/placeholder-fish.jpg') and never stored back into Firestore fields, so
 * any non-empty string field value here is a genuine photo URL.
 */
export function isRealPhotoUrl(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

/**
 * De-duplicating photo URL collector. Add URLs from as many sources as
 * needed (fishingRecords.fishList[].photo, fishData[].photo, fish_species
 * .image_url, .photos[]) — the same URL appearing in multiple sources (e.g.
 * a catalog photo that's also attached to a catch record) is only counted
 * once.
 */
export function createPhotoUrlCollector() {
  const urls = new Set();
  return {
    add(url) {
      if (isRealPhotoUrl(url)) urls.add(url.trim());
    },
    addAll(list) {
      if (!Array.isArray(list)) return;
      for (const url of list) this.add(url);
    },
    get size() {
      return urls.size;
    },
    get urls() {
      return urls;
    },
  };
}

/**
 * Sort comparator for the IUCN fish strips: species with a real photo
 * (hasPhoto: true) sort before species without one; within each group, sort
 * by Thai display name using localeCompare('th') for stable, locale-correct
 * ordering. Does not mutate its inputs — callers must pass [...array].sort(cmp).
 *
 * @param {{hasPhoto?: boolean, thai_name?: string}} a
 * @param {{hasPhoto?: boolean, thai_name?: string}} b
 */
export function comparePhotoFirstThenThaiName(a, b) {
  const aHasPhoto = Boolean(a?.hasPhoto);
  const bHasPhoto = Boolean(b?.hasPhoto);
  if (aHasPhoto !== bHasPhoto) return aHasPhoto ? -1 : 1;
  return (a?.thai_name || '').localeCompare(b?.thai_name || '', 'th');
}

/**
 * Sorts a list of IUCN strip species without mutating the input array.
 */
export function sortIucnSpeciesForDisplay(list) {
  return [...(list || [])].sort(comparePhotoFirstThenThaiName);
}

/**
 * Formats the per-status header caption text. Must use a hyphen ('-'), not
 * a middle dot ('·'), per the Landing page copy spec.
 *
 * @param {number} speciesCount - unique species found in the database for this status
 * @param {number} photoCount - unique real photo URLs found for this status
 */
export function formatIucnStripCaption(speciesCount, photoCount) {
  return `(ในฐานข้อมูลชนิดปลา ${speciesCount} ชนิด - มีภาพ ${photoCount} ภาพ)`;
}
