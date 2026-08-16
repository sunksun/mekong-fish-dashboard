#!/usr/bin/env node
/**
 * Migration: re-derive fishingRecords.fishData[].estimatedValue (and the stored
 * totalValue) using the corrected price × weight formula (via fishItemValue).
 *
 * SAFETY MODEL
 *   - Default mode is --dry-run: reads everything, writes NOTHING, prints a full
 *     diff report. This is what you run first and hand to review.
 *   - --apply requires an explicit second flag --confirm, or it refuses.
 *   - --apply always writes a timestamped JSON backup of every affected doc's
 *     PRIOR state BEFORE any Firestore write. If the backup can't be written,
 *     the script aborts before touching Firestore.
 *   - Writes go through Firestore batched writes (≤500 ops/batch).
 *   - On a mid-run failure it STOPS and reports how far it got (no auto-rollback).
 *   - IDEMPOTENT: a second run finds nothing to change.
 *
 * SCOPE: price × weight formula only. Does NOT touch `usage`, does NOT change any
 * `price` value, does NOT distinguish price=0 from missing price (Level B).
 *
 * USAGE
 *   node src/scripts/migrations/estimatedValue-fix/migrate.mjs               # dry-run
 *   node src/scripts/migrations/estimatedValue-fix/migrate.mjs --apply --confirm
 *   (add --limit N to cap docs scanned while testing; --samples N for report size)
 *
 * Credentials: same resolution as src/lib/firebase-admin.js
 *   (FIREBASE_SERVICE_ACCOUNT | FIREBASE_ADMIN_CLIENT_EMAIL+KEY | ADC), or
 *   FIRESTORE_EMULATOR_HOST for local/emulator runs.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  getAdminDb,
  computeRecordFix,
  buildUpdatePayload,
  buildSpeciesPriceStats,
} from './core.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const COLLECTION = 'fishingRecords';
const BATCH_LIMIT = 500;

function parseArgs(argv) {
  const args = { apply: false, confirm: false, limit: Infinity, samples: 20 };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--apply') args.apply = true;
    else if (a === '--confirm') args.confirm = true;
    else if (a === '--dry-run') args.apply = false;
    else if (a === '--limit') args.limit = parseInt(argv[++i], 10) || Infinity;
    else if (a === '--samples') args.samples = parseInt(argv[++i], 10) || 20;
    else { console.error(`Unknown arg: ${a}`); process.exit(2); }
  }
  return args;
}

function fmtBaht(n) {
  return Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// Percentile of a sorted numeric array (p in [0,100]).
function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx];
}

async function main() {
  const args = parseArgs(process.argv);
  const mode = args.apply ? 'APPLY' : 'DRY-RUN';

  console.log('═'.repeat(72));
  console.log(`estimatedValue price×weight migration — mode: ${mode}`);
  console.log(`collection: ${COLLECTION}`);
  if (process.env.FIRESTORE_EMULATOR_HOST) {
    console.log(`⚠ using EMULATOR at ${process.env.FIRESTORE_EMULATOR_HOST}`);
  }
  console.log('═'.repeat(72));

  if (args.apply && !args.confirm) {
    console.error('\n✖ Refusing to apply without --confirm. Re-run with:  --apply --confirm');
    process.exit(2);
  }

  const db = await getAdminDb();

  // ── Read the whole collection ──────────────────────────────────────────────
  const snap = await db.collection(COLLECTION).get();
  let records = snap.docs.map((d) => ({ id: d.id, data: d.data() }));
  const totalScanned = records.length;
  if (Number.isFinite(args.limit)) records = records.slice(0, args.limit);

  // Species price medians power the round-trip price-corruption heuristic.
  const speciesPriceStats = buildSpeciesPriceStats(records);

  // ── Compute fixes ──────────────────────────────────────────────────────────
  const affected = [];       // {id, data, fix, update}
  const allEdgeFlags = [];   // {id, ...flag}
  const allPriceSuspects = [];
  const coincidental = [];   // records where old already == new (maybe hand-fixed)
  const deltas = [];         // per-record |newTotal - oldTotal| for distribution
  let sumOldValue = 0;
  let sumNewValue = 0;

  for (const rec of records) {
    const fix = computeRecordFix(rec.data, { speciesPriceStats });

    // System-wide value totals (use recomputed as truth; old as stored).
    sumNewValue += fix.newTotalValue;
    sumOldValue += fix.items.reduce(
      (s, r) => s + (Number.isFinite(r.oldEstimatedValue) ? r.oldEstimatedValue : 0), 0);

    for (const f of fix.edgeFlags) allEdgeFlags.push({ id: rec.id, ...f });
    for (const s of fix.priceSuspects) allPriceSuspects.push({ id: rec.id, ...s });

    if (fix.changed) {
      const update = buildUpdatePayload(fix);
      if (Object.keys(update).length > 0) {
        affected.push({ id: rec.id, data: rec.data, fix, update });
        const oldT = fix.items.reduce(
          (s, r) => s + (Number.isFinite(r.oldEstimatedValue) ? r.oldEstimatedValue : 0), 0);
        deltas.push(Math.abs(fix.newTotalValue - oldT));
      }
    } else if (fix.items.some((r) => r.coincidentallyEqual && Number.isFinite(r.oldEstimatedValue) && r.oldEstimatedValue !== 0)) {
      coincidental.push(rec.id);
    }
  }

  // ── Report ─────────────────────────────────────────────────────────────────
  const pct = totalScanned ? ((affected.length / records.length) * 100).toFixed(1) : '0';
  console.log(`\nScanned:  ${records.length}${Number.isFinite(args.limit) ? ` (of ${totalScanned} total, --limit applied)` : ''}`);
  console.log(`Affected: ${affected.length}  (${pct}% of scanned)`);
  console.log(`System estimatedValue total:  OLD ${fmtBaht(sumOldValue)} บาท  →  NEW ${fmtBaht(sumNewValue)} บาท  (Δ ${fmtBaht(sumNewValue - sumOldValue)})`);

  // before/after samples
  console.log(`\n── Sample before/after (up to ${args.samples}) ─────────────────────────`);
  console.log('recordId'.padEnd(22), 'fish'.padEnd(16), 'price'.padStart(7), 'weight'.padStart(7), 'count'.padStart(6), 'oldEV'.padStart(10), 'newEV'.padStart(10), 'Δ'.padStart(10));
  let shown = 0;
  for (const a of affected) {
    for (const r of a.fix.items) {
      if (r.delta !== null && Math.abs(r.delta) >= 0.005) {
        console.log(
          a.id.slice(0, 21).padEnd(22),
          String(r.name).slice(0, 15).padEnd(16),
          String(r.price ?? '—').padStart(7),
          String(r.weight ?? '—').padStart(7),
          String(r.count ?? '—').padStart(6),
          fmtBaht(r.oldEstimatedValue ?? 0).padStart(10),
          fmtBaht(r.newEstimatedValue).padStart(10),
          fmtBaht(r.delta).padStart(10),
        );
        if (++shown >= args.samples) break;
      }
    }
    if (shown >= args.samples) break;
  }

  // distribution of per-record absolute delta
  if (deltas.length) {
    const sorted = [...deltas].sort((a, b) => a - b);
    console.log(`\n── |Δ totalValue| per record distribution (บาท) ──────────────`);
    console.log(`  min ${fmtBaht(sorted[0])}  p25 ${fmtBaht(percentile(sorted, 25))}  p50 ${fmtBaht(percentile(sorted, 50))}  p75 ${fmtBaht(percentile(sorted, 75))}  p90 ${fmtBaht(percentile(sorted, 90))}  max ${fmtBaht(sorted[sorted.length - 1])}`);
  }

  // edge cases for human review
  console.log(`\n── Edge cases to REVIEW (not auto-fixed): ${allEdgeFlags.length} ──────`);
  for (const f of allEdgeFlags.slice(0, args.samples)) {
    console.log(`  [${f.type}] ${f.id} · ${f.name}: ${f.detail}`);
  }
  if (allEdgeFlags.length > args.samples) console.log(`  … +${allEdgeFlags.length - args.samples} more (see JSON report)`);

  // coincidental equals (maybe hand-fixed already)
  console.log(`\n── Coincidentally-already-correct records (non-zero, suspicious): ${coincidental.length} ──`);
  if (coincidental.length) console.log('  ' + coincidental.slice(0, args.samples).join(', ') + (coincidental.length > args.samples ? ' …' : ''));

  // price round-trip corruption suspects — POLICY DECISION, never auto-fixed
  console.log(`\n── ⚠ price round-trip corruption SUSPECTS (POLICY DECISION — NOT fixed here): ${allPriceSuspects.length} ──`);
  for (const s of allPriceSuspects.slice(0, args.samples)) {
    console.log(`  ${s.id} · ${s.name}: ${s.reason}`);
  }
  if (allPriceSuspects.length > args.samples) console.log(`  … +${allPriceSuspects.length - args.samples} more (see JSON report)`);

  // Always write a full machine-readable report next to backups for review.
  const reportDir = path.resolve(__dirname, '../../../../migration-reports');
  fs.mkdirSync(reportDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const reportPath = path.join(reportDir, `estimatedValue-fix-${mode}-${stamp}.json`);
  fs.writeFileSync(reportPath, JSON.stringify({
    mode, scannedAt: new Date().toISOString(),
    totalScanned, scanned: records.length, affected: affected.length,
    sumOldValue, sumNewValue, valueDelta: sumNewValue - sumOldValue,
    affectedIds: affected.map((a) => a.id),
    edgeFlags: allEdgeFlags, priceSuspects: allPriceSuspects,
    coincidental,
  }, null, 2));
  console.log(`\nFull report written: ${reportPath}`);

  if (!args.apply) {
    console.log('\n✔ DRY-RUN complete. No data written. Re-run with --apply --confirm to write.');
    process.exit(0);
  }

  if (affected.length === 0) {
    console.log('\n✔ Nothing to apply — collection already consistent (idempotent no-op).');
    process.exit(0);
  }

  // ── APPLY: backup first, abort if backup fails ─────────────────────────────
  const backupDir = path.resolve(__dirname, '../../../../migration-backups');
  fs.mkdirSync(backupDir, { recursive: true });
  const backupPath = path.join(backupDir, `estimatedValue-fix-${stamp}.json`);
  const backup = affected.map((a) => ({
    id: a.id,
    // store prior state of ONLY the fields we may overwrite, for exact rollback
    before: {
      fishData: a.data.fishData ?? null,
      totalValue: a.data.totalValue ?? null,
    },
  }));
  try {
    fs.writeFileSync(backupPath, JSON.stringify({
      createdAt: new Date().toISOString(), collection: COLLECTION,
      count: backup.length, records: backup,
    }, null, 2));
    // verify it is readable and parses before proceeding
    JSON.parse(fs.readFileSync(backupPath, 'utf8'));
  } catch (e) {
    console.error(`\n✖ Backup FAILED (${e.message}). Aborting before any write.`);
    process.exit(1);
  }
  console.log(`\n✔ Backup written & verified: ${backupPath}  (${backup.length} records)`);

  // ── Batched writes ─────────────────────────────────────────────────────────
  const succeeded = [];
  const failed = [];
  console.log(`\nApplying ${affected.length} updates in batches of ${BATCH_LIMIT}…`);
  for (let i = 0; i < affected.length; i += BATCH_LIMIT) {
    const chunk = affected.slice(i, i + BATCH_LIMIT);
    const batch = db.batch();
    for (const a of chunk) batch.update(db.collection(COLLECTION).doc(a.id), a.update);
    try {
      await batch.commit();
      for (const a of chunk) succeeded.push(a.id);
      console.log(`  batch ${i / BATCH_LIMIT + 1}: committed ${chunk.length} (total ${succeeded.length})`);
    } catch (e) {
      for (const a of chunk) failed.push(a.id);
      console.error(`\n✖ Batch starting at index ${i} FAILED: ${e.message}`);
      console.error(`  Committed so far: ${succeeded.length}/${affected.length}.`);
      console.error(`  STOPPING (no auto-rollback). To revert, run rollback.mjs with:`);
      console.error(`    ${backupPath}`);
      console.error(`  Remaining ${affected.length - succeeded.length} records were NOT written.`);
      process.exit(1);
    }
  }

  console.log(`\n✔ APPLY complete. Wrote ${succeeded.length}, failed ${failed.length}.`);
  console.log(`  Backup for rollback: ${backupPath}`);
  process.exit(0);
}

main().catch((e) => { console.error('Fatal:', e); process.exit(1); });
