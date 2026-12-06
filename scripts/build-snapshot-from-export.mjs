/**
 * Build a Gold-reference snapshot from a read-only collection export (scripts/export-catch-snapshot.mjs output)
 * instead of a live Firestore transaction. Same field selection and privacy minimisation as
 * scripts/export-evaluation-snapshot.mjs.
 *   node scripts/build-snapshot-from-export.mjs <exportDir> <cutoff YYYY-MM-DD> [--extra <older snapshot.json>]
 * --extra copies knowledgeArticles/newsArticles from an older snapshot when the export does not contain them.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { getRecordDate, getFishName, getFishCount, getFishWeight } from '../src/lib/firestore-helpers.js';
const [dir, cutoff] = process.argv.slice(2);
const arg = name => { const i = process.argv.indexOf(name); return i < 0 ? null : process.argv[i + 1]; };
if (!dir || !/^\d{4}-\d{2}-\d{2}$/.test(cutoff || '')) throw new Error('usage: <exportDir> <cutoff>');
const output = `docs/evaluation/snapshots/gold-${cutoff}.json`;
if (fs.existsSync(output)) throw new Error('Snapshot already exists; preserve the frozen file');
const meta = JSON.parse(fs.readFileSync(path.join(dir, '_meta.json'), 'utf8'));
const readTime = meta.exportedAt;
const revive = v => {
  if (Array.isArray(v)) return v.map(revive);
  if (v && typeof v === 'object') {
    const keys = Object.keys(v);
    if (keys.length === 2 && 'seconds' in v && 'nanoseconds' in v) { const d = new Date(v.seconds * 1000 + v.nanoseconds / 1e6); return { toDate: () => d }; }
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, revive(x)]));
  }
  return v;
};
const day = value => {
  if (!value) return null;
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const d = value?.toDate ? value.toDate() : new Date(value);
  return Number.isFinite(d.getTime()) ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d) : null;
};
const pick = (data, keys) => Object.fromEntries(keys.filter(k => data[k] != null).map(k => [k, data[k]]));
const map = (name, d, id) => {
  if (name === 'fishingRecords') return {
    id, day: day(getRecordDate(d)), studyDataset: d.studyDataset || null, verified: d.verified === true,
    gear: typeof d.fishingGear === 'string' ? d.fishingGear : d.fishingGear?.name || d.gear?.name || d.method || d.gearType || null,
    spot: d.location?.spotName || d.location?.name || d.waterSource || null,
    fishList: (d.fishList || []).map(f => ({ name: getFishName(f), count: getFishCount(f), weight: getFishWeight(f), rawCount: f.count ?? f.quantity ?? null })),
  };
  if (name === 'fish_species') return { id, ...pick(d, ['thai_name','common_name_thai','local_name','scientific_name','family','family_english','family_thai','iucn_status','habitat','description','diet','feeding_habits']), createdDay: day(d.createdAt), updatedDay: day(d.updatedAt) };
  if (name === 'waterLevels') return { id, day: day(d.date || d.createdAt), ...pick(d, ['currentLevel','rainfall','stationName','stationId','province','district','warningLevel','criticalLevel','unit','source']) };
  if (name === 'waterQuality') return { id, day: day(d.measuredDate || d.date || d.createdAt), ...pick(d, ['stationName','stationId','waterbody','district','province','pH','dissolvedOxygen','temperature','tss','ec','arsenic','status','units','unit','source','parameters']) };
  return { id, ...pick(d, ['title','category','fishType','season','description','technique','content','summary','body','status','isPublished','isMockup','source']), publishedDay: day(d.publishDate || d.publishedAt || d.date || d.createdAt), updatedDay: day(d.updatedAt) };
};
const collections = {};
for (const name of ['fish_species', 'fishingRecords', 'waterLevels', 'waterQuality', 'fishingWisdom']) {
  const rows = JSON.parse(fs.readFileSync(path.join(dir, `${name}.json`), 'utf8'));
  const docs = rows.map(r => { const { _id, ...rest } = r; return map(name, revive(rest), _id); })
    .filter(d => (!d.day || d.day <= cutoff) && (!d.publishedDay || d.publishedDay <= cutoff)).sort((a, b) => a.id.localeCompare(b.id));
  collections[name] = { readTime, readCount: rows.length, retainedCount: docs.length, documents: docs };
}
const extra = arg('--extra');
if (extra) {
  const old = JSON.parse(fs.readFileSync(extra, 'utf8'));
  for (const name of ['knowledgeArticles', 'newsArticles']) if (!collections[name] && old.collections[name]) collections[name] = { ...old.collections[name], copiedFrom: path.basename(extra) };
}
const data = { schemaVersion: 1, cutoff, timeZone: 'Asia/Bangkok', capturedAt: readTime, readStartedAt: readTime,
  primaryCatchFrom: '2026-01-01', environmentalFrom: '2024-01-01',
  scopeNote: `Built offline from the read-only collection export of ${readTime} (scripts/export-catch-snapshot.mjs) with the field selection of export-evaluation-snapshot.mjs; one export time is used as readTime for all collections (not a single Firestore transaction). Event/measurement/publication date <= cutoff. ${extra ? 'knowledgeArticles/newsArticles copied from ' + path.basename(extra) + ' (not in the export). ' : ''}Names/contact details/GPS/user IDs/photos omitted.`,
  collections };
const canonical = JSON.stringify(data, null, 2) + '\n';
fs.writeFileSync(output, canonical);
fs.writeFileSync(output + '.sha256', crypto.createHash('sha256').update(canonical).digest('hex') + '\n');
console.log(JSON.stringify({ output, readTime, collections: Object.fromEntries(Object.entries(collections).map(([k, v]) => [k, { read: v.readCount, retained: v.retainedCount }])) }, null, 2));
