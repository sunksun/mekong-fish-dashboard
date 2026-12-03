// Emulator test for firestore.rules.stage2. Run on a machine that has the
// Firestore emulator (Java + firebase-tools):
//
//   npx firebase emulators:exec --only firestore --project demo-privacy \
//     "node scripts/privacy/rules-stage2-emulator.mjs"
//
// Never point this at production.
import fs from 'node:fs/promises';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, getDocs, setDoc, addDoc, updateDoc, collection, query, where } from 'firebase/firestore';

const env = await initializeTestEnvironment({
  projectId: 'demo-privacy',
  firestore: { rules: await fs.readFile('firestore.rules.stage2', 'utf8') },
});

await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  await setDoc(doc(db, 'users/web-admin'), { role: 'admin', name: 'Admin' });
  await setDoc(doc(db, 'users/web-member'), { role: 'member', email: 'm@x' });
  await setDoc(doc(db, 'users/web-gov'), { role: 'government' });
  await setDoc(doc(db, 'users/F1'), { role: 'fisher', name: 'สมชาย ใจดี', phone: '0811111111' });
  await setDoc(doc(db, 'users/F2'), { role: 'fisher', name: 'บุญมี ทองคำ', phone: '0822222222' });
  await setDoc(doc(db, 'users/R1'), { role: 'researcher', name: 'วิภา' });
  await setDoc(doc(db, 'fishingRecords/r1'), { userId: 'F1', date: '2026-01-01', fishList: [] });
  await setDoc(doc(db, 'fishingRecords/r2'), { userId: 'F2', date: '2026-01-02', fishList: [] });
  await setDoc(doc(db, 'payments/p1'), { userId: 'F1', amount: 500 });
  await setDoc(doc(db, 'rag_embeddings/c1'), { text: 'x' });
  await setDoc(doc(db, 'fish_species/s1'), { name: 'ปลาบึก' });
});

const anon = env.unauthenticatedContext().firestore();
const member = env.authenticatedContext('web-member').firestore();
const gov = env.authenticatedContext('web-gov').firestore();
const adminW = env.authenticatedContext('web-admin').firestore();
const f1 = env.authenticatedContext('F1', { role: 'fisher' }).firestore();
const r1 = env.authenticatedContext('R1', { role: 'researcher' }).firestore();
const svc = env.authenticatedContext('svc-dashboard-server', { svc: true }).firestore();

const results = [];
async function check(name, p) { try { await p; results.push(['PASS', name]); } catch (e) { results.push(['FAIL', name, e.message]); } }

// anonymous
await check('anon cannot read users', assertFails(getDoc(doc(anon, 'users/F1'))));
await check('anon cannot read records', assertFails(getDocs(collection(anon, 'fishingRecords'))));
await check('anon cannot read payments', assertFails(getDoc(doc(anon, 'payments/p1'))));
await check('anon cannot read RAG corpus', assertFails(getDoc(doc(anon, 'rag_embeddings/c1'))));
await check('anon cannot create record', assertFails(addDoc(collection(anon, 'fishingRecords'), { userId: 'F1', date: 'd', fishList: [] })));
await check('anon can read species', assertSucceeds(getDoc(doc(anon, 'fish_species/s1'))));
// member (self-registered web account)
await check('member cannot read records', assertFails(getDocs(collection(member, 'fishingRecords'))));
await check('member cannot read other users', assertFails(getDoc(doc(member, 'users/F1'))));
await check('member cannot read payments', assertFails(getDoc(doc(member, 'payments/p1'))));
await check('member cannot promote self', assertFails(updateDoc(doc(member, 'users/web-member'), { role: 'admin' })));
// fisher (mobile custom token)
await check('fisher reads own profile', assertSucceeds(getDoc(doc(f1, 'users/F1'))));
await check('fisher cannot read other fisher', assertFails(getDoc(doc(f1, 'users/F2'))));
await check('fisher queries own records', assertSucceeds(getDocs(query(collection(f1, 'fishingRecords'), where('userId', '==', 'F1')))));
await check('fisher cannot list all records', assertFails(getDocs(collection(f1, 'fishingRecords'))));
await check('fisher creates own record', assertSucceeds(addDoc(collection(f1, 'fishingRecords'), { userId: 'F1', date: 'd', fishList: [] })));
await check('fisher cannot create for another fisher', assertFails(addDoc(collection(f1, 'fishingRecords'), { userId: 'F2', date: 'd', fishList: [] })));
await check('fisher cannot fake proxy entry', assertFails(addDoc(collection(f1, 'fishingRecords'), { userId: 'F1', date: 'd', fishList: [], recordedBy: { id: 'R1' } })));
await check('fisher cannot update records', assertFails(updateDoc(doc(f1, 'fishingRecords/r1'), { verified: true })));
await check('fisher cannot change own role', assertFails(updateDoc(doc(f1, 'users/F1'), { role: 'admin' })));
// researcher (mobile custom token)
await check('researcher lists fishers', assertSucceeds(getDocs(query(collection(r1, 'users'), where('role', '==', 'fisher')))));
await check('researcher proxy entry as self', assertSucceeds(addDoc(collection(r1, 'fishingRecords'), { userId: 'F2', date: 'd', fishList: [], recordedBy: { id: 'R1' } })));
await check('researcher cannot attribute entry to someone else', assertFails(addDoc(collection(r1, 'fishingRecords'), { userId: 'F2', date: 'd', fishList: [], recordedBy: { id: 'web-admin' } })));
// oversight / staff / server
await check('government reads records', assertSucceeds(getDocs(collection(gov, 'fishingRecords'))));
await check('government cannot read users', assertFails(getDoc(doc(gov, 'users/F1'))));
await check('web admin reads users', assertSucceeds(getDoc(doc(adminW, 'users/F1'))));
await check('server token reads RAG corpus', assertSucceeds(getDoc(doc(svc, 'rag_embeddings/c1'))));
await check('server token reads records', assertSucceeds(getDocs(collection(svc, 'fishingRecords'))));
await check('server token writes chat log', assertSucceeds(addDoc(collection(svc, 'chatLogs'), { question: 'q' })));
await check('member cannot write chat log', assertFails(addDoc(collection(member, 'chatLogs'), { question: 'q' })));
await check('nobody writes RAG corpus from a client', assertFails(setDoc(doc(adminW, 'rag_embeddings/c2'), { text: 'x' })));
await check('authSecrets unreadable even by admin client', assertFails(getDoc(doc(adminW, 'authSecrets/F1'))));

await env.cleanup();
for (const r of results) console.log(r.join('  '));
const failed = results.filter((r) => r[0] === 'FAIL').length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
