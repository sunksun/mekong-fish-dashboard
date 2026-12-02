// Replace names and phone numbers in existing chatLogs (questions, answers and
// stored retrieved chunks) with codes. Dry-run by default.
//
//   node --env-file=.env.local scripts/privacy/redact-chat-logs.mjs
//   node --env-file=.env.local scripts/privacy/redact-chat-logs.mjs --apply --backup chatlogs-backup.json
import { writeFileSync } from 'node:fs';
import { initAdmin, admin, arg, flag } from './admin.mjs';
import { buildRedactor } from '../../src/lib/rag/redact-names.js';

initAdmin();
const db = admin.firestore();
const APPLY = flag('apply');
if (APPLY && !arg('backup')) throw new Error('--apply needs --backup <file.json>');

const people = (await db.collection('users').where('role', 'in', ['fisher', 'researcher']).get()).docs.map((d) => d.data());
const redact = buildRedactor(people);
const deep = (v) => typeof v === 'string' ? redact(v)
  : Array.isArray(v) ? v.map(deep)
  : v && typeof v === 'object' && !(v instanceof admin.firestore.Timestamp) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, deep(x)]))
  : v;

const logs = (await db.collection('chatLogs').get()).docs;
const changes = [];
for (const d of logs) {
  const before = d.data();
  const after = deep(before);
  if (JSON.stringify(before) !== JSON.stringify(after)) changes.push({ ref: d.ref, id: d.id, before, after });
}
console.log(`chatLogs: ${logs.length} · containing names/phones: ${changes.length}`);
if (!APPLY) { console.log('[dry-run] add --apply --backup <file>'); process.exit(0); }
writeFileSync(arg('backup'), JSON.stringify(changes.map((c) => ({ id: c.id, original: c.before })), null, 2));
for (let i = 0; i < changes.length; i += 400) {
  const b = db.batch();
  changes.slice(i, i + 400).forEach((c) => b.set(c.ref, c.after));
  await b.commit();
}
console.log(`redacted ${changes.length} logs · backup → ${arg('backup')} (contains personal data — store offline)`);
