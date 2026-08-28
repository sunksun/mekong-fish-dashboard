/**
 * fix-fish-species-scientific-names.mjs
 * ─────────────────────────────────────────────────────────────────────────────
 * แก้ scientific_name ที่สะกดผิดใน collection `fish_species` (2 เอกสาร)
 * ตรวจสอบแล้วกับแหล่งอ้างอิงทางอนุกรมวิธาน (GBIF, WoRMS, FishBase, ResearchGate,
 * Wikipedia) ก่อนแก้ — ไม่ใช่การเดา ดูรายละเอียดเหตุผลในคอมเมนต์แต่ละรายการ
 *
 * หมายเหตุ: จากที่เปรียบเทียบ fish_species กับ PDF คู่มือคีย์ปลาน้ำโขงพบคู่ชื่อ
 * สะกดต่างกัน 11 คู่ แต่หลังตรวจสอบกับแหล่งอ้างอิงจริงแล้ว "Firestore ถูกอยู่แล้ว 9 คู่"
 * (PDF/OCR สะกดผิดเอง) มีแค่ 2 เอกสารนี้ที่ Firestore สะกดผิดจริง
 *
 * ใช้ firebase-admin SDK (เหมือน migrate-fisher-emails.mjs) เพราะ firestore.rules
 * บังคับ allow update: if isAdminOrResearcher() — Firebase client SDK แบบไม่ auth
 * เขียนไม่ได้ (PERMISSION_DENIED) ต้องใช้ service account credential ถึงจะข้าม
 * security rules ได้
 *
 * ค่าเริ่มต้น = dry-run (ไม่เขียนอะไรลง Firestore) — ต้องใส่ --apply เพื่อบันทึกจริง
 *
 * รัน (ดูก่อนว่าจะแก้อะไร):
 *   node --env-file=.env.local scripts/fix-fish-species-scientific-names.mjs
 * รันจริง (เขียนลง Firestore):
 *   node --env-file=.env.local scripts/fix-fish-species-scientific-names.mjs --apply
 *
 * ต้องมี credential ตัวใดตัวหนึ่งใน .env.local (เหมือนสคริปต์ admin อื่นในโปรเจกต์):
 *   FIREBASE_SERVICE_ACCOUNT  (JSON string ทั้งก้อน) หรือ
 *   FIREBASE_ADMIN_CLIENT_EMAIL + FIREBASE_ADMIN_PRIVATE_KEY หรือ
 *   Application Default Credentials (เช่น จาก `gcloud auth application-default login`)
 */
import admin from 'firebase-admin';

function initAdmin() {
  if (admin.apps.length) return admin.app();

  if (process.env.FIREBASE_SERVICE_ACCOUNT) {
    const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
    return admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
  }
  if (process.env.FIREBASE_ADMIN_CLIENT_EMAIL && process.env.FIREBASE_ADMIN_PRIVATE_KEY) {
    return admin.initializeApp({
      credential: admin.credential.cert({
        projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'tracking-fish-app',
        clientEmail: process.env.FIREBASE_ADMIN_CLIENT_EMAIL,
        privateKey: process.env.FIREBASE_ADMIN_PRIVATE_KEY.replace(/\\n/g, '\n'),
      }),
    });
  }
  return admin.initializeApp({
    projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'tracking-fish-app',
    credential: admin.credential.applicationDefault(),
  });
}

const APPLY = process.argv.includes('--apply');

const FIXES = [
  {
    docId: 'danio_rosea_fang_&_kottelat,_2000',
    expectedCurrent: 'Danio rosea Fang & Kottelat, 2000',
    correctedValue: 'Danio roseus Fang & Kottelat, 2000',
    reason:
      'ชื่อวิทยาศาสตร์ที่ถูกต้องตามข้อมูลจาก GBIF / WoRMS / FishBase / Wikipedia คือ ' +
      '"Danio roseus" (ลงท้าย -us ตามหลัก gender agreement ของสกุล Danio) ' +
      'ไม่ใช่ "Danio rosea" — ยืนยันจากบทความต้นฉบับ Fang & Kottelat 2000 เช่นกัน'
  },
  {
    docId: 'acanthopsis_bruinen_boyd,_nam,_phanara_and_page,_2018',
    expectedCurrent: 'Acanthopsis bruinen Boyd, Nam, Phanara and Page, 2018',
    correctedValue: 'Acantopsis bruinen Boyd, Nam, Phanara and Page, 2018',
    reason:
      'สกุลที่ถูกต้องคือ "Acantopsis" (ไม่มีตัว h) ตามชื่อบทความต้นฉบับที่ตั้งชื่อสปีชีส์นี้ ' +
      '("Acantopsis bruinen, a new species of horseface loach...", Boyd et al. 2018) ' +
      'และ Wikipedia/WoRMS ระบุสกุล Acantopsis (ไม่มี h) เป็นสกุลที่ถูกต้อง ' +
      'ปัจจุบัน Firestore สะกดผิดเป็น "Acanthopsis" (มี h เกินมา)'
  }
];

const app = initAdmin();
const db = admin.firestore(app);

console.log(APPLY ? '=== โหมด APPLY (จะเขียนจริง) ===' : '=== โหมด DRY-RUN (แค่แสดงตัวอย่าง ไม่เขียนจริง) ===');
console.log('');

for (const fix of FIXES) {
  const ref = db.collection('fish_species').doc(fix.docId);
  const snap = await ref.get();
  if (!snap.exists) {
    console.log(`✗ ไม่พบเอกสาร id="${fix.docId}" — ข้าม`);
    continue;
  }
  const current = snap.data().scientific_name || '';
  console.log(`เอกสาร: ${fix.docId}`);
  console.log(`  ค่าปัจจุบัน: "${current}"`);
  console.log(`  ค่าที่ถูกต้อง: "${fix.correctedValue}"`);
  console.log(`  เหตุผล: ${fix.reason}`);

  if (current !== fix.expectedCurrent) {
    console.log(`  ⚠️  ค่าปัจจุบันไม่ตรงกับที่คาดไว้ ("${fix.expectedCurrent}") — ข้ามเพื่อความปลอดภัย (อาจมีคนแก้ไปแล้ว)`);
    console.log('');
    continue;
  }

  if (APPLY) {
    await ref.update({ scientific_name: fix.correctedValue });
    console.log('  ✓ บันทึกแล้ว');
  } else {
    console.log('  (dry-run — ยังไม่บันทึก รันซ้ำพร้อม --apply เพื่อบันทึกจริง)');
  }
  console.log('');
}

console.log('เสร็จสิ้น');
process.exit(0);
