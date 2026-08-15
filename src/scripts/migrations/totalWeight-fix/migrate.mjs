#!/usr/bin/env node
/**
 * Migration: re-derive fishingRecords.totalWeight / totalValue (record-level)
 * using computeFishListTotals() — the same formula the server now always
 * applies server-side on PUT/PATCH (commit 210a1cc). Historical docs edited
 * through the web form before that fix may still carry a totalWeight/totalValue
 * that drifted from the fishList/fishData actually saved alongside it.
 *
 * SCOPE: totalWeight/totalValue (record-level) ONLY. Does NOT touch
 * fishData[].estimatedValue — that is the separate estimatedValue-fix
 * migration; run it independently if a doc also needs that field corrected.
 *
 * SAFETY MODEL (same as estimatedValue-fix/migrate.mjs)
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
 * USAGE
 *   node src/scripts/migrations/totalWeight-fix/migrate.mjs               # dry-run
 *   node src/scripts/migrations/totalWeight-fix/migrate.mjs --apply --confirm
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
  percentile,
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

function fmtKg(n) {
  return Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function fmtBaht(n) {
  return Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

async function main() {
  const args = parseArgs(process.argv);
  const mode = args.apply ? 'APPLY' : 'DRY-RUN';

  console.log('═'.repeat(72));
  console.log(`totalWeight/totalValue record-level migration — mode: ${mode}`);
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

  // ── Compute fixes ────────────────────────────────────────────────────────
  const affected = [];       // {id, data, fix, update}
  const allEdgeFlags = [];   // {id, ...flag}
  const coincidental = [];   // records where old already == new (maybe hand-fixed)
  const deltaWeights = [];   // per-record |Δ totalWeight| for distribution (finite only)
  const deltaValues = [];    // per-record |Δ totalValue| for distribution (finite only)
  let nonFiniteWeightDeltas = 0; // count of affected records excluded from the weight distribution
  let nonFiniteValueDeltas = 0;  // count of affected records excluded from the value distribution
  let sumOldWeight = 0, sumNewWeight = 0;
  let sumOldValue = 0, sumNewValue = 0;

  for (const rec of records) {
    const fix = computeRecordFix(rec.data);

    sumOldWeight += Number.isFinite(fix.oldTotalWeight) ? fix.oldTotalWeight : 0;
    sumNewWeight += fix.newTotalWeight;
    sumOldValue += Number.isFinite(fix.oldTotalValue) ? fix.oldTotalValue : 0;
    sumNewValue += fix.newTotalValue;

    for (const f of fix.edgeFlags) allEdgeFlags.push({ id: rec.id, ...f });

    if (fix.changed) {
      const update = buildUpdatePayload(fix);
      if (Object.keys(update).length > 0) {
        affected.push({ id: rec.id, data: rec.data, fix, update });
        // A NaN delta means the stored old value itself was non-numeric (e.g. a
        // corrupted totalWeight string) — exclude it from the distribution so it
        // can't skew percentile()/min/max, but count it so the report doesn't
        // silently under-report how many affected records this happened to.
        if (fix.weightChanged) {
          const dw = Math.abs(fix.deltaWeight);
          if (Number.isFinite(dw)) deltaWeights.push(dw); else nonFiniteWeightDeltas++;
        }
        if (fix.valueChanged) {
          const dv = Math.abs(fix.deltaValue);
          if (Number.isFinite(dv)) deltaValues.push(dv); else nonFiniteValueDeltas++;
        }
      }
    } else if (
      (fix.oldTotalWeight !== undefined && fix.oldTotalWeight !== 0) ||
      (fix.oldTotalValue !== undefined && fix.oldTotalValue !== 0)
    ) {
      coincidental.push(rec.id);
    }
  }

  // ── Report ─────────────────────────────────────────────────────────────────
  const pct = records.length ? ((affected.length / records.length) * 100).toFixed(1) : '0';
  console.log(`\nScanned:  ${records.length}${Number.isFinite(args.limit) ? ` (of ${totalScanned} total, --limit applied)` : ''}`);
  console.log(`Affected: ${affected.length}  (${pct}% of scanned)`);
  console.log(`System totalWeight:  OLD ${fmtKg(sumOldWeight)} กก.  →  NEW ${fmtKg(sumNewWeight)} กก.  (Δ ${fmtKg(sumNewWeight - sumOldWeight)})`);
  console.log(`System totalValue:   OLD ${fmtBaht(sumOldValue)} บาท  →  NEW ${fmtBaht(sumNewValue)} บาท  (Δ ${fmtBaht(sumNewValue - sumOldValue)})`);

  // before/after samples
  console.log(`\n── Sample before/after (up to ${args.samples}) ─────────────────────────`);
  console.log(
    'recordId'.padEnd(22),
    'items'.padStart(6),
    'oldW'.padStart(10), 'newW'.padStart(10), 'ΔW'.padStart(9),
    'oldV'.padStart(11), 'newV'.padStart(11), 'ΔV'.padStart(10),
  );
  for (const a of affected.slice(0, args.samples)) {
    // oldTotalWeight/oldTotalValue are `undefined` both when the field is
    // truly absent AND when it's present-but-blank ("" / null) — in both
    // cases there's no real old value, so render "—" rather than a
    // misleading "0.00" (which would look identical to a genuine stored 0).
    // Same for deltaWeight/deltaValue: `null` means "no old value to diff
    // against" (a blank-field fill-in), not "the delta happens to be zero".
    console.log(
      a.id.slice(0, 21).padEnd(22),
      String(a.fix.itemCount).padStart(6),
      (a.fix.oldTotalWeight === undefined ? '—' : fmtKg(a.fix.oldTotalWeight)).padStart(10),
      fmtKg(a.fix.newTotalWeight).padStart(10),
      (a.fix.weightChanged && a.fix.deltaWeight !== null ? fmtKg(a.fix.deltaWeight) : '—').padStart(9),
      (a.fix.oldTotalValue === undefined ? '—' : fmtBaht(a.fix.oldTotalValue)).padStart(11),
      fmtBaht(a.fix.newTotalValue).padStart(11),
      (a.fix.valueChanged && a.fix.deltaValue !== null ? fmtBaht(a.fix.deltaValue) : '—').padStart(10),
    );
  }
  if (affected.length > args.samples) console.log(`  … +${affected.length - args.samples} more (see JSON report)`);

  // distribution of per-record absolute delta (deltaWeights/deltaValues are
  // pre-filtered to finite values only — see the exclusion counters above)
  if (deltaWeights.length) {
    const sorted = [...deltaWeights].sort((a, b) => a - b);
    console.log(`\n── |Δ totalWeight| per record distribution (กก.) ──────────────`);
    console.log(`  min ${fmtKg(sorted[0])}  p25 ${fmtKg(percentile(deltaWeights, 25))}  p50 ${fmtKg(percentile(deltaWeights, 50))}  p75 ${fmtKg(percentile(deltaWeights, 75))}  p90 ${fmtKg(percentile(deltaWeights, 90))}  max ${fmtKg(sorted[sorted.length - 1])}`);
  }
  if (nonFiniteWeightDeltas > 0) {
    console.log(`  ⚠ ${nonFiniteWeightDeltas} affected record(s) excluded from this distribution — their stored totalWeight was non-numeric (NaN delta). See JSON report / re-check those docs manually.`);
  }
  if (deltaValues.length) {
    const sorted = [...deltaValues].sort((a, b) => a - b);
    console.log(`\n── |Δ totalValue| per record distribution (บาท) ──────────────`);
    console.log(`  min ${fmtBaht(sorted[0])}  p25 ${fmtBaht(percentile(deltaValues, 25))}  p50 ${fmtBaht(percentile(deltaValues, 50))}  p75 ${fmtBaht(percentile(deltaValues, 75))}  p90 ${fmtBaht(percentile(deltaValues, 90))}  max ${fmtBaht(sorted[sorted.length - 1])}`);
  }
  if (nonFiniteValueDeltas > 0) {
    console.log(`  ⚠ ${nonFiniteValueDeltas} affected record(s) excluded from this distribution — their stored totalValue was non-numeric (NaN delta). See JSON report / re-check those docs manually.`);
  }

  // edge cases — split into "intentionally skipped" (known, expected pattern,
  // no action needed) vs "needs human review" (genuinely uncertain/suspicious)
  const skippedFlags = allEdgeFlags.filter((f) => f.type === 'unidentified-catch-skipped');
  const reviewFlags = allEdgeFlags.filter((f) => f.type !== 'unidentified-catch-skipped');

  console.log(`\n── Records skipped intentionally (ไม่ทราบชนิดปลา / unidentified catch): ${skippedFlags.length} ──`);
  console.log(`  totalWeight left untouched — will self-correct via PATCH edit (210a1cc) if fishList is added later.`);
  for (const f of skippedFlags.slice(0, args.samples)) {
    console.log(`  [${f.type}] ${f.id}: ${f.detail}`);
  }
  if (skippedFlags.length > args.samples) console.log(`  … +${skippedFlags.length - args.samples} more (see JSON report)`);

  console.log(`\n── Edge cases to REVIEW (not auto-fixed): ${reviewFlags.length} ──────`);
  for (const f of reviewFlags.slice(0, args.samples)) {
    console.log(`  [${f.type}] ${f.id}: ${f.detail}`);
  }
  if (reviewFlags.length > args.samples) console.log(`  … +${reviewFlags.length - args.samples} more (see JSON report)`);

  // coincidental equals (maybe hand-fixed already, or genuinely correct)
  console.log(`\n── Records already consistent, non-zero (no action needed): ${coincidental.length} ──`);

  // Always write a full machine-readable report next to backups for review.
  const reportDir = path.resolve(__dirname, '../../../../migration-reports');
  fs.mkdirSync(reportDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const reportPath = path.join(reportDir, `totalWeight-fix-${mode}-${stamp}.json`);
  fs.writeFileSync(reportPath, JSON.stringify({
    mode, scannedAt: new Date().toISOString(),
    totalScanned, scanned: records.length, affected: affected.length,
    sumOldWeight, sumNewWeight, weightDelta: sumNewWeight - sumOldWeight,
    sumOldValue, sumNewValue, valueDelta: sumNewValue - sumOldValue,
    nonFiniteWeightDeltas, nonFiniteValueDeltas,
    affectedIds: affected.map((a) => a.id),
    edgeFlags: allEdgeFlags,
    skippedUnidentifiedCatchCount: skippedFlags.length,
    reviewNeededCount: reviewFlags.length,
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
  const backupPath = path.join(backupDir, `totalWeight-fix-${stamp}.json`);
  const backup = affected.map((a) => ({
    id: a.id,
    // store prior state of ONLY the fields we may overwrite, for exact rollback
    before: {
      totalWeight: a.data.totalWeight ?? null,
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
