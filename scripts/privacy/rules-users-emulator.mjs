// Emulator test สำหรับกฎ users ใน firestore.rules (security audit 2026-12-19)
// รันบนเครื่องที่มี Java + firebase-tools:
//
//   npx firebase emulators:exec --only firestore --project demo-users-rules \
//     "node scripts/privacy/rules-users-emulator.mjs"
//
// ห้ามชี้ไป production
import fs from 'node:fs/promises';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc } from 'firebase/firestore';
const env = await initializeTestEnvironment({ projectId: 'demo-users-rules',
  firestore: { rules: await fs.readFile(process.env.RULES || 'firestore.rules', 'utf8') } });
await env.withSecurityRulesDisabled(async c => {
  await setDoc(doc(c.firestore(), 'users/adminUid'), { role: 'admin', email: 'a@x' });
  await setDoc(doc(c.firestore(), 'users/resUid'), { role: 'researcher', email: 'r@x' });
});
const anon = env.unauthenticatedContext().firestore();
const me = env.authenticatedContext('newUid').firestore();
const adm = env.authenticatedContext('adminUid').firestore();
const res = env.authenticatedContext('resUid').firestore();
const cases = [
 ['สมัครเอง role member (doc ตัวเอง)', true,  () => setDoc(doc(me,'users/newUid'), {email:'n@x', role:'member'})],
 ['สมัครเอง ตั้ง role admin',          false, () => setDoc(doc(me,'users/newUid2'), {email:'n@x', role:'admin'})],
 ['ล็อกอินแล้วตั้งตัวเองเป็น admin',     false, () => setDoc(doc(env.authenticatedContext('x9').firestore(),'users/x9'), {email:'n@x', role:'admin'})],
 ['สร้าง doc ให้คนอื่น role member',     false, () => setDoc(doc(me,'users/someoneElse'), {email:'n@x', role:'member'})],
 ['ไม่ล็อกอิน สร้าง admin',              false, () => setDoc(doc(anon,'users/evil'), {email:'e@x', role:'admin'})],
 ['ไม่ล็อกอิน สร้าง researcher',         false, () => setDoc(doc(anon,'users/evil2'), {phoneNumber:'08', role:'researcher'})],
 ['แอปมือถือเก่า สร้าง fisher',          true,  () => setDoc(doc(anon,'users/fish1'), {phoneNumber:'0812345678', role:'fisher'})],
 ['admin สร้าง researcher',             true,  () => setDoc(doc(adm,'users/auto1'), {email:'q@x', role:'researcher'})],
 ['admin สร้าง admin',                  true,  () => setDoc(doc(adm,'users/auto2'), {email:'q@x', role:'admin'})],
 ['researcher สร้าง government',        true,  () => setDoc(doc(res,'users/auto3'), {email:'q@x', role:'government'})],
 ['researcher สร้าง admin',             false, () => setDoc(doc(res,'users/auto4'), {email:'q@x', role:'admin'})],
];
let bad=0;
for (const [name, allow, fn] of cases) {
  try { await (allow ? assertSucceeds(fn()) : assertFails(fn())); console.log('PASS', name); }
  catch (e) { bad++; console.log('FAIL', name, '-', e.message.split('\n')[0]); }
}
await env.cleanup(); console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad?1:0);
