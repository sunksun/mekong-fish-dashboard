import { db } from '@/lib/firebase';
import { collection, getDocs } from 'firebase/firestore';
import { recordMatchesAnalyticsRange } from './fishing-analytics.js';
import { intersectWithPrimaryStudyRange, recordMatchesResearchDataset } from './research-period.js';

/**
 * Aggregate every fishingRecords doc that contains an exact-match species
 * name, optionally bounded by a date range. This is a lean, chat-only
 * counterpart to /api/fishing-records/fish-detail's aggregation logic
 * (same matching rule: f.name.trim() === species.trim()), used so the AI
 * chat can answer "count/total" questions with real numbers instead of
 * summing whatever chunks a similarity search happened to retrieve.
 *
 * Deliberately duplicated rather than imported from the fish-detail route
 * to avoid changing that route's behavior (it returns extra per-record UI
 * fields like photos/province that chat doesn't need).
 */
export async function aggregateFishSpecies({ species, minDate, maxDate }) {
  const range = intersectWithPrimaryStudyRange(minDate, maxDate);
  const snapshot = await getDocs(collection(db, 'fishingRecords'));

  let recordCount = 0;
  let totalCount = 0;
  let totalWeight = 0;

  snapshot.forEach((doc) => {
    const data = doc.data();
    if (!recordMatchesResearchDataset(data) || !recordMatchesAnalyticsRange(data, range.minDate, range.maxDate)) return;
    if (!data.fishList || !Array.isArray(data.fishList)) return;

    const matchingFish = data.fishList.filter(
      (f) => f?.name && String(f.name).trim() === species.trim()
    );
    if (matchingFish.length === 0) return;

    recordCount += 1;

    matchingFish.forEach((f) => {
      let w = 0;
      if (typeof f.weight === 'number') w = f.weight;
      else if (f.weight !== null && f.weight !== undefined) {
        const parsed = parseFloat(f.weight);
        if (!isNaN(parsed)) w = parsed;
      }
      totalWeight += w;

      let c = 1;
      if (typeof f.count === 'number') c = f.count;
      else if (f.count !== null && f.count !== undefined) {
        const parsed = parseInt(f.count);
        if (!isNaN(parsed)) c = parsed;
      }
      totalCount += c;
    });
  });

  return {
    species,
    recordCount,
    totalCount,
    totalWeight: parseFloat(totalWeight.toFixed(2)),
  };
}
