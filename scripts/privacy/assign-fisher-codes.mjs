// Pseudonymous fisher codes + removal of phone numbers from catch records.
//
//   node --env-file=.env.local scripts/privacy/assign-fisher-codes.mjs                  # dry-run
//   node --env-file=.env.local scripts/privacy/assign-fisher-codes.mjs --map codes.json  # reuse a mapping
//   node --env-file=.env.local scripts/privacy/assign-fisher-codes.mjs --apply --backup backup.json
//
// 1. users (role == fisher) get `fisherCode` F01, F02, … . Codes already set are
//    kept. New codes follow the order of each fisher's first catch record, then
//    createdAt. If the deposited Zenodo dataset used a specific mapping, pass it
//    with --map ({"<uid>": "F07", …}) so the paper, the dataset and the system agree.
// 2. fishingRecords: fisherInfo.phone and recordedBy.phone are deleted. Names
//    stay (staff-only under stage-2 rules) so the dashboard keeps working.
//
// --apply requires --backup: the original values of every touched field are
// written there first (it contains phone numbers — store it offline).
import { readFileSync, writeFileSync } from 'node:fs';
import { initAdmin, admin, arg, flag } from './admin.mjs';

initAdmin();
const db = admin.firestore();
const APPLY = flag('apply');
const backupPath = arg('backup');
if (APPLY && !backupPath) throw new Error('--apply needs --backup <file.json>');
const given = arg('map') ? JSON.parse(readFileSync(arg('map'), 'utf8')) : {};

const fishers = (await db.collection('users').where('role', '==', 'fisher').get()).docs;
const records = (await db.collection('fishingRecords').get()).docs;

const toMs = (v) => (v?.toMillis ? v.toMillis() : v ? Date.parse(v) || Infinity : Infinity);
const firstCatch = new Map();
for (const r of records) {
  const d = r.data();
  const uid = d.fisherInfo?.id || d.userId;
  const t = toMs(d.date);
  if (uid && t < (firstCatch.get(uid) ?? Infinity)) firstCatch.set(uid, t);
}

const used = new Set([...fishers.map((f) => f.data().fisherCode).filter(Boolean), ...Object.values(given)]);
let next = 1;
const nextCode = () => { let c; do { c = `F${String(next++).padStart(2, '0')}`; } while (used.has(c)); used.add(c); return c; };

const plan = [];
const ordered = [...fishers].sort((a, b) =>
  (firstCatch.get(a.id) ?? Infinity) - (firstCatch.get(b.id) ?? Infinity) ||
  toMs(a.data().createdAt) - toMs(b.data().createdAt));
for (const f of ordered) {
  const code = f.data().fisherCode || given[f.id] || nextCode();
  if (code !== f.data().fisherCode) plan.push({ uid: f.id, fisherCode: code, hadRecords: firstCatch.has(f.id) });
}

const strip = records.filter((r) => r.data().fisherInfo?.phone != null || r.data().recordedBy?.phone != null);

console.log(`fishers: ${fishers.length} · new codes: ${plan.length} · records with phone numbers: ${strip.length}`);
for (const p of plan) console.log(`  ${p.uid} → ${p.fisherCode}${p.hadRecords ? '' : ' (no records)'}`);
if (!APPLY) { console.log('\n[dry-run] nothing written — add --apply --backup <file>'); process.exit(0); }

writeFileSync(backupPath, JSON.stringify({
  createdAt: new Date().toISOString(),
  codes: plan,
  records: strip.map((r) => ({ id: r.id, fisherInfoPhone: r.data().fisherInfo?.phone ?? null, recordedByPhone: r.data().recordedBy?.phone ?? null })),
}, null, 2));
console.log(`backup → ${backupPath}`);

const del = admin.firestore.FieldValue.delete();
let batch = db.batch(); let n = 0;
const flush = async () => { if (n) { await batch.commit(); batch = db.batch(); n = 0; } };
for (const p of plan) { batch.update(db.collection('users').doc(p.uid), { fisherCode: p.fisherCode }); if (++n === 400) await flush(); }
for (const r of strip) {
  const upd = {};
  if (r.data().fisherInfo?.phone != null) upd['fisherInfo.phone'] = del;
  if (r.data().recordedBy?.phone != null) upd['recordedBy.phone'] = del;
  batch.update(r.ref, upd); if (++n === 400) await flush();
}
await flush();

// verify
const left = (await db.collection('fishingRecords').get()).docs.filter((r) => r.data().fisherInfo?.phone != null || r.data().recordedBy?.phone != null).length;
const missing = (await db.collection('users').where('role', '==', 'fisher').get()).docs.filter((f) => !f.data().fisherCode).length;
console.log(`done · records still holding phone numbers: ${left} · fishers without code: ${missing}`);
