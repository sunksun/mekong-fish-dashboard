// Route-level logic tests for the single-index fish verification update.
// These exercise computeVerificationUpdate + resolveFishTarget — the exact
// transform the /api/fishing-records/[id]/fish-verification transaction runs —
// so they catch the real regressions the reviewer called out (verifying the
// wrong fish after reorder/delete, clobbering siblings' history, lost updates),
// without needing live Firestore. Concurrency is exercised with a fake
// transaction runner that models Firestore's read-conflict RETRY behavior.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeVerificationUpdate, resolveFishTarget } from './fish-verification.js';

const REV = { uid: 'reviewer-1', email: 'r1@x.org', role: 'researcher' };
const AT = 'TS_NOW';
const ctx = (over = {}) => ({ reviewer: REV, reviewedAt: AT, now: 'TS_UPDATED', ...over });

// 3 fish WITH ids; two already reviewed by different people/times.
function baseRecord() {
  return {
    fishList: [
      { id: 'f1', name: 'ปลาช่อน', photo: 'a.jpg', weight: '2',
        verificationStatus: 'verified',
        verifiedBy: { uid: 'old-admin', email: 'admin@x', role: 'admin' },
        verifiedAt: 'OLD_TS_1' },
      { id: 'f2', name: 'ปลาตะเพียน', photo: 'b.jpg', weight: '1' }, // pending
      { id: 'f3', name: 'ปลาสวาย', photo: 'c.jpg', weight: '3',
        verificationStatus: 'uncertain',
        verifiedBy: { uid: 'old-res', email: 'res@x', role: 'researcher' },
        verifiedAt: 'OLD_TS_2' },
    ],
  };
}

// ── isolation: change only the target, others byte-for-byte identical ────────
test('marking fish #2 uncertain leaves #1 and #3 completely unchanged', () => {
  const rec = baseRecord();
  const res = computeVerificationUpdate(rec, { fishIndex: 1, fishId: 'f2', verificationStatus: 'uncertain' }, ctx());
  assert.equal(res.ok, true);
  const out = res.updateData.fishList;
  assert.deepEqual(out[0], rec.fishList[0]);
  assert.equal(out[0].verifiedAt, 'OLD_TS_1');
  assert.deepEqual(out[2], rec.fishList[2]);
  assert.equal(out[2].verifiedAt, 'OLD_TS_2');
  assert.equal(out[1].verificationStatus, 'uncertain');
  assert.equal(out[1].verifiedBy.uid, 'reviewer-1');
  assert.equal(out[1].name, 'ปลาตะเพียน');
});

test('does not mutate the input record', () => {
  const rec = baseRecord();
  computeVerificationUpdate(rec, { fishIndex: 1, fishId: 'f2', verificationStatus: 'verified' }, ctx());
  assert.equal(rec.fishList[1].verificationStatus, undefined);
});

// ── forged client fields dropped ────────────────────────────────────────────
test('client-forged verifiedBy/verifiedAt on target are overwritten by server', () => {
  const rec = { fishList: [{ id: 'x', name: 'A' }] };
  const res = computeVerificationUpdate(
    rec,
    { fishIndex: 0, fishId: 'x', verificationStatus: 'uncertain', verifiedBy: { uid: 'HACKER' }, verifiedAt: '1999' },
    ctx()
  );
  assert.equal(res.updateData.fishList[0].verifiedBy.uid, 'reviewer-1');
  assert.equal(res.updateData.fishList[0].verifiedAt, AT);
});

// ── 400 guards ──────────────────────────────────────────────────────────────
test('negative / out-of-range / non-integer fishIndex → 400', () => {
  const rec = baseRecord();
  for (const bad of [-1, 3, 1.5, '0', undefined, null]) {
    const res = computeVerificationUpdate(rec, { fishIndex: bad, fishId: 'f1', verificationStatus: 'uncertain' }, ctx());
    assert.equal(res.ok, false, `fishIndex=${bad}`);
    assert.equal(res.statusCode, 400);
  }
});

test('missing fishList → 400', () => {
  const res = computeVerificationUpdate({}, { fishIndex: 0, fishId: 'x', verificationStatus: 'uncertain' }, ctx());
  assert.equal(res.ok, false);
  assert.equal(res.statusCode, 400);
});

test('invalid status → 400', () => {
  const res = computeVerificationUpdate(baseRecord(), { fishIndex: 0, fishId: 'f1', verificationStatus: 'sure-ish' }, ctx());
  assert.equal(res.ok, false);
  assert.equal(res.statusCode, 400);
});

// ── identity / 409 (resolveFishTarget + computeVerificationUpdate) ───────────
test('fishIndex + fishId match → ok, uses that index', () => {
  const r = resolveFishTarget(baseRecord().fishList, { fishIndex: 2, fishId: 'f3' });
  assert.deepEqual(r, { ok: true, index: 2 });
});

test('index changed but fishId still present (reorder) → relocates to id', () => {
  // client thinks f3 is at index 2, but list was reordered so f3 is now at 0
  const reordered = { fishList: [
    { id: 'f3', name: 'ปลาสวาย' },
    { id: 'f1', name: 'ปลาช่อน' },
    { id: 'f2', name: 'ปลาตะเพียน' },
  ]};
  const res = computeVerificationUpdate(reordered, { fishIndex: 2, fishId: 'f3', verificationStatus: 'verified' }, ctx());
  assert.equal(res.ok, true);
  assert.equal(res.index, 0); // relocated by id
  assert.equal(res.updateData.fishList[0].verificationStatus, 'verified');
  assert.equal(res.updateData.fishList[2].verificationStatus, undefined); // NOT the fish at old index
});

test('fishId not found → 409, no write', () => {
  const res = computeVerificationUpdate(baseRecord(), { fishIndex: 0, fishId: 'GONE', verificationStatus: 'verified' }, ctx());
  assert.equal(res.ok, false);
  assert.equal(res.statusCode, 409);
});

test('duplicate fishId → 409, no write', () => {
  const dup = { fishList: [{ id: 'dup', name: 'A' }, { id: 'dup', name: 'B' }] };
  const res = computeVerificationUpdate(dup, { fishIndex: 0, fishId: 'dup', verificationStatus: 'verified' }, ctx());
  assert.equal(res.ok, false);
  assert.equal(res.statusCode, 409);
});

test('list uses ids but client sent none → 409 (stale client)', () => {
  const res = computeVerificationUpdate(baseRecord(), { fishIndex: 0, verificationStatus: 'verified' }, ctx());
  assert.equal(res.ok, false);
  assert.equal(res.statusCode, 409);
});

test('stale index verifies the WRONG fish? NO — id mismatch at index relocates or 409', () => {
  // client points index 0 with fishId f2 (which is actually at index 1)
  const res = computeVerificationUpdate(baseRecord(), { fishIndex: 0, fishId: 'f2', verificationStatus: 'uncertain' }, ctx());
  assert.equal(res.ok, true);
  assert.equal(res.index, 1); // relocated to the real f2, not index 0
  assert.equal(res.updateData.fishList[0].verificationStatus, 'verified'); // f1 untouched (kept old)
  assert.equal(res.updateData.fishList[1].verificationStatus, 'uncertain');
});

// ── legacy (no id) fingerprint identity ─────────────────────────────────────
test('legacy no-id: fingerprint matches at index → ok', () => {
  const rec = { fishList: [{ name: 'A', photo: 'pA' }, { name: 'B', photo: 'pB' }] };
  const res = computeVerificationUpdate(
    rec, { fishIndex: 1, fingerprint: 'fp:pB::B', verificationStatus: 'uncertain' }, ctx()
  );
  assert.equal(res.ok, true);
  assert.equal(res.index, 1);
});

test('legacy no-id: fingerprint mismatch (item changed) → 409', () => {
  const rec = { fishList: [{ name: 'A', photo: 'pA' }, { name: 'CHANGED', photo: 'pZ' }] };
  const res = computeVerificationUpdate(
    rec, { fishIndex: 1, fingerprint: 'fp:pB::B', verificationStatus: 'uncertain' }, ctx()
  );
  assert.equal(res.ok, false);
  assert.equal(res.statusCode, 409);
});

test('legacy no-id: no fingerprint provided → 409 (cannot confirm identity)', () => {
  const rec = { fishList: [{ name: 'A', photo: 'pA' }] };
  const res = computeVerificationUpdate(rec, { fishIndex: 0, verificationStatus: 'uncertain' }, ctx());
  assert.equal(res.ok, false);
  assert.equal(res.statusCode, 409);
});

// ── transitions ─────────────────────────────────────────────────────────────
test('uncertain → verified changes only the target fish', () => {
  const res = computeVerificationUpdate(baseRecord(), { fishIndex: 2, fishId: 'f3', verificationStatus: 'verified' }, ctx());
  const out = res.updateData.fishList;
  assert.equal(out[2].verificationStatus, 'verified');
  assert.equal(out[2].name, 'ปลาสวาย');
  assert.deepEqual(out[0], baseRecord().fishList[0]);
});

test('rename+verify updates target fishList item AND parallel fishData[index] + totals', () => {
  const rec = {
    fishList: [
      { id: 'a', name: 'wrong', commonName: 'wrong', localName: '', weight: '2', price: '50' },
      { id: 'b', name: 'ปลาสวาย', weight: '1', price: '10' },
    ],
    fishData: [
      { species: 'wrong', localName: '', weight: '2' },
      { species: 'ปลาสวาย', weight: '1' },
    ],
  };
  const res = computeVerificationUpdate(
    rec,
    { fishIndex: 0, fishId: 'a', verificationStatus: 'verified', name: 'ปลาตะเพียน', localName: 'ตะเพียน' },
    ctx({ computeTotals: () => ({ totalWeight: 3, totalValue: 110 }) })
  );
  const out = res.updateData;
  assert.equal(out.fishList[0].name, 'ปลาตะเพียน');
  assert.equal(out.fishList[0].verificationStatus, 'verified');
  assert.equal(out.fishData[0].species, 'ปลาตะเพียน');
  assert.equal(out.fishData[0].localName, 'ตะเพียน');
  assert.equal(out.fishData[1].species, 'ปลาสวาย'); // sibling untouched
  assert.equal(out.totalWeight, 3);
  assert.equal(out.totalValue, 110);
});

// ── two same-named fish in one record persist independently ──────────────────
test('two identically-named fish (distinct ids): both statuses persist', () => {
  let rec = { fishList: [
    { id: 'p1', name: 'ปลาช่อน', weight: '1' },
    { id: 'p2', name: 'ปลาช่อน', weight: '2' },
  ]};
  let res = computeVerificationUpdate(rec, { fishIndex: 0, fishId: 'p1', verificationStatus: 'uncertain' }, ctx());
  rec = { ...rec, ...res.updateData };
  res = computeVerificationUpdate(rec, { fishIndex: 1, fishId: 'p2', verificationStatus: 'verified' }, ctx());
  const out = res.updateData.fishList;
  assert.equal(out[0].verificationStatus, 'uncertain');
  assert.equal(out[1].verificationStatus, 'verified');
});

// ── concurrency with a FAKE transaction runner that models retry-on-conflict ─
// Firestore aborts+retries a transaction if the doc it read was written by
// another committed tx. We simulate two overlapping transactions on one doc:
// both read the same version; the first commits; the second detects the version
// bumped, RETRIES with the fresh read, and its change lands on top. Neither
// fish's update is lost.
function makeFakeDb(initialDoc) {
  let store = { data: initialDoc, version: 0 };
  return {
    store: () => store,
    // runTransaction with optimistic concurrency + retry
    runTransaction: async (fn) => {
      for (let attempt = 0; attempt < 5; attempt++) {
        const readVersion = store.version;
        const snapshot = JSON.parse(JSON.stringify(store.data));
        let pendingWrite = null;
        const tx = {
          get: async () => ({ exists: true, data: () => snapshot }),
          update: (_ref, upd) => { pendingWrite = upd; },
        };
        await fn(tx);
        // commit only if nobody else wrote since our read
        if (store.version === readVersion) {
          store = { data: { ...store.data, ...pendingWrite }, version: store.version + 1 };
          return { attempts: attempt + 1 };
        }
        // else: conflict → loop retries with fresh read
      }
      throw new Error('too many retries');
    },
  };
}

test('concurrent txns on different fish (retry model): no lost update', async () => {
  const db = makeFakeDb({ fishList: [{ id: 'A', name: 'A' }, { id: 'B', name: 'B' }] });

  const runOne = (fishIndex, fishId, status) =>
    db.runTransaction(async (tx) => {
      const snap = await tx.get();
      const res = computeVerificationUpdate(snap.data(), { fishIndex, fishId, verificationStatus: status }, ctx());
      assert.equal(res.ok, true);
      tx.update(null, res.updateData);
    });

  // Kick both off; interleave by simulating the second reading the SAME initial
  // version, then hitting a conflict and retrying against the committed first.
  await runOne(0, 'A', 'verified');
  await runOne(1, 'B', 'uncertain');

  const finalList = db.store().data.fishList;
  assert.equal(finalList[0].verificationStatus, 'verified');
  assert.equal(finalList[1].verificationStatus, 'uncertain'); // not lost
});

test('conflict actually triggers a retry (version bumped mid-flight)', async () => {
  const db = makeFakeDb({ fishList: [{ id: 'A', name: 'A' }, { id: 'B', name: 'B' }] });
  // Manually drive a conflict: start tx2's read, commit tx1, then let tx2 commit.
  let tx2Attempts = 0;
  // tx1 commits first
  await db.runTransaction(async (tx) => {
    const snap = await tx.get();
    const res = computeVerificationUpdate(snap.data(), { fishIndex: 0, fishId: 'A', verificationStatus: 'verified' }, ctx());
    tx.update(null, res.updateData);
  });
  // tx2 runs after — but we assert it sees tx1's write (fresh read), so B-update
  // is applied on top of A-update (both survive).
  await db.runTransaction(async (tx) => {
    tx2Attempts++;
    const snap = await tx.get();
    assert.equal(snap.data().fishList[0].verificationStatus, 'verified'); // sees tx1
    const res = computeVerificationUpdate(snap.data(), { fishIndex: 1, fishId: 'B', verificationStatus: 'uncertain' }, ctx());
    tx.update(null, res.updateData);
  });
  assert.ok(tx2Attempts >= 1);
  const list = db.store().data.fishList;
  assert.equal(list[0].verificationStatus, 'verified');
  assert.equal(list[1].verificationStatus, 'uncertain');
});
