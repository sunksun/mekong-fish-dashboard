/**
 * End-to-end migration test against the Firestore EMULATOR.
 *
 * Self-skips unless FIRESTORE_EMULATOR_HOST is set, so `npm test` stays green in
 * plain environments. To run for real:
 *
 *   firebase emulators:start --only firestore   # in another terminal
 *   FIRESTORE_EMULATOR_HOST=localhost:8080 \
 *   NEXT_PUBLIC_FIREBASE_PROJECT_ID=demo-mekong \
 *   node --test src/scripts/migrations/estimatedValue-fix/e2e.emulator.test.mjs
 *
 * Verifies:
 *   - dry-run writes NOTHING
 *   - apply corrects only wrong docs, leaves correct/eaten-at-home docs untouched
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
    wrong: {   // price×count bug: stored 150, should be 500
      fishList: [{ name: 'a', price: 50, weight: 10, count: 3 }],
      fishData: [{ species: 'a', quantity: 3, weight: 10, estimatedValue: 150 }],
      totalValue: 150,
    },
    correct: { // already right — must NOT be touched
      fishList: [{ name: 'b', price: 80, weight: 5, count: 2 }],
      fishData: [{ species: 'b', quantity: 2, weight: 5, estimatedValue: 400 }],
      totalValue: 400,
    },
    home: {    // eaten at home price 0 — stays 0
      fishList: [{ name: 'c', price: 0, weight: 2, count: 5 }],
      fishData: [{ species: 'c', quantity: 5, weight: 2, estimatedValue: 0 }],
      totalValue: 0,
    },
  };
  for (const [id, data] of Object.entries(seed)) await col.doc(`test_${id}`).set(data);

  const { computeRecordFix, buildUpdatePayload, buildSpeciesPriceStats } = await import('./core.mjs');

  // --- simulate dry-run: compute only, assert nothing changed in Firestore ---
  const before = {};
  for (const id of Object.keys(seed)) before[id] = (await col.doc(`test_${id}`).get()).data();

  const records = [];
  for (const id of Object.keys(seed)) records.push({ id: `test_${id}`, data: before[id] });
  const stats = buildSpeciesPriceStats(records);
  const fixes = records.map((r) => ({ id: r.id, fix: computeRecordFix(r.data, { speciesPriceStats: stats }) }));

  // dry-run must not write; verify store still equals `before`
  for (const id of Object.keys(seed)) {
    const now = (await col.doc(`test_${id}`).get()).data();
    assert.deepEqual(now, before[id], `${id} must be untouched during dry-run`);
  }

  // only the wrong doc should be flagged changed
  const changed = fixes.filter((f) => f.fix.changed).map((f) => f.id);
  assert.deepEqual(changed, ['test_wrong']);

  // --- apply (batch) with a manual backup, mirroring migrate.mjs ---
  const affected = fixes.filter((f) => f.fix.changed);
  const backup = affected.map((a) => ({
    id: a.id,
    before: { fishData: before[a.id.replace('test_', '')].fishData, totalValue: before[a.id.replace('test_', '')].totalValue },
  }));
  const batch = db.batch();
  for (const a of affected) batch.update(col.doc(a.id), buildUpdatePayload(a.fix));
  await batch.commit();

  const wrongAfter = (await col.doc('test_wrong').get()).data();
  assert.equal(wrongAfter.fishData[0].estimatedValue, 500);
  assert.equal(wrongAfter.totalValue, 500);
  // price MUST be unchanged (migration never rewrites price)
  assert.equal(wrongAfter.fishList[0].price, 50);
  // untouched docs stay identical
  assert.deepEqual((await col.doc('test_correct').get()).data(), before.correct);
  assert.deepEqual((await col.doc('test_home').get()).data(), before.home);

  // idempotency: recompute — should now be no-change
  const reFix = computeRecordFix((await col.doc('test_wrong').get()).data(), { speciesPriceStats: stats });
  assert.equal(reFix.changed, false);

  // --- rollback from backup ---
  const rb = db.batch();
  for (const b of backup) rb.update(col.doc(b.id), b.before);
  await rb.commit();
  const restored = (await col.doc('test_wrong').get()).data();
  assert.equal(restored.fishData[0].estimatedValue, 150);
  assert.equal(restored.totalValue, 150);

  // cleanup
  for (const id of Object.keys(seed)) await col.doc(`test_${id}`).delete();
});
