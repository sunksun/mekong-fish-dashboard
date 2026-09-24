import { bangkokDateKey } from './fishing-analytics.js';
import { getRecordDate, getFishName, isExcludedOrPlaceholder } from './firestore-helpers.js';
import { PRIMARY_STUDY_END_EXCLUSIVE, PRIMARY_STUDY_START, recordMatchesResearchDataset } from './research-period.js';
import { getFishingGear } from './fishing-gear.js';
import { formatFishName } from './fish-name-format.js';

export const numberOrNull = value => value === '' || value == null || !Number.isFinite(Number(value)) ? null : Number(value);
export function coordinates(row) {
  const lat = numberOrNull(row?.latitude), lng = numberOrNull(row?.longitude);
  return lat !== null && lng !== null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? [lng, lat] : null;
}
const feature = (id, coords, properties) => ({ type: 'Feature', id, geometry: coords ? { type: 'Point', coordinates: coords } : null, properties });
const collection = features => ({ type: 'FeatureCollection', features });

export function buildGisData({ spots, records, water, species, month = 'all', verified = 'verified', speciesId = 'all', gearFamily = 'all' }) {
  const catalog = new Map(species.map(s => [s.id, s]));
  const names = new Map();
  species.forEach(s => [s.thai_name, s.common_name_thai, s.local_name].filter(Boolean).forEach(n => names.set(n.trim(), s)));
  const byId = new Map(spots.map(s => [s.id, s]));
  const byName = new Map();
  spots.forEach(s => { const name = String(s.spotName || '').trim(); byName.set(name, byName.has(name) ? null : s); });
  const groups = new Map();
  const months = new Set();
  let unmatched = 0, invalidDate = 0;
  records.forEach(r => {
    if (!recordMatchesResearchDataset(r)) return;
    const day = bangkokDateKey(getRecordDate(r));
    if (day) months.add(day.slice(0, 7));
    if (!day) { invalidDate++; return; }
    if (month !== 'all' && day.slice(0, 7) !== month) return;
    if (verified === 'verified' && r.verified !== true) return;
    const gear = getFishingGear(r);
    if (gearFamily !== 'all' && gear.gearFamily !== gearFamily) return;
    const spot = r.location?.spotId ? byId.get(r.location.spotId) : byName.get(String(r.location?.spotName || '').trim());
    if (!spot) { unmatched++; return; }
    const fish = (Array.isArray(r.fishList) ? r.fishList : []).filter(f => {
      if (isExcludedOrPlaceholder(getFishName(f))) return false;
      const s = catalog.get(f.speciesId) || names.get(getFishName(f));
      return speciesId === 'all' || s?.id === speciesId;
    });
    if (!fish.length) return;
    const g = groups.get(spot.id) || {
      records: 0, count: 0, weight: 0, fish: new Map(), unknownCount: 0,
      gillnetRecords: 0, gillnetMissingLengthRecords: 0, nonGillnetRecords: 0,
      minLength: null, maxLength: null, sizeRangeEntries: 0,
      weighedCount: 0, missingWeightEntries: 0,
    };
    g.records++;
    let recordCount = 0;
    let recordWeight = 0;
    fish.forEach(f => {
      const s = catalog.get(f.speciesId) || names.get(getFishName(f));
      const name = s?.thai_name || s?.common_name_thai || getFishName(f);
      const key = s?.id || name;
      const count = numberOrNull(f.count ?? f.quantity);
      // ปลาที่ยังไม่ได้ชั่งต้องไม่เข้าตัวหารของน้ำหนักเฉลี่ยต่อตัว
      const weightValue = numberOrNull(f.weight);
      const weight = Math.max(0, weightValue ?? 0);
      const weighed = weightValue !== null && weightValue >= 0;
      const item = g.fish.get(key) || { name, displayName: formatFishName(name, s?.local_name), count: 0, status: String(s?.iucn_status || '').trim().toUpperCase() };
      if (count === null || count < 0) g.unknownCount++;
      else {
        item.count += count; g.count += count; recordCount += count;
        if (weighed) g.weighedCount += count;
      }
      if (!weighed) g.missingWeightEntries += 1;
      g.weight += weight;
      recordWeight += weight;
      const minLength = numberOrNull(f.minLength);
      const maxLength = numberOrNull(f.maxLength);
      if (minLength !== null && minLength > 0 && maxLength !== null && maxLength >= minLength) {
        g.minLength = g.minLength === null ? minLength : Math.min(g.minLength, minLength);
        g.maxLength = g.maxLength === null ? maxLength : Math.max(g.maxLength, maxLength);
        g.sizeRangeEntries++;
      }
      g.fish.set(key, item);
    });
    if (gear.gearFamily === 'gillnet') {
      g.gillnetRecords++;
      if (gear.totalDeployedLengthMeters === null) g.gillnetMissingLengthRecords++;
    }
    else g.nonGillnetRecords++;
    groups.set(spot.id, g);
  });
  const fishFeatures = spots.map(s => {
    const g = groups.get(s.id);
    const fish = g ? [...g.fish.values()].sort((a,b) => b.count-a.count) : [];
    return feature(s.id, coordinates(s), {
      name: s.spotName, kind: 'fish', records: g?.records || 0, count: g?.count || 0,
      weight: g?.weight || 0,
      averageWeightKg: g?.weighedCount > 0 ? g.weight / g.weighedCount : null,
      weighedCount: g?.weighedCount || 0, missingWeightEntries: g?.missingWeightEntries || 0,
      diversity: fish.length, unknownCount: g?.unknownCount || 0,
      gillnetRecords: g?.gillnetRecords || 0,
      gillnetMissingLengthRecords: g?.gillnetMissingLengthRecords || 0,
      nonGillnetRecords: g?.nonGillnetRecords || 0,
      minLength: g?.minLength ?? null, maxLength: g?.maxLength ?? null,
      sizeRangeEntries: g?.sizeRangeEntries || 0,
      rare: fish.filter(f => ['CR','EN','VU','NT'].includes(f.status)), topFish: fish.slice(0,3),
    });
  });
  const stations = new Map();
  water.forEach(r => {
    if (r.isSimulated === true || /simulated|mock/i.test(String(r.source || ''))) return;
    const day = bangkokDateKey(getRecordDate(r));
    if (!day) return;
    if (day < PRIMARY_STUDY_START || day >= PRIMARY_STUDY_END_EXCLUSIVE || day > bangkokDateKey(new Date())) return;
    months.add(day.slice(0,7));
    if (month !== 'all' && day.slice(0,7) !== month) return;
    const name = String(r.stationName || r.station || r.location || 'ไม่ระบุสถานี');
    const coords = coordinates(r) || coordinates(r.coordinates) || coordinates(r.location?.coordinates);
    // Only explicitly identified CKH observations may use the documented CKH position.
    const position = coords || (/^(เชียงคาน|Chiang Khan|CKH)$/i.test(name.trim()) ? [101.6619,17.9031] : null);
    const key = r.stationId || `${name}:${position?.join(',') || ''}`;
    const station = stations.get(key) || { name, position, days: new Map() };
    const daily = station.days.get(day) || { levels: [], rain: [] };
    const level = numberOrNull(r.currentLevel ?? r.waterLevel), rain = numberOrNull(r.rainfall);
    if (level !== null) daily.levels.push(level);
    if (rain !== null && rain >= 0) daily.rain.push(rain);
    station.days.set(day, daily); stations.set(key, station);
  });
  const waterFeatures = [...stations].map(([id,s]) => {
    const daily = [...s.days].sort(([a],[b]) => a.localeCompare(b)).map(([date,d]) => ({ date, level: d.levels.length ? d.levels.reduce((a,b)=>a+b,0)/d.levels.length : null, rainfall: d.rain.length === 1 ? d.rain[0] : null }));
    const levels = daily.map(d=>d.level).filter(v=>v!==null), rains = daily.map(d=>d.rainfall).filter(v=>v!==null);
    return feature(id,s.position,{ kind:'water',name:s.name,daily, average:levels.length ? levels.reduce((a,b)=>a+b,0)/levels.length:null,min:levels.length?Math.min(...levels):null,max:levels.length?Math.max(...levels):null,rainfall:rains.length?rains.reduce((a,b)=>a+b,0):null,rainDays:rains.length,days:daily.length,ambiguousRainDays:[...s.days.values()].filter(d=>d.rain.length>1).length });
  });
  return { fish:collection(fishFeatures), water:collection(waterFeatures), months:[...months].filter(m=>m>=PRIMARY_STUDY_START.slice(0,7) && m<PRIMARY_STUDY_END_EXCLUSIVE.slice(0,7)).sort().reverse(), species:species.map(s=>({id:s.id,name:formatFishName(s)})).filter(s=>s.name), quality:{unmatched,invalidDate,missingCoordinates:fishFeatures.filter(f=>!f.geometry && f.properties.records).length,unlocatedStations:waterFeatures.filter(f=>!f.geometry).length,gillnetRecords:[...groups.values()].reduce((sum,g)=>sum+g.gillnetRecords,0),gillnetMissingLengthRecords:[...groups.values()].reduce((sum,g)=>sum+g.gillnetMissingLengthRecords,0),nonGillnetRecords:[...groups.values()].reduce((sum,g)=>sum+g.nonGillnetRecords,0)}, generatedAt:new Date().toISOString() };
}
