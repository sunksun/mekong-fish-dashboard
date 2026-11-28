#!/usr/bin/env node
/**
 * fix-pjullieni-iucn.mjs — แก้สถานภาพ IUCN ของปลายี่สกทอง (Probarbus jullieni) จาก EN เป็น CR
 * ตามบัญชีแดง IUCN ฉบับปัจจุบัน (Critically Endangered)
 *
 * รันดูก่อน (ไม่เขียน):  node --env-file=.env.local scripts/fix-pjullieni-iucn.mjs
 * เขียนจริง:            node --env-file=.env.local scripts/fix-pjullieni-iucn.mjs --apply
 * หลังเขียนแล้ว ควรรัน npm run embed:build เพื่อให้คลังความรู้แชตบอตใช้สถานภาพใหม่
 *
 * ชิ้นความรู้ของชนิดนี้ใน rag_embeddings ยังเป็นข้อความเดิม (EN) เพราะ embed:build ข้ามชิ้นที่มีอยู่แล้ว
 * ลบเฉพาะชิ้นของยี่สกทองเพื่อให้สร้างใหม่:
 *   node --env-file=.env.local scripts/fix-pjullieni-iucn.mjs --reindex   แล้วรัน npm run embed:build
 */
import admin from 'firebase-admin';

const DOC_ID = 'probarbus_jullieni_sauvage,_1880';
const APPLY = process.argv.includes('--apply');
if (!process.env.FIREBASE_SERVICE_ACCOUNT) { console.error('❌ FIREBASE_SERVICE_ACCOUNT not set — รันด้วย node --env-file=.env.local'); process.exit(1); }
admin.initializeApp({ credential: admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)) });
const ref = admin.firestore().collection('fish_species').doc(DOC_ID);

if (process.argv.includes('--reindex')) {
  const q = await admin.firestore().collection('rag_embeddings')
    .where('source', '==', 'fish_species').where('sourceDocId', '==', DOC_ID).get();
  q.forEach((d) => console.log(`  ลบชิ้น ${d.id}: ${String(d.data().text || '').slice(0, 80)}…`));
  await Promise.all(q.docs.map((d) => d.ref.delete()));
  console.log(`✅ ลบชิ้นความรู้เดิมของยี่สกทอง ${q.size} ชิ้น — รัน npm run embed:build เพื่อสร้างใหม่ (จะ embed 1 ชิ้น)`);
  process.exit(0);
}
const snap = await ref.get();
if (!snap.exists) { console.error(`❌ ไม่พบเอกสาร fish_species/${DOC_ID}`); process.exit(1); }
const cur = snap.data();
console.log(`${cur.thai_name} (${cur.scientific_name}) iucn_status ปัจจุบัน = ${cur.iucn_status}`);
if (cur.iucn_status === 'CR') { console.log('✅ เป็น CR อยู่แล้ว ไม่ต้องแก้'); process.exit(0); }
if (!APPLY) { console.log('โหมดทดลอง: ยังไม่ได้เขียน — เพิ่ม --apply เพื่อแก้เป็น CR'); process.exit(0); }
await ref.update({
  iucn_status: 'CR',
  iucn_status_previous: cur.iucn_status ?? null,
  iucn_status_note: 'ปรับเป็น Critically Endangered ตามบัญชีแดง IUCN ฉบับปัจจุบัน (แก้ 28 พ.ย. 2569)',
  updatedAt: admin.firestore.FieldValue.serverTimestamp(),
});
console.log(`✅ แก้ iucn_status: ${cur.iucn_status} → CR แล้ว`);
