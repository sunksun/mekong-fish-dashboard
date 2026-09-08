import {
  getFishCount,
  getFishName,
  getRecordDate,
  isExcludedOrPlaceholder,
} from './firestore-helpers.js';
import { bangkokYearMonthParts } from './fishing-analytics.js';

const THAI_MONTHS = [
  'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
  'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม',
];

const normalizeSpotName = (value) => String(value || '').trim().toLocaleLowerCase('th');

export const MEKONG_FLOW_SPOT_ORDER = [
  'บ้านหาดเบี้ย',
  'แก่งคุดคู้',
  'หาดขวาง',
  'แก่งวัดใหญ่',
  'กลุ่มแพประมงพื้นบ้าน',
  'ห้วยแม่แพง',
  'คกคำ',
  'ดอนไข่',
  'ดอนเลย',
  'ปากเลย',
  'บ้านคกมาด',
];

export function orderMekongFlowSpots(spots) {
  return (spots || [])
    .map((spot, index) => ({ spot, index, name: normalizeSpotName(spot.spotName) }))
    .sort((a, b) => {
      const rank = (item) => {
        const orderedIndex = MEKONG_FLOW_SPOT_ORDER.findIndex(
          (orderedName) => item.name === orderedName || item.name.includes(orderedName)
        );
        const endIndex = MEKONG_FLOW_SPOT_ORDER.length - 1;
        if (orderedIndex === endIndex) return Number.MAX_SAFE_INTEGER;
        return orderedIndex === -1 ? endIndex + item.index / 1000 : orderedIndex;
      };
      return rank(a) - rank(b) || a.index - b.index;
    })
    .map(({ spot }) => spot);
}

export function getFishingRecordMonthKey(record) {
  const parts = bangkokYearMonthParts(getRecordDate(record));
  if (!parts) return null;
  return `${parts.year}-${String(parts.month).padStart(2, '0')}`;
}

export function buildCatchMonthOptions(records) {
  const keys = new Set((records || []).map(getFishingRecordMonthKey).filter(Boolean));
  return [...keys]
    .sort((a, b) => b.localeCompare(a))
    .map((key) => {
      const [year, month] = key.split('-').map(Number);
      return { key, label: `${THAI_MONTHS[month - 1]} พ.ศ. ${year + 543}` };
    });
}

export function aggregateSpeciesByFishingSpot(spots, records, monthKey = 'all') {
  const spotsById = new Map();
  const spotsByName = new Map();
  (spots || []).forEach((spot) => {
    spotsById.set(String(spot.id), spot);
    const nameKey = normalizeSpotName(spot.spotName);
    if (nameKey && !spotsByName.has(nameKey)) spotsByName.set(nameKey, spot);
  });

  const countsBySpotId = new Map();
  (records || []).forEach((record) => {
    if (monthKey !== 'all' && getFishingRecordMonthKey(record) !== monthKey) return;

    const recordSpotId = String(record?.location?.spotId || '').trim();
    const recordSpotName = normalizeSpotName(record?.location?.spotName);
    const spot = (recordSpotId && spotsById.get(recordSpotId)) || spotsByName.get(recordSpotName);
    if (!spot) return;

    const speciesCounts = countsBySpotId.get(spot.id) || new Map();
    (Array.isArray(record.fishList) ? record.fishList : []).forEach((fish) => {
      const species = getFishName(fish);
      if (isExcludedOrPlaceholder(species)) return;
      speciesCounts.set(species, (speciesCounts.get(species) || 0) + getFishCount(fish));
    });
    if (speciesCounts.size > 0) countsBySpotId.set(spot.id, speciesCounts);
  });

  const speciesMap = {};
  countsBySpotId.forEach((counts, spotId) => {
    speciesMap[spotId] = [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'th'))
      .slice(0, 3)
      .map(([name, count]) => ({ name, count }));
  });

  return {
    spotsWithData: (spots || []).filter((spot) => speciesMap[spot.id]),
    speciesMap,
  };
}
