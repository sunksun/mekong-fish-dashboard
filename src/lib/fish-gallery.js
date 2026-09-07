import { fishItemValue } from './fish-value.js';
import { getRecordDate, PLACEHOLDER_SPECIES_NAMES } from './firestore-helpers.js';

const UNKNOWN_SPECIES = 'Unknown';

function dateMs(value) {
  if (!value) return 0;
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Aggregate every fish occurrence while retaining only real photos for the
 * gallery media. This keeps totals complete even when some catches lack a
 * photo; callers can subsequently hide species that have no photo at all.
 */
export function aggregateFishGalleryData(records, speciesLookup = {}) {
  const fishDataMap = new Map();

  for (const record of records) {
    const recordDate = getRecordDate(record);
    const recordCatchDate = recordDate ? recordDate.toISOString() : null;
    const fishList = record.fishData || record.fishList || [];
    if (!Array.isArray(fishList)) continue;

    for (const fish of fishList) {
      const speciesName = String(fish.species || fish.name || UNKNOWN_SPECIES).trim();
      if (!speciesName || speciesName === UNKNOWN_SPECIES) continue;

      const speciesInfo = speciesLookup[speciesName] || {};
      if (!fishDataMap.has(speciesName)) {
        fishDataMap.set(speciesName, {
          species: speciesName,
          local_name: speciesInfo.local_name || null,
          scientific_name: speciesInfo.scientific_name || null,
          photosWithDates: [],
          quantity: 0,
          weight: 0,
          estimatedValue: 0,
          family: speciesInfo.group || 'วงศ์อื่นๆ',
          iucn_status: speciesInfo.iucn_status || 'DD',
          latestCatchDate: null,
        });
      }

      const existing = fishDataMap.get(speciesName);
      const photo = typeof fish.photo === 'string' && fish.photo.trim()
        ? fish.photo.trim()
        : null;
      if (photo) {
        const existingPhoto = existing.photosWithDates.find(item => item.url === photo);
        if (!existingPhoto) {
          existing.photosWithDates.push({ url: photo, date: recordCatchDate });
        } else if (dateMs(recordCatchDate) > dateMs(existingPhoto.date)) {
          existingPhoto.date = recordCatchDate;
        }
      }
      existing.quantity += Number(fish.quantity || fish.count) || 0;
      existing.weight += Number(fish.weight) || 0;
      existing.estimatedValue += Number(fish.estimatedValue)
        || fishItemValue(fish.price, fish.weight);
      if (recordCatchDate && dateMs(recordCatchDate) > dateMs(existing.latestCatchDate)) {
        existing.latestCatchDate = recordCatchDate;
      }
    }
  }

  return Array.from(fishDataMap.values()).map(fish => ({
    ...fish,
    photosWithDates: fish.photosWithDates
      .slice()
      .sort((a, b) => dateMs(b.date) - dateMs(a.date)),
  }));
}

export function economicQuantityThreshold(species) {
  const quantities = species
    .map(fish => fish.quantity || 0)
    .sort((a, b) => b - a);
  const top20Index = Math.max(0, Math.ceil(quantities.length * 0.2) - 1);
  return quantities[top20Index] || 0;
}

export function isEconomicGallerySpecies(fish, threshold) {
  return !PLACEHOLDER_SPECIES_NAMES.has(fish.species)
    && fish.quantity >= threshold
    && fish.estimatedValue > 0;
}
