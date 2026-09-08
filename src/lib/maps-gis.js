import { bangkokDateKey } from './fishing-analytics.js';
import { getRecordDate, getFishName, isExcludedOrPlaceholder } from './firestore-helpers.js';

export const numberOrNull = value => value === '' || value == null || !Number.isFinite(Number(value)) ? null : Number(value);
export function coordinates(row) {
  const lat = numberOrNull(row?.latitude), lng = numberOrNull(row?.longitude);
  return lat !== null && lng !== null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? [lng, lat] : null;
}
const feature = (id, coords, properties) => ({ type: 'Feature', id, geometry: coords ? { type: 'Point', coordinates: coords } : null, properties });
const collection = features => ({ type: 'FeatureCollection', features });

export function buildGisData({ spots, records, water, species, month = 'all', verified = 'verified', speciesId = 'all' }) {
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
    const day = bangkokDateKey(getRecordDate(r));
    if (day) months.add(day.slice(0, 7));
    if (!day) { invalidDate++; return; }
    if (month !== 'all' && day.slice(0, 7) !== month) return;
    if (verified === 'verified' && r.verified !== true) return;
    const spot = r.location?.spotId ? byId.get(r.location.spotId) : byName.get(String(r.location?.spotName || '').trim());
    if (!spot) { unmatched++; return; }
    const fish = (Array.isArray(r.fishList) ? r.fishList : []).filter(f => {
      if (isExcludedOrPlaceholder(getFishName(f))) return false;
      const s = catalog.get(f.speciesId) || names.get(getFishName(f));
      return speciesId === 'all' || s?.id === speciesId;
    });
    if (!fish.length) return;
    const g = groups.get(spot.id) || { records: 0, count: 0, weight: 0, fish: new Map(), unknownCount: 0 };
    g.records++;
    fish.forEach(f => {
      const s = catalog.get(f.speciesId) || names.get(getFishName(f));
      const name = s?.thai_name || s?.common_name_thai || getFishName(f);
      const key = s?.id || name;
      const count = numberOrNull(f.count ?? f.quantity);
      const weight = Math.max(0, numberOrNull(f.weight) ?? 0);
      const item = g.fish.get(key) || { name, count: 0, status: String(s?.iucn_status || '').trim().toUpperCase() };
      if (count === null || count < 0) g.unknownCount++; else { item.count += count; g.count += count; }
      g.weight += weight; g.fish.set(key, item);
    });
    groups.set(spot.id, g);
  });
  const fishFeatures = spots.map(s => {
    const g = groups.get(s.id);
    const fish = g ? [...g.fish.values()].sort((a,b) => b.count-a.count) : [];
    return feature(s.id, coordinates(s), { name: s.spotName, kind: 'fish', records: g?.records || 0, count: g?.count || 0, weight: g?.weight || 0, diversity: fish.length, unknownCount: g?.unknownCount || 0, rare: fish.filter(f => ['CR','EN','VU','NT'].includes(f.status)), topFish: fish.slice(0,3) });
  });
  const stations = new Map();
  water.forEach(r => {
    if (r.isSimulated === true || /simulated|mock/i.test(String(r.source || ''))) return;
    const day = bangkokDateKey(getRecordDate(r));
    if (!day) return;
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
  return { fish:collection(fishFeatures), water:collection(waterFeatures), months:[...months].filter(m=>m>='2022-01').sort().reverse(), species:species.map(s=>({id:s.id,name:[s.thai_name || s.common_name_thai,s.local_name].filter(Boolean).join(' / ')})).filter(s=>s.name), quality:{unmatched,invalidDate,missingCoordinates:fishFeatures.filter(f=>!f.geometry && f.properties.records).length,unlocatedStations:waterFeatures.filter(f=>!f.geometry).length}, generatedAt:new Date().toISOString() };
}
