#!/usr/bin/env node
/**
 * Rollback for the totalWeight/totalValue migration. Reads a backup JSON
 * produced by migrate.mjs --apply and restores each doc's prior totalWeight /
 * totalValue.
 *
 * SAME safety model as migrate.mjs:
 *   - Default --dry-run: shows what would be restored, writes nothing.
 *   - --apply requires --confirm.
 *   - Batched writes (≤500), stop-and-report on failure, idempotent.
 *
 * USAGE
 *   node .../rollback.mjs ./migration-backups/totalWeight-fix-<stamp>.json
 *   node .../rollback.mjs <backup.json> --apply --confirm
 */
import fs from 'node:fs';
import { getAdminDb, nearlyEqual } from './core.mjs';

const COLLECTION = 'fishingRecords';
const BATCH_LIMIT = 500;

function parseArgs(argv) {
  const args = { backupPath: null, apply: false, confirm: false };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--apply') args.apply = true;
    else if (a === '--confirm') args.confirm = true;
    else if (a === '--dry-run') args.apply = false;
    else if (!a.startsWith('--')) args.backupPath = a;
    else { console.error(`Unknown arg: ${a}`); process.exit(2); }
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv);
  const mode = args.apply ? 'APPLY' : 'DRY-RUN';

  if (!args.backupPath) {
    console.error('✖ Provide a backup JSON path.\n  Usage: rollback.mjs <backup.json> [--apply --confirm]');
    process.exit(2);
  }
  if (args.apply && !args.confirm) {
    console.error('✖ Refusing to apply rollback without --confirm.');
    process.exit(2);
  }

  let backup;
  try {
    backup = JSON.parse(fs.readFileSync(args.backupPath, 'utf8'));
  } catch (e) {
    console.error(`✖ Cannot read/parse backup: ${e.message}`);
    process.exit(1);
  }
  const rows = Array.isArray(backup.records) ? backup.records : [];
  console.log('═'.repeat(72));
  console.log(`ROLLBACK — mode: ${mode}`);
  console.log(`backup: ${args.backupPath}  (created ${backup.createdAt}, ${rows.length} records)`);
  if (process.env.FIRESTORE_EMULATOR_HOST) console.log(`⚠ EMULATOR ${process.env.FIRESTORE_EMULATOR_HOST}`);
  console.log('═'.repeat(72));

  const db = await getAdminDb();

  // Determine which docs actually differ from their backed-up prior state, so a
  // second rollback run is a no-op (idempotent).
  const toRestore = [];
  for (const row of rows) {
    const snap = await db.collection(COLLECTION).doc(row.id).get();
    if (!snap.exists) { console.warn(`  ! ${row.id} no longer exists, skipping`); continue; }
    const cur = snap.data();
    const before = row.before || {};
    const restore = {};
    if (before.totalWeight !== undefined && before.totalWeight !== null &&
        !nearlyEqual(cur.totalWeight, before.totalWeight)) {
      restore.totalWeight = before.totalWeight;
    }
    if (before.totalValue !== undefined && before.totalValue !== null &&
        !nearlyEqual(cur.totalValue, before.totalValue)) {
      restore.totalValue = before.totalValue;
    }
    if (Object.keys(restore).length) toRestore.push({ id: row.id, restore });
  }

  console.log(`\nWould restore ${toRestore.length} of ${rows.length} records (rest already match backup).`);
  for (const r of toRestore.slice(0, 20)) {
    console.log(`  ${r.id}: restore [${Object.keys(r.restore).join(', ')}]`);
  }

  if (!args.apply) {
    console.log('\n✔ DRY-RUN complete. No data written. Add --apply --confirm to restore.');
    process.exit(0);
  }
  if (toRestore.length === 0) {
    console.log('\n✔ Nothing to restore (idempotent no-op).');
    process.exit(0);
  }

  const succeeded = [];
  for (let i = 0; i < toRestore.length; i += BATCH_LIMIT) {
    const chunk = toRestore.slice(i, i + BATCH_LIMIT);
    const batch = db.batch();
    for (const r of chunk) batch.update(db.collection(COLLECTION).doc(r.id), r.restore);
    try {
      await batch.commit();
      for (const r of chunk) succeeded.push(r.id);
      console.log(`  batch ${i / BATCH_LIMIT + 1}: restored ${chunk.length} (total ${succeeded.length})`);
    } catch (e) {
      console.error(`\n✖ Rollback batch at index ${i} FAILED: ${e.message}`);
      console.error(`  Restored ${succeeded.length}/${toRestore.length} before failure. STOPPING.`);
      process.exit(1);
    }
  }
  console.log(`\n✔ ROLLBACK complete. Restored ${succeeded.length} records.`);
  process.exit(0);
}

main().catch((e) => { console.error('Fatal:', e); process.exit(1); });
