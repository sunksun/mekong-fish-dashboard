/** Read-only, privacy-minimized evidence export for the 60-question evaluation. */
import fs from 'node:fs';
import crypto from 'node:crypto';
import { adminDb as db, admin } from '../src/lib/firebase-admin.js';
import { getRecordDate, getFishName, getFishCount, getFishWeight } from '../src/lib/firestore-helpers.js';
const cutoff = process.argv[2] || '2026-10-24';
const output = process.argv[3] || `docs/evaluation/snapshots/gold-${cutoff}.json`;
if (!/^\d{4}-\d{2}-\d{2}$/.test(cutoff)) throw new Error('Invalid cutoff');
if (fs.existsSync(output)) throw new Error('Snapshot already exists; preserve the frozen file');
if (!db) throw new Error('Firebase Admin credentials are required');
const startedAt = new Date().toISOString();
const day = value => {
  if (!value) return null;
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const d = value?.toDate ? value.toDate() : new Date(value);
  return Number.isFinite(d.getTime()) ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d) : null;
};
const pick = (data, keys) => Object.fromEntries(keys.filter(k => data[k] != null).map(k => [k, data[k]]));
const names = ['fish_species', 'fishingRecords', 'waterLevels', 'waterQuality', 'fishingWisdom', 'knowledgeArticles', 'newsArticles'];
const snapshots = await db.runTransaction(async transaction => Promise.all(names.map(async name => {
  const snap = await transaction.get(db.collection(name));
  const records = snap.docs.map(doc => {
    const d = doc.data();
    if (name === 'fishingRecords') return {
      id: doc.id, day: day(getRecordDate(d)), studyDataset: d.studyDataset || null,
      verified: d.verified === true,
      gear: typeof d.fishingGear === 'string' ? d.fishingGear : d.fishingGear?.name || d.gear?.name || d.method || d.gearType || null,
      spot: d.location?.spotName || d.location?.name || d.waterSource || null,
      fishList: (d.fishList || []).map(f => ({ name: getFishName(f), count: getFishCount(f), weight: getFishWeight(f), rawCount: f.count ?? f.quantity ?? null })),
    };
    if (name === 'fish_species') return { id: doc.id, ...pick(d, ['thai_name','common_name_thai','local_name','scientific_name','family','family_english','family_thai','iucn_status','habitat','description','diet','feeding_habits']), createdDay: day(d.createdAt), updatedDay: day(d.updatedAt) };
    if (name === 'waterLevels') return { id: doc.id, day: day(d.date || d.createdAt), ...pick(d, ['currentLevel','rainfall','stationName','stationId','province','district','warningLevel','criticalLevel','unit','source']) };
    if (name === 'waterQuality') return { id: doc.id, day: day(d.measuredDate || d.date || d.createdAt), ...pick(d, ['stationName','stationId','waterbody','district','province','pH','dissolvedOxygen','temperature','tss','ec','arsenic','status','units','unit','source','parameters']) };
    return { id: doc.id, ...pick(d, ['title','category','fishType','season','description','technique','content','summary','body','status','isPublished','isMockup','source']), publishedDay: day(d.publishDate || d.publishedAt || d.date || d.createdAt), updatedDay: day(d.updatedAt) };
  }).filter(d => (!d.day || d.day <= cutoff) && (!d.publishedDay || d.publishedDay <= cutoff)).sort((a,b)=>a.id.localeCompare(b.id));
  return [name, { readTime: snap.readTime.toDate().toISOString(), readCount: snap.size, retainedCount: records.length, documents: records }];
})), { readOnly: true });
const data = { schemaVersion: 1, cutoff, timeZone: 'Asia/Bangkok', capturedAt: new Date().toISOString(), readStartedAt: startedAt,
  primaryCatchFrom: '2026-01-01', environmentalFrom: '2024-01-01',
  scopeNote: 'Event/measurement/publication date <= cutoff. Reference catalog reflects database state at capture, not reconstructed historical versions. All collections read in one read-only Firestore transaction; per-collection readTime recorded. No database writes. Names/contact details/GPS/user IDs/photos omitted.',
  collections: Object.fromEntries(snapshots) };
const canonical = JSON.stringify(data, null, 2) + '\n';
fs.writeFileSync(output, canonical);
fs.writeFileSync(output + '.sha256', crypto.createHash('sha256').update(canonical).digest('hex') + '\n');
console.log(JSON.stringify({ output, cutoff, collections: Object.fromEntries(snapshots.map(([k,v])=>[k,{read:v.readCount,retained:v.retainedCount}])) }, null, 2));
await admin.app().delete();
