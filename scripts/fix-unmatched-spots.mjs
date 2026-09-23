/**
 * fix-unmatched-spots.mjs
 * ─────────────────────────────────────────────────────────────────────────────
 * แก้บันทึกการจับปลาที่ "จับคู่จุดไม่ได้" (จาก audit-unmatched-spots.mjs) 2 กลุ่ม:
 *
 *  กลุ่ม A (นายสว่าง รังสน, ม.ค. 2026, 8 รายการ):
 *    เติม location.spotId + location.spotName = "แก่งคุดคู้" (id 4vmcgHScJXvTJ34Tm5QU)
 *    — ยืนยัน 2026-09-23: 4 รายการกรอก province="แก่งคุดคู้" ชัด, อีก 4 (province="ไม่ระบุ")
 *      เป็นชาวประมง/เครื่องมือ/ช่วงเวลา/กลุ่มปลาเดียวกัน ผู้ใช้ยืนยันให้เติมทั้ง 8
 *
 *  กลุ่ม B (นายวุฒิชัย กาญจนสิน, 5 ก.ค. 2026, 3 รายการ):
 *    ย้ายถังขยะ (soft-delete via archiveFishingRecord) — บันทึกว่างเปล่า ไม่มีจุด/ปลา/เครื่องมือ
 *
 * ต้องใช้ Admin SDK (firestore.rules บังคับ isAdminOrResearcher สำหรับ write)
 *
 * โหมด (dry-run เป็นค่าเริ่มต้น — ไม่แก้จริงจนกว่าจะใส่ --apply):
 *   node --env-file=.env.local scripts/fix-unmatched-spots.mjs                 # dry-run: แสดงสิ่งที่จะทำ
 *   node --env-file=.env.local scripts/fix-unmatched-spots.mjs --apply         # แก้จริง (backup ก่อนเสมอ)
 *   node --env-file=.env.local scripts/fix-unmatched-spots.mjs --rollback <backup.json>
 *
 * backup เก็บที่ scripts/backups/unmatched-spots-<timestamp>.json (คืนค่าได้ทั้ง fill และ archive)
 */
import fs from 'node:fs';
import path from 'node:path';
import admin from 'firebase-admin';
import { archiveFishingRecord } from '../src/lib/fishing-record-lifecycle.js';

const argv = process.argv.slice(2);
const has = (f) => argv.includes(f);
const argValue = (f) => { const i = argv.indexOf(f); return i > -1 ? argv[i + 1] : null; };
const mode = has('--rollback') ? 'rollback' : has('--apply') ? 'apply' : 'dry-run';

// ── กลุ่มที่จะแก้ (id คงที่จากผล audit 2026-09-23) ────────────────────────────
const TARGET_SPOT = { id: '4vmcgHScJXvTJ34Tm5QU', spotName: 'แก่งคุดคู้' };
const FILL_IDS = [
  '9GWgZN7wbvhRq0BEYcng', '9S1LmHX6hznxUI7WZzfd', 'HrV2gKSMCSicUCkDOMll',
  'X8WobsuciZAgIfz02WEa', 'aXbtJpYIlCAolfKmhpwT', 'qMKIrznG8OnmqejKwWcX',
  'vGRSXp020bIZWJFBGg6D', 'ypKbTrztSPPpYr0A7goC',
];
const ARCHIVE_IDS = ['4PB6mTS3H3EAQF93hyPD', 'dHBcOcDP48yrc0l0yVWq', 'zZ3pu0PQJLcoBXu9RNdo'];

const serviceAccountRaw = process.env.FIREBASE_SERVICE_ACCOUNT;
if (!serviceAccountRaw) throw new Error('FIREBASE_SERVICE_ACCOUNT is not configured — run with: node --env-file=.env.local scripts/fix-unmatched-spots.mjs');
const serviceAccount = JSON.parse(serviceAccountRaw);
if (!admin.apps.length) admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
const db = admin.firestore();
const Timestamp = admin.firestore.Timestamp;
const ACTOR = { uid: 'script:fix-unmatched-spots', role: 'admin' };

const backupsDir = path.join('scripts', 'backups');

// ── ROLLBACK ─────────────────────────────────────────────────────────────────
if (mode === 'rollback') {
  const file = argValue('--rollback');
  if (!file) throw new Error('ระบุไฟล์ backup: --rollback <backup.json>');
  const backup = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (backup.projectId && backup.projectId !== serviceAccount.project_id) {
    throw new Error(`Backup เป็นของโปรเจกต์ ${backup.projectId} ไม่ตรงกับ ${serviceAccount.project_id}`);
  }
  console.log(`\n↩️  ROLLBACK จาก ${file} (${backup.filled.length} filled + ${backup.archived.length} archived)`);
  for (const f of backup.filled) {
    // คืน location เดิม (ก่อนเติม)
    await db.collection('fishingRecords').doc(f.recordId).update({ location: f.beforeLocation });
    console.log(`  ✓ คืน location เดิมของ ${f.recordId}`);
  }
  for (const a of backup.archived) {
    // กู้จากถังขยะกลับมา (ย้าย doc กลับ)
    const trashRef = db.collection('fishingRecordsTrash').doc(a.recordId);
    const activeRef = db.collection('fishingRecords').doc(a.recordId);
    await db.runTransaction(async tx => {
      const t = await tx.get(trashRef);
      if (!t.exists) { console.log(`  ⚠ ${a.recordId} ไม่อยู่ในถังขยะแล้ว ข้าม`); return; }
      tx.set(activeRef, t.data().record);
      tx.delete(trashRef);
    });
    console.log(`  ✓ กู้คืน ${a.recordId} จากถังขยะ`);
  }
  console.log('เสร็จสิ้น rollback\n');
  process.exit(0);
}

// ── อ่านสถานะปัจจุบัน + ตรวจก่อนแก้ ──────────────────────────────────────────
console.log(`\nโหมด: ${mode.toUpperCase()}${mode === 'dry-run' ? ' (ยังไม่แก้จริง — ใส่ --apply เพื่อแก้)' : ''}`);
console.log(`เป้าหมายเติมจุด: "${TARGET_SPOT.spotName}" (id ${TARGET_SPOT.id})\n`);

// ยืนยันว่าจุดเป้าหมายมีอยู่จริง
const spotSnap = await db.collection('fishingSpots').doc(TARGET_SPOT.id).get();
if (!spotSnap.exists) throw new Error(`ไม่พบจุด id ${TARGET_SPOT.id} ใน fishingSpots — ยกเลิก`);
const realSpotName = String(spotSnap.data().spotName || '').trim();
if (realSpotName !== TARGET_SPOT.spotName) {
  throw new Error(`ชื่อจุดใน DB "${realSpotName}" ไม่ตรงกับที่คาด "${TARGET_SPOT.spotName}" — ยกเลิกเพื่อความปลอดภัย`);
}
console.log(`✓ ยืนยันจุด "${realSpotName}" มีอยู่จริง\n`);

const backup = { projectId: serviceAccount.project_id, createdAt: new Date().toISOString(), filled: [], archived: [] };

// ── กลุ่ม A: เติมจุด ──────────────────────────────────────────────────────────
console.log(`── กลุ่ม A: เติมจุด "${TARGET_SPOT.spotName}" ให้ ${FILL_IDS.length} รายการ ──`);
for (const id of FILL_IDS) {
  const ref = db.collection('fishingRecords').doc(id);
  const snap = await ref.get();
  if (!snap.exists) { console.log(`  ⚠ ${id} ไม่พบ ข้าม`); continue; }
  const data = snap.data();
  const beforeLocation = data.location || {};
  if (beforeLocation.spotId || String(beforeLocation.spotName || '').trim()) {
    console.log(`  ⚠ ${id} มีจุดอยู่แล้ว (spotId="${beforeLocation.spotId || ''}" spotName="${beforeLocation.spotName || ''}") ข้ามเพื่อความปลอดภัย`);
    continue;
  }
  const newLocation = { ...beforeLocation, spotId: TARGET_SPOT.id, spotName: TARGET_SPOT.spotName };
  backup.filled.push({ recordId: id, beforeLocation });
  console.log(`  ${mode === 'apply' ? '✎' : '·'} ${id}: เติม spotId+spotName="${TARGET_SPOT.spotName}"` +
    `${beforeLocation.province ? ` (เดิม province="${beforeLocation.province}")` : ''}`);
  if (mode === 'apply') {
    await ref.update({ location: newLocation, updatedAt: Timestamp.now() });
  }
}

// ── กลุ่ม B: soft-delete ──────────────────────────────────────────────────────
console.log(`\n── กลุ่ม B: ย้ายถังขยะ ${ARCHIVE_IDS.length} รายการ (บันทึกว่างเปล่า) ──`);
for (const id of ARCHIVE_IDS) {
  const snap = await db.collection('fishingRecords').doc(id).get();
  if (!snap.exists) { console.log(`  ⚠ ${id} ไม่พบ (อาจลบไปแล้ว) ข้าม`); continue; }
  const data = snap.data();
  const fishCount = Array.isArray(data.fishList) ? data.fishList.length : 0;
  // safety: อย่าลบถ้ามีปลาจริง (กันพลาด)
  if (fishCount > 0) {
    console.log(`  ⚠ ${id} มี fishList ${fishCount} รายการ — ไม่ลบ (คาดว่าต้องว่าง) ข้ามเพื่อความปลอดภัย`);
    continue;
  }
  backup.archived.push({ recordId: id, snapshot: data });
  console.log(`  ${mode === 'apply' ? '🗑' : '·'} ${id}: ${mode === 'apply' ? 'ย้ายถังขยะ' : 'จะย้ายถังขยะ'} (ปลา 0)`);
  if (mode === 'apply') {
    await archiveFishingRecord(db, Timestamp, id, ACTOR);
  }
}

// ── เขียน backup (เฉพาะตอน apply) ─────────────────────────────────────────────
if (mode === 'apply') {
  fs.mkdirSync(backupsDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupFile = path.join(backupsDir, `unmatched-spots-${stamp}.json`);
  fs.writeFileSync(backupFile, JSON.stringify(backup, null, 2));
  console.log(`\n💾 backup: ${backupFile}`);
  console.log(`   rollback: node --env-file=.env.local scripts/fix-unmatched-spots.mjs --rollback ${backupFile}`);
}

console.log(`\nสรุป: เติมจุด ${backup.filled.length} · ย้ายถังขยะ ${backup.archived.length}`);
if (mode === 'dry-run') console.log('(dry-run — ยังไม่แก้จริง ใส่ --apply เพื่อดำเนินการ)');
console.log('');
process.exit(0);
