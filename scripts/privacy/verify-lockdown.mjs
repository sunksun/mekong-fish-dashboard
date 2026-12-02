// Post-deployment check (run AFTER firestore.rules.stage2 and storage.rules.stage2
// are deployed and the RAG index has been rebuilt).
//
//   node --env-file=.env.local scripts/privacy/verify-lockdown.mjs
//
// 1. With NO sign-in, every protected collection must refuse reads.
// 2. The RAG corpus must contain no fisher name and no phone number.
// Exit code 1 if anything fails. Paste the output into the remediation log.
import { initializeApp } from 'firebase/app';
import { getFirestore, collection, getDocs, limit, query, addDoc } from 'firebase/firestore';
import { initAdmin, admin } from './admin.mjs';

const app = initializeApp({
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
}, 'anon-check');
const anon = getFirestore(app);
let failures = 0;
const ok = (m) => console.log(`  PASS  ${m}`);
const bad = (m) => { failures++; console.log(`  FAIL  ${m}`); };

console.log('1. Unauthenticated reads (expect permission-denied)');
for (const c of ['users', 'fishingRecords', 'payments', 'webUsers', 'rag_embeddings', 'chatLogs', 'authSecrets', 'fishers']) {
  try { await getDocs(query(collection(anon, c), limit(1))); bad(`${c}: readable without sign-in`); }
  catch (e) { e.code === 'permission-denied' ? ok(`${c}: denied`) : bad(`${c}: unexpected error ${e.code}`); }
}
try { await addDoc(collection(anon, 'fishingRecords'), { userId: 'x', date: '2026-01-01', fishList: [] }); bad('fishingRecords: unauthenticated create accepted'); }
catch (e) { e.code === 'permission-denied' ? ok('fishingRecords: unauthenticated create denied') : bad(`create: ${e.code}`); }

console.log('2. RAG corpus contains no fisher names or phone numbers');
initAdmin();
const db = admin.firestore();
const people = (await db.collection('users').where('role', 'in', ['fisher', 'researcher']).get()).docs.map((d) => d.data());
const names = people.map((p) => (p.name || '').trim()).filter((n) => n.length >= 3);
const phones = people.map((p) => (p.phone || '').trim()).filter(Boolean);
const chunks = (await db.collection('rag_embeddings').select('text').get()).docs;
let hits = 0;
for (const c of chunks) {
  const t = c.data().text || '';
  for (const n of names) if (t.includes(n)) { hits++; if (hits <= 5) console.log(`    name found in ${c.id}`); }
  for (const p of phones) if (t.includes(p)) { hits++; if (hits <= 5) console.log(`    phone found in ${c.id}`); }
}
hits ? bad(`${hits} name/phone occurrences in ${chunks.length} chunks`) : ok(`${chunks.length} chunks, no names or phone numbers`);

console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
