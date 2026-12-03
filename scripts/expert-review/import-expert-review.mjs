// Write the expert's results back to Firestore as per-fish verification.
//
//   node --env-file=.env.local scripts/expert-review/import-expert-review.mjs \
//        --csv review_sheet_filled.csv --expert "ชื่อผู้เชี่ยวชาญ" --affiliation "สังกัด"            # dry-run
//   … add --apply to write
//
// Fill the `result` column with one of: confirmed, corrected, rejected, unidentifiable
// (corrected → also fill corrected_name). Empty result = row skipped.
//
// Each reviewed fish gets, through the same transaction code as the dashboard
// (/api/fishing-records/[id]/fish-verification):
//   verificationStatus  verified (confirmed/corrected) | uncertain (rejected/unidentifiable)
//   verifiedBy          { uid: "expert:<name>", email: null, role: "external_expert" }
//   verifiedAt          now
//   name                corrected name (corrected only)
// plus fishList[i].expertReview = { result, correctedName, confidence, note, photoId,
//   expert, affiliation, importedAt } for the audit trail.
import { readFileSync } from 'node:fs';
import { initAdmin, admin, arg, flag } from './admin.mjs';
import { parseCsv, planFromRow, summarise } from '../../src/lib/expert-review.js';
import { applyFishVerification } from '../../src/lib/fish-verification-handler.js';
import { computeFishListTotals } from '../../src/lib/fish-value.js';

initAdmin();
const db = admin.firestore();
const csv = arg('csv'); const expert = arg('expert'); const affiliation = arg('affiliation', null);
if (!csv || !expert) throw new Error('need --csv <file> and --expert "<name>"');
const APPLY = flag('apply');

const plans = []; const errors = [];
for (const row of parseCsv(readFileSync(csv, 'utf8'))) {
  const p = planFromRow(row);
  if (p.skip) continue;
  if (p.error) errors.push(p.error); else plans.push(p);
}
if (errors.length) { console.error('Fix these rows first:\n  ' + errors.join('\n  ')); process.exit(1); }
console.log(`rows with results: ${plans.length}`, summarise(plans));
if (!APPLY) { console.log('[dry-run] nothing written — add --apply'); process.exit(0); }

const auth = { uid: `expert:${expert}`, email: null, role: 'external_expert' };
let ok = 0;
for (const p of plans) {
  const res = await applyFishVerification(
    { adminDb: db, Timestamp: admin.firestore.Timestamp, computeTotals: computeFishListTotals },
    { id: p.record_id, auth, body: { fishIndex: p.fishIndex, fishId: p.fishId, verificationStatus: p.verificationStatus, ...(p.name ? { name: p.name } : {}) } },
  );
  if (res.status !== 200) { console.error(`  ${p.photo_id}: ${res.status} ${res.body.error}`); continue; }
  const idx = res.body.resolvedFishIndex ?? p.fishIndex;
  const ref = db.collection('fishingRecords').doc(p.record_id);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const list = [...snap.data().fishList];
    list[idx] = { ...list[idx], expertReview: { ...p.expertReview, expert, affiliation, importedAt: admin.firestore.Timestamp.now() } };
    tx.update(ref, { fishList: list });
  });
  ok++;
}
console.log(`written: ${ok}/${plans.length}. Re-run the Paper 1 analysis scripts to update the "confirmed" level (Table 3, abstract, Highlights).`);
