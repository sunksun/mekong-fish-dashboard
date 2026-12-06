import { isExcludedOrPlaceholder } from './firestore-helpers.js';

export const evaluationSeason = day => {
  const month = Number(day.slice(5, 7));
  return month >= 6 && month <= 10 ? 'ฝน' : 'แล้ง';
};
export const rankValues = values => Object.entries(values).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'th'));
export function computeCatchReference(snapshot) {
  const from = snapshot.primaryCatchFrom;
  const records = snapshot.collections.fishingRecords.documents.filter(r => r.studyDataset !== 'historical' && r.day >= from && r.day <= snapshot.cutoff);
  if (!records.length) throw new Error('No primary catch data in snapshot');
  const counts = {}, weights = {}, occurrences = {}, byMonth = {}, byYear = {}, byGear = {}, bySpot = {};
  const seasons = { ฝน: { records: 0, counts: {} }, แล้ง: { records: 0, counts: {} } };
  let individuals = 0, fishWeight = 0, totalCatchWeight = 0;
  for (const r of records) {
    for (const [group, key] of [[byMonth, r.day.slice(0, 7)], [byYear, r.day.slice(0, 4)], [byGear, r.gear || 'ไม่ระบุ'], [bySpot, r.spot || 'ไม่ระบุ']]) group[key] = (group[key] || 0) + 1;
    const season = seasons[evaluationSeason(r.day)]; season.records++;
    const seen = new Set();
    for (const f of r.fishList || []) {
      if (!Number.isFinite(f.weight) || f.weight < 0 || !Number.isFinite(f.count) || f.count < 0) throw new Error(`Invalid fish measurement: ${r.id}`);
      totalCatchWeight += f.weight;
      if (isExcludedOrPlaceholder(f.name)) continue;
      if (!Number.isInteger(f.count) || f.rawCount == null) throw new Error(`Count requires investigation: ${r.id}`);
      individuals += f.count; fishWeight += f.weight;
      counts[f.name] = (counts[f.name] || 0) + f.count;
      weights[f.name] = (weights[f.name] || 0) + f.weight;
      season.counts[f.name] = (season.counts[f.name] || 0) + f.count;
      seen.add(f.name);
    }
    for (const name of seen) occurrences[name] = (occurrences[name] || 0) + 1;
  }
  return { from, until: snapshot.cutoff, recordCount: records.length, verifiedRecords: records.filter(r => r.verified).length,
    recordIds: records.map(r => r.id), individuals, fishWeight: Number(fishWeight.toFixed(2)), totalCatchWeight: Number(totalCatchWeight.toFixed(2)),
    excludedWeight: Number((totalCatchWeight - fishWeight).toFixed(2)), counts, weights, occurrences, byMonth, byYear, byGear, bySpot, seasons,
    meanWeight: fishWeight / individuals, meanIndividualsPerRecord: individuals / records.length };
}

export const REFERENCE_CUTOFF = '2026-11-26';
export function validateReferenceSnapshot(snapshot, expectedCutoff = REFERENCE_CUTOFF) {
  if (snapshot.cutoff !== expectedCutoff) throw new Error(`This authored reference is tied to cutoff ${expectedCutoff}`);
  const required = ['fish_species','fishingRecords','waterLevels','waterQuality','fishingWisdom'];
  const times = new Set();
  for (const key of required) {
    const source = snapshot.collections[key];
    if (!source?.documents?.length || !source.readTime) throw new Error(`Missing server snapshot: ${key}`);
    if (new Set(source.documents.map(d => d.id)).size !== source.documents.length) throw new Error(`Duplicate document IDs: ${key}`);
    times.add(source.readTime);
  }
  if (times.size !== 1) throw new Error('Sources do not share one Firestore read time');
  return true;
}

const numeric = value => {
  if (value == null || (typeof value === 'string' && !value.trim())) return null;
  const n = Number(value); return Number.isFinite(n) ? n : null;
};
const mean = values => values.length ? values.reduce((a,b)=>a+b,0)/values.length : null;
export function computeEnvironmentReference(snapshot) {
  const levelDocs = snapshot.collections.waterLevels.documents.filter(x => x.day >= snapshot.environmentalFrom && x.day <= snapshot.cutoff && numeric(x.currentLevel) != null && numeric(x.currentLevel) >= 0 && numeric(x.currentLevel) <= 25);
  const groups = new Map();
  for (const doc of levelDocs) { const list=groups.get(doc.day)||[];list.push(doc);groups.set(doc.day,list); }
  const daily = [...groups].sort(([a],[b])=>a.localeCompare(b)).map(([day,docs])=>({day,level:mean(docs.map(x=>Number(x.currentLevel))),sourceIds:docs.map(x=>x.id)}));
  const qualityDocs = snapshot.collections.waterQuality.documents.filter(x => x.day >= snapshot.environmentalFrom && x.day <= snapshot.cutoff && x.stationId === 'H011903' && /โขง/.test(x.waterbody || x.stationName || ''));
  const quality = {};
  for (const field of ['pH','dissolvedOxygen','temperature','tss','ec','arsenic']) {
    const records = qualityDocs.filter(x=>numeric(x[field])!=null);
    const values=records.map(x=>Number(x[field]));
    const rainy=records.filter(x=>evaluationSeason(x.day)==='ฝน').map(x=>Number(x[field]));
    const dry=records.filter(x=>evaluationSeason(x.day)==='แล้ง').map(x=>Number(x[field]));
    quality[field]={n:values.length,min:Math.min(...values),max:Math.max(...values),mean:mean(values),rainMean:mean(rainy),dryMean:mean(dry),rainN:rainy.length,dryN:dry.length,sourceIds:records.map(x=>x.id)};
  }
  const rainy=daily.filter(x=>evaluationSeason(x.day)==='ฝน');const dry=daily.filter(x=>evaluationSeason(x.day)==='แล้ง');
  return { levelDocuments:levelDocs.length,dayCount:daily.length,daily,qualityDocuments:qualityDocs.length,quality,
    rainy:{n:rainy.length,mean:mean(rainy.map(x=>x.level))},dry:{n:dry.length,mean:mean(dry.map(x=>x.level))},
    warning14:daily.filter(x=>x.level>=14),warning14_5:daily.filter(x=>x.level>=14.5),critical:daily.filter(x=>x.level>=16),
    maxDocuments:levelDocs.filter(x=>Number(x.currentLevel)===Math.max(...levelDocs.map(d=>Number(d.currentLevel)))) ,
    minDocuments:levelDocs.filter(x=>Number(x.currentLevel)===Math.min(...levelDocs.map(d=>Number(d.currentLevel)))) };
}
