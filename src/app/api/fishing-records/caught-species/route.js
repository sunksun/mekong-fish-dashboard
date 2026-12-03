import { ensureFirebaseReady } from '@/lib/firebase-ready';
import { NextResponse } from 'next/server';
import { db } from '@/lib/firebase';
import { collection, getDocs } from 'firebase/firestore';
import { isExcludedOrPlaceholder } from '@/lib/firestore-helpers';
import { rateLimit, tooManyRequests, RATE_LIMITS } from '@/lib/rate-limit';
import { withCors, corsPreflightResponse } from '@/lib/cors';
import { intersectWithPrimaryStudyRange, recordMatchesResearchDataset } from '@/lib/research-period';
import { recordMatchesAnalyticsRange } from '@/lib/fishing-analytics';

export async function OPTIONS() {
  return corsPreflightResponse();
}

export async function GET(request) {
  await ensureFirebaseReady();
  const rl = rateLimit(request, { ...RATE_LIMITS.AUTHENTICATED, key: 'caught-species' });
  if (rl.limited) return tooManyRequests(rl);
  try {
    const { searchParams } = new URL(request.url);
    const { minDate, maxDate } = intersectWithPrimaryStudyRange(searchParams.get('minDate'), searchParams.get('maxDate'));

    // Fetch fish species data to get local names
    const fishSpeciesSnapshot = await getDocs(collection(db, 'fish_species'));
    const fishSpeciesMap = new Map();
    fishSpeciesSnapshot.forEach(speciesDoc => {
      const speciesData = speciesDoc.data();
      const thaiName = speciesData.thai_name || speciesData.common_name_thai;
      const entry = {
        localName: speciesData.local_name || '',
        scientificName: speciesData.scientific_name || '',
        group: speciesData.group || ''
      };
      if (thaiName && !fishSpeciesMap.has(thaiName)) {
        fishSpeciesMap.set(thaiName, entry);
      }
      // local_name can hold comma-separated synonyms also used as fishList entries
      (speciesData.local_name || '').split(',').forEach(alias => {
        const trimmedAlias = alias.trim();
        if (trimmedAlias && !fishSpeciesMap.has(trimmedAlias)) {
          fishSpeciesMap.set(trimmedAlias, entry);
        }
      });
    });

    const snapshot = await getDocs(collection(db, 'fishingRecords'));

    // Map: species name → { count, totalWeight, recordCount, localName }
    const speciesMap = {};

    snapshot.forEach((doc) => {
      const data = doc.data();
      if (!recordMatchesResearchDataset(data) || !recordMatchesAnalyticsRange(data, minDate, maxDate)) return;
      if (!data.fishList || !Array.isArray(data.fishList)) return;

      // Track which species appear in this record (for recordCount)
      const seenInRecord = new Set();

      data.fishList.forEach((fish) => {
        if (!fish || !fish.name) return;
        const name = String(fish.name).trim();
        if (isExcludedOrPlaceholder(name)) return;
        if (!fishSpeciesMap.has(name)) return;

        if (!speciesMap[name]) {
          const speciesInfo = fishSpeciesMap.get(name);
          speciesMap[name] = {
            count: 0,
            totalWeight: 0,
            recordCount: 0,
            localName: speciesInfo?.localName || ''
          };
        }

        // Handle count: can be number or string
        let cnt = 1; // default
        if (typeof fish.count === 'number') {
          cnt = fish.count;
        } else if (fish.count !== null && fish.count !== undefined) {
          const parsed = parseInt(fish.count);
          if (!isNaN(parsed)) cnt = parsed;
        }

        // Handle weight: can be number or string
        let w = 0; // default
        if (typeof fish.weight === 'number') {
          w = fish.weight;
        } else if (fish.weight !== null && fish.weight !== undefined) {
          const parsed = parseFloat(fish.weight);
          if (!isNaN(parsed)) w = parsed;
        }

        speciesMap[name].count += cnt;
        speciesMap[name].totalWeight += w;

        if (!seenInRecord.has(name)) {
          seenInRecord.add(name);
          speciesMap[name].recordCount++;
        }
      });
    });

    const species = Object.entries(speciesMap)
      .map(([name, val]) => ({
        name,
        localName: val.localName || '',
        count: val.count,
        totalWeight: parseFloat(val.totalWeight.toFixed(2)),
        recordCount: val.recordCount,
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'th'));

    const totalCount = species.reduce((s, x) => s + x.count, 0);
    const totalWeight = parseFloat(species.reduce((s, x) => s + x.totalWeight, 0).toFixed(2));

    return withCors(NextResponse.json({
      success: true,
      totalSpecies: species.length,
      totalCatalogSpecies: fishSpeciesSnapshot.size,
      totalCount,
      totalWeight,
      species,
    }));
  } catch (err) {
    console.error('caught-species API error:', err);
    return withCors(NextResponse.json({ success: false, error: err.message }, { status: 500 }));
  }
}
