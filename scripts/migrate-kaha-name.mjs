import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import admin from 'firebase-admin';

const FROM = 'กะแห';
const TO = 'กระแห';
const EXPECTED_SCIENTIFIC_NAME = /^Barbonymus\s+schwanenfeldii\b/i;
const SPECIES_FIELDS = ['common_name_thai', 'thai_name'];
const RECORD_FIELDS = ['name', 'commonName'];
const mode = process.argv[2] || '--dry-run';
const backupArg = process.argv[3];

if (!['--dry-run', '--apply', '--verify', '--rollback'].includes(mode)) {
  throw new Error('Usage: node scripts/migrate-kaha-name.mjs [--dry-run|--apply|--verify|--rollback <backup.json>]');
}
if (mode === '--rollback' && !backupArg) {
  throw new Error('--rollback requires a backup JSON path');
}

const serviceAccountRaw = process.env.FIREBASE_SERVICE_ACCOUNT;
if (!serviceAccountRaw) throw new Error('FIREBASE_SERVICE_ACCOUNT is not configured');
const serviceAccount = JSON.parse(serviceAccountRaw);
if (!admin.apps.length) {
  admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
}
const db = admin.firestore();

function encode(value) {
  if (value instanceof admin.firestore.Timestamp) {
    return { __type: 'timestamp', seconds: value.seconds, nanoseconds: value.nanoseconds };
  }
  if (value instanceof admin.firestore.GeoPoint) {
    return { __type: 'geopoint', latitude: value.latitude, longitude: value.longitude };
  }
  if (value instanceof admin.firestore.DocumentReference) {
    return { __type: 'reference', path: value.path };
  }
  if (Buffer.isBuffer(value)) return { __type: 'buffer', base64: value.toString('base64') };
  if (Array.isArray(value)) return value.map(encode);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, encode(value[key])]));
  }
  return value;
}

function hash(value) {
  return crypto.createHash('sha256').update(JSON.stringify(encode(value))).digest('hex');
}

function exact(value, expected) {
  return typeof value === 'string' && value.trim() === expected;
}

function normalizePermittedNames(collectionName, data) {
  const copy = structuredClone(encode(data));
  if (collectionName === 'fish_species') {
    for (const field of SPECIES_FIELDS) {
      if (exact(copy[field], FROM) || exact(copy[field], TO)) copy[field] = '__CANONICAL_KAHA__';
    }
  }
  if (collectionName === 'fishingRecords' && Array.isArray(copy.fishList)) {
    for (const fish of copy.fishList) {
      for (const field of RECORD_FIELDS) {
        if (exact(fish?.[field], FROM) || exact(fish?.[field], TO)) fish[field] = '__CANONICAL_KAHA__';
      }
    }
  }
  return copy;
}

function collectionFingerprint(collectionName, snap) {
  return hash(snap.docs.map(doc => ({
    id: doc.id,
    data: normalizePermittedNames(collectionName, doc.data()),
  })));
}

async function scan() {
  const [speciesSnap, recordsSnap] = await Promise.all([
    db.collection('fish_species').get(),
    db.collection('fishingRecords').get(),
  ]);
  const speciesTargets = [];
  const canonicalConflicts = [];
  const recordTargets = [];
  let matchedRecordFields = 0;

  for (const doc of speciesSnap.docs) {
    const data = doc.data();
    const fromFields = SPECIES_FIELDS.filter(field => exact(data[field], FROM));
    const toFields = SPECIES_FIELDS.filter(field => exact(data[field], TO));
    if (toFields.length) canonicalConflicts.push({ id: doc.id, fields: toFields });
    if (!fromFields.length) continue;
    if (!EXPECTED_SCIENTIFIC_NAME.test(String(data.scientific_name || ''))) {
      throw new Error(`Species ${doc.id} has ${FROM} but unexpected scientific_name`);
    }
    speciesTargets.push({ doc, data, fields: fromFields });
  }

  for (const doc of recordsSnap.docs) {
    const data = doc.data();
    if (!Array.isArray(data.fishList)) continue;
    const matches = [];
    data.fishList.forEach((fish, index) => {
      const fields = RECORD_FIELDS.filter(field => exact(fish?.[field], FROM));
      if (fields.length) {
        matches.push({ index, fields });
        matchedRecordFields += fields.length;
      }
    });
    if (matches.length) recordTargets.push({ doc, data, matches });
  }

  return {
    speciesSnap,
    recordsSnap,
    speciesTargets,
    canonicalConflicts,
    recordTargets,
    matchedRecordFields,
    fingerprints: {
      fish_species: collectionFingerprint('fish_species', speciesSnap),
      fishingRecords: collectionFingerprint('fishingRecords', recordsSnap),
    },
  };
}

function publicReport(result) {
  return {
    projectId: serviceAccount.project_id,
    mode,
    rename: { from: FROM, to: TO },
    collectionSizes: {
      fish_species: result.speciesSnap.size,
      fishingRecords: result.recordsSnap.size,
    },
    fishSpecies: result.speciesTargets.map(({ doc, data, fields }) => ({
      id: doc.id,
      fields,
      scientific_name: data.scientific_name,
      local_name: data.local_name,
    })),
    fishingRecords: {
      matchedDocuments: result.recordTargets.length,
      matchedFishItems: result.recordTargets.reduce((sum, item) => sum + item.matches.length, 0),
      matchedFields: result.matchedRecordFields,
      documentIds: result.recordTargets.map(({ doc }) => doc.id),
    },
    canonicalConflicts: result.canonicalConflicts,
    normalizedFingerprints: result.fingerprints,
  };
}

function assertSafe(result, { allowNoTargets = false } = {}) {
  if (result.canonicalConflicts.length) throw new Error(`Found pre-existing ${TO} species conflict`);
  if (!allowNoTargets && result.speciesTargets.length !== 1) {
    throw new Error(`Expected exactly 1 matching fish_species document; found ${result.speciesTargets.length}`);
  }
  if (!allowNoTargets && result.recordTargets.length === 0) {
    throw new Error('No matching fishingRecords documents found');
  }
  for (const target of result.recordTargets) {
    for (const match of target.matches) {
      if (match.fields.length !== 2 || !match.fields.includes('name') || !match.fields.includes('commonName')) {
        throw new Error(`Ambiguous name fields in fishingRecords/${target.doc.id} fishList[${match.index}]`);
      }
      const fish = target.data.fishList[match.index];
      if (fish.localName !== 'โมง, หางแดง') {
        throw new Error(`Unexpected localName in fishingRecords/${target.doc.id} fishList[${match.index}]`);
      }
    }
  }
}

async function writeBackup(result) {
  const now = new Date().toISOString().replace(/[:.]/g, '-');
  const relative = path.join('migration-backups', `kaha-name-${now}.json`);
  const payload = {
    schemaVersion: 1,
    projectId: serviceAccount.project_id,
    createdAt: new Date().toISOString(),
    rename: { from: FROM, to: TO },
    fingerprintsBefore: result.fingerprints,
    fishSpecies: result.speciesTargets.map(({ doc, data }) => ({
      id: doc.id,
      updateTime: doc.updateTime.toDate().toISOString(),
      fields: Object.fromEntries(SPECIES_FIELDS.map(field => [field, data[field] ?? null])),
    })),
    fishingRecords: result.recordTargets.map(({ doc, data }) => ({
      id: doc.id,
      updateTime: doc.updateTime.toDate().toISOString(),
      fishList: encode(data.fishList),
    })),
  };
  payload.checksum = hash(payload);
  await fs.mkdir(path.dirname(relative), { recursive: true });
  await fs.writeFile(relative, `${JSON.stringify(payload, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
  return { relative, checksum: payload.checksum };
}

async function applyMigration(before) {
  assertSafe(before);
  const backup = await writeBackup(before);
  const batch = db.batch();
  for (const { doc, fields } of before.speciesTargets) {
    batch.update(doc.ref, Object.fromEntries(fields.map(field => [field, TO])), {
      lastUpdateTime: doc.updateTime,
    });
  }
  for (const { doc, data } of before.recordTargets) {
    const fishList = data.fishList.map(fish => {
      const copy = { ...fish };
      for (const field of RECORD_FIELDS) if (exact(copy[field], FROM)) copy[field] = TO;
      return copy;
    });
    batch.update(doc.ref, { fishList }, { lastUpdateTime: doc.updateTime });
  }
  await batch.commit();

  const after = await scan();
  if (after.speciesTargets.length || after.recordTargets.length || after.matchedRecordFields) {
    throw new Error(`Post-write verification failed: ${FROM} still remains in target fields`);
  }
  if (after.speciesSnap.size !== before.speciesSnap.size || after.recordsSnap.size !== before.recordsSnap.size) {
    throw new Error('Post-write verification failed: collection document count changed');
  }
  if (after.fingerprints.fish_species !== before.fingerprints.fish_species ||
      after.fingerprints.fishingRecords !== before.fingerprints.fishingRecords) {
    throw new Error('Post-write verification failed: data outside the permitted name fields changed');
  }
  return { backup, after };
}

async function rollback(file) {
  const raw = await fs.readFile(file, 'utf8');
  const payload = JSON.parse(raw);
  const checksum = payload.checksum;
  delete payload.checksum;
  if (hash(payload) !== checksum) throw new Error('Backup checksum mismatch');
  if (payload.projectId !== serviceAccount.project_id) throw new Error('Backup belongs to a different Firebase project');
  const batch = db.batch();
  for (const item of payload.fishSpecies) {
    batch.update(db.collection('fish_species').doc(item.id), item.fields);
  }
  for (const item of payload.fishingRecords) {
    batch.update(db.collection('fishingRecords').doc(item.id), { fishList: item.fishList });
  }
  await batch.commit();
  return { restoredSpecies: payload.fishSpecies.length, restoredRecords: payload.fishingRecords.length };
}

if (mode === '--rollback') {
  console.log(JSON.stringify({ success: true, mode, ...(await rollback(backupArg)) }, null, 2));
} else {
  const before = await scan();
  if (mode === '--apply') {
    const result = await applyMigration(before);
    console.log(JSON.stringify({
      success: true,
      ...publicReport(before),
      backup: result.backup,
      verification: {
        oldNameRemaining: 0,
        collectionSizesUnchanged: true,
        nonTargetDataFingerprintUnchanged: true,
      },
    }, null, 2));
  } else {
    if (mode === '--dry-run') assertSafe(before);
    console.log(JSON.stringify({ success: true, ...publicReport(before) }, null, 2));
  }
}
