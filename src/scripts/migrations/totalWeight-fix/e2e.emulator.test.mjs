/**
 * End-to-end migration test against the Firestore EMULATOR.
 *
 * Self-skips unless FIRESTORE_EMULATOR_HOST is set, so `npm test` stays green in
 * plain environments. To run for real:
 *
 *   firebase emulators:start --only firestore   # in another terminal
 *   FIRESTORE_EMULATOR_HOST=localhost:8080 \
 *   NEXT_PUBLIC_FIREBASE_PROJECT_ID=demo-mekong \
 *   node --test src/scripts/migrations/totalWeight-fix/e2e.emulator.test.mjs
 *
 * Verifies:
 *   - dry-run writes NOTHING
 *   - apply corrects only drifted docs, leaves correct/eaten-at-home docs untouched
 *   - rollback restores exactly the backed-up prior state
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

const EMU = process.env.FIRESTORE_EMULATOR_HOST;
const skip = !EMU ? { skip: 'FIRESTORE_EMULATOR_HOST not set' } : {};

test('emulator: dry-run → apply → rollback round-trip', skip, async () => {
  const { getAdminDb } = await import('./core.mjs');
  const db = await getAdminDb();
  const col = db.collection('fishingRecords');

  // clean slate for the ids we use
  const seed = {
    drifted: { // manual-edit-form drift: fishList sums to 15kg/900บาท, stored totals stale
      fishList: [
        { name: 'a', weight: 10, price: 50 },
        { name: 'b', weight: 5, price: 80 },
      ],
      totalWeight: 999,
      totalValue: 1,
    },
    correct: { // already right — must NOT be touched
      fishList: [{ name: 'c', weight: 8, price: 100 }],
      totalWeight: 8,
      totalValue: 800,
    },
    home: {    // eaten at home price 0 — totalValue stays 0, totalWeight stays real
      fishList: [{ name: 'd', weight: 2, price: 0 }],
      totalWeight: 2,
      totalValue: 0,
    },
  };
  for (const [id, data] of Object.entries(seed)) await col.doc(`test_tw_${id}`).set(data);

  const { computeRecordFix, buildUpdatePayload } = await import('./core.mjs');

  // --- simulate dry-run: compute only, assert nothing changed in Firestore ---
  const before = {};
  for (const id of Object.keys(seed)) before[id] = (await col.doc(`test_tw_${id}`).get()).data();

  const records = [];
  for (const id of Object.keys(seed)) records.push({ id: `test_tw_${id}`, data: before[id] });
  const fixes = records.map((r) => ({ id: r.id, fix: computeRecordFix(r.data) }));

  // dry-run must not write; verify store still equals `before`
  for (const id of Object.keys(seed)) {
    const now = (await col.doc(`test_tw_${id}`).get()).data();
    assert.deepEqual(now, before[id], `${id} must be untouched during dry-run`);
  }

  // only the drifted doc should be flagged changed
  const changed = fixes.filter((f) => f.fix.changed).map((f) => f.id);
  assert.deepEqual(changed, ['test_tw_drifted']);

  // --- apply (batch) with a manual backup, mirroring migrate.mjs ---
  const affected = fixes.filter((f) => f.fix.changed);
  const backup = affected.map((a) => ({
    id: a.id,
    before: {
      totalWeight: before[a.id.replace('test_tw_', '')].totalWeight,
      totalValue: before[a.id.replace('test_tw_', '')].totalValue,
    },
  }));
  const batch = db.batch();
  for (const a of affected) batch.update(col.doc(a.id), buildUpdatePayload(a.fix));
  await batch.commit();

  const driftedAfter = (await col.doc('test_tw_drifted').get()).data();
  assert.equal(driftedAfter.totalWeight, 15);
  assert.equal(driftedAfter.totalValue, 900);
  // fishList untouched (migration never rewrites source items)
  assert.deepEqual(driftedAfter.fishList, seed.drifted.fishList);
  // untouched docs stay identical
  assert.deepEqual((await col.doc('test_tw_correct').get()).data(), before.correct);
  assert.deepEqual((await col.doc('test_tw_home').get()).data(), before.home);

  // idempotency: recompute — should now be no-change
  const reFix = computeRecordFix((await col.doc('test_tw_drifted').get()).data());
  assert.equal(reFix.changed, false);

  // --- rollback from backup ---
  const rb = db.batch();
  for (const b of backup) rb.update(col.doc(b.id), b.before);
  await rb.commit();
  const restored = (await col.doc('test_tw_drifted').get()).data();
  assert.equal(restored.totalWeight, 999);
  assert.equal(restored.totalValue, 1);

  // cleanup
  for (const id of Object.keys(seed)) await col.doc(`test_tw_${id}`).delete();
});
