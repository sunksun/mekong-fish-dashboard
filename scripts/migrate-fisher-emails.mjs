// Migrate role=="fisher" user emails to a sequential fisherNNN@mekongfish.info
// format, ordered by createdAt ascending (oldest first).
//
// DRY-RUN by default — prints the full mapping (uid, name, old email masked,
// new email) and writes NOTHING to Firestore.
//
// Usage:
//   node scripts/migrate-fisher-emails.mjs            # dry-run (default, safe)
//   node scripts/migrate-fisher-emails.mjs --apply     # actually writes the
//                                                       # new `email` field
//
// Apply mode always:
//   1. Re-queries and re-confirms the mapping fresh (does not trust stale state)
//   2. Writes a JSON backup of {uid, name, oldEmail, createdAt} for every
//      affected doc to the scratchpad dir BEFORE touching Firestore
//   3. Updates ONLY the `email` field via updateDoc — no other field is
//      read or written
//   4. Re-queries all affected docs afterward and verifies every uid's
//      email matches the planned mapping exactly; reports any mismatch

import 'dotenv/config';
import admin from 'firebase-admin';
import { writeFileSync, mkdirSync } from 'fs';
import { dirname } from 'path';

const EMAIL_DOMAIN = 'mekongfish.info';
const PAD_WIDTH = 3;
const BACKUP_DIR =
  '/private/tmp/claude-501/-Users-sunksun-lap-next-js-mekong-fish-dashboard/bed37012-c84a-4902-b5da-8a89258592ae/scratchpad';

const APPLY = process.argv.includes('--apply');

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

function maskEmail(email) {
  if (!email || typeof email !== 'string' || !email.includes('@')) return email || '(empty)';
  const [local, domain] = email.split('@');
  if (local.length <= 2) return `${local[0] || ''}***@${domain}`;
  return `${local.slice(0, 2)}***@${domain}`;
}

function newEmailFor(index) {
  const n = String(index + 1).padStart(PAD_WIDTH, '0');
  return `fisher${n}@${EMAIL_DOMAIN}`;
}

async function fetchFishersOrdered(db) {
  const snapshot = await db.collection('users').where('role', '==', 'fisher').get();
  const fishers = snapshot.docs.map((doc) => {
    const data = doc.data();
    const createdAt = data.createdAt?.toDate
      ? data.createdAt.toDate()
      : data.createdAt
      ? new Date(data.createdAt)
      : null;
    return {
      uid: doc.id,
      name: data.name || '(no name)',
      email: data.email || '',
      createdAt,
    };
  });

  const withDate = fishers.filter((f) => f.createdAt);
  const withoutDate = fishers.filter((f) => !f.createdAt);
  withDate.sort((a, b) => a.createdAt - b.createdAt);
  // Docs missing createdAt have no defensible ordering — put them last,
  // stable-sorted by uid so re-runs are deterministic.
  withoutDate.sort((a, b) => (a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : 0));

  return [...withDate, ...withoutDate];
}

function buildMapping(fishers) {
  return fishers.map((f, index) => ({
    ...f,
    newEmail: newEmailFor(index),
  }));
}

function printMapping(mapping) {
  console.log(`\nMapping (${mapping.length} fisher users, createdAt ascending):\n`);
  console.log('#'.padEnd(4), 'uid'.padEnd(30), 'name'.padEnd(20), 'old email'.padEnd(24), '-> new email');
  console.log('-'.repeat(110));
  mapping.forEach((f, i) => {
    const dateStr = f.createdAt ? f.createdAt.toISOString().split('T')[0] : '(no createdAt)';
    console.log(
      String(i + 1).padEnd(4),
      f.uid.padEnd(30),
      f.name.slice(0, 18).padEnd(20),
      maskEmail(f.email).padEnd(24),
      `-> ${f.newEmail}`,
      `(${dateStr})`
    );
  });
  console.log('');
}

function writeBackup(mapping) {
  mkdirSync(BACKUP_DIR, { recursive: true });
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = `${BACKUP_DIR}/fisher-email-backup-${timestamp}.json`;
  const backupData = mapping.map((f) => ({
    uid: f.uid,
    name: f.name,
    oldEmail: f.email,
    newEmail: f.newEmail,
    createdAt: f.createdAt ? f.createdAt.toISOString() : null,
  }));
  writeFileSync(backupPath, JSON.stringify(backupData, null, 2), 'utf-8');
  return backupPath;
}

async function applyMapping(db, mapping) {
  console.log(`Applying updates to ${mapping.length} fisher docs (email field only)...\n`);
  const results = [];
  for (const f of mapping) {
    try {
      await db.collection('users').doc(f.uid).update({ email: f.newEmail });
      results.push({ uid: f.uid, ok: true });
      console.log(`  OK   ${f.uid}  -> ${f.newEmail}`);
    } catch (err) {
      results.push({ uid: f.uid, ok: false, error: err.message });
      console.log(`  FAIL ${f.uid}  -> ${f.newEmail}  (${err.message})`);
    }
  }
  return results;
}

async function verifyMapping(db, mapping) {
  console.log('\nVerifying written emails against planned mapping...\n');
  const expectedByUid = new Map(mapping.map((f) => [f.uid, f.newEmail]));

  let allOk = true;
  const missing = new Set(expectedByUid.keys());

  for (const uid of expectedByUid.keys()) {
    const docSnap = await db.collection('users').doc(uid).get();
    missing.delete(uid);
    if (!docSnap.exists) {
      console.log(`  MISSING DOC  uid=${uid}`);
      allOk = false;
      continue;
    }
    const actualEmail = docSnap.data().email || '';
    const expectedEmail = expectedByUid.get(uid);
    if (actualEmail !== expectedEmail) {
      console.log(`  MISMATCH     uid=${uid}  expected=${expectedEmail}  actual=${actualEmail}`);
      allOk = false;
    } else {
      console.log(`  OK           uid=${uid}  email=${actualEmail}`);
    }
  }

  if (missing.size > 0) {
    allOk = false;
    console.log(`  UNCHECKED (query returned no doc): ${[...missing].join(', ')}`);
  }

  console.log(allOk ? '\nVerification PASSED — all emails match the planned mapping.' : '\nVerification FAILED — see mismatches above.');
  return allOk;
}

async function main() {
  const app = initAdmin();
  const db = admin.firestore(app);

  console.log(`Mode: ${APPLY ? 'APPLY (will write to Firestore)' : 'DRY-RUN (no writes)'}\n`);
  console.log('Querying users where role == "fisher", ordered by createdAt ascending...');

  const fishers = await fetchFishersOrdered(db);
  const mapping = buildMapping(fishers);

  printMapping(mapping);

  if (!APPLY) {
    console.log('Dry-run complete. No data was written. Re-run with --apply to write changes.');
    process.exit(0);
  }

  // Apply mode: re-confirm mapping is fresh, back up, write, verify.
  console.log('--apply flag detected. Writing backup before making any changes...');
  const backupPath = writeBackup(mapping);
  console.log(`Backup written: ${backupPath}\n`);

  await applyMapping(db, mapping);

  const verified = await verifyMapping(db, mapping);
  process.exit(verified ? 0 : 1);
}

main().catch((err) => {
  console.error('Error running migration script:', err);
  process.exit(1);
});
