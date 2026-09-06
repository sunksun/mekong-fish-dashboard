// Route/auth + concurrency tests for the dedicated verification handler.
//
// Two layers:
//  1. applyFishVerification — the framework-free write core. Driven with a FAKE
//     adminDb whose runTransaction models Firestore optimistic concurrency with
//     real conflict RETRY, plus a fake Timestamp.
//  2. createFishVerificationPATCH — the PRODUCTION route factory (the real route
//     is built from it). The Level-A tests below build the handler from this same
//     factory and assert its WIRING/ORDERING (rate-limit → auth → adminDb →
//     transaction) and that it honors the injected auth verdict. They make NO
//     claim about which roles are allowed — the real role policy and production
//     binding are proven in auth-policy.test.js (Level B) using the actual
//     canManageFishVerification decision.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyFishVerification, createFishVerificationPATCH } from './fish-verification-handler.js';
import { mergeExistingVerificationMetadataStrict } from './fish-verification.js';

// ── fakes ───────────────────────────────────────────────────────────────────
const FakeTimestamp = {
  _n: 0,
  now() { return { _ts: ++this._n, toDate: () => new Date(1700000000000 + this._n) }; },
};
const computeTotals = (fishList) => ({
  totalWeight: fishList.reduce((s, f) => s + (parseFloat(f.weight) || 0), 0),
  totalValue: 0,
});

// Fake Firestore doc store with versioned optimistic-concurrency transactions.
// onBeforeCommit(attempt) lets a test mutate the store mid-flight to force a
// conflict+retry.
function makeFakeDb(initialDoc, { onBeforeCommit } = {}) {
  const store = { data: initialDoc ? JSON.parse(JSON.stringify(initialDoc)) : null, version: 0 };
  let commits = 0;
  return {
    store: () => store,
    commits: () => commits,
    collection() {
      return { doc: (id) => ({ __id: id }) };
    },
    async runTransaction(fn) {
      for (let attempt = 0; attempt < 6; attempt++) {
        const readVersion = store.version;
        const snapshot = store.data ? JSON.parse(JSON.stringify(store.data)) : null;
        let pending = null;
        const tx = {
          get: async () => ({ exists: store.data != null, data: () => snapshot }),
          update: (_ref, upd) => { pending = upd; },
        };
        await fn(tx);
        if (onBeforeCommit) onBeforeCommit(attempt, store);
        if (store.version === readVersion) {
          if (pending) { store.data = { ...store.data, ...pending }; store.version += 1; }
          commits++;
          return;
        }
        // else conflict → retry loop
      }
      throw new Error('too many retries');
    },
  };
}

const AUTH = { uid: 'rev-1', email: 'r@x.org', role: 'researcher' };
const deps = (db) => ({ adminDb: db, Timestamp: FakeTimestamp, computeTotals });

const REC = () => ({
  fishList: [
    { id: 'f1', name: 'A', weight: '1', verificationStatus: 'verified', verifiedBy: { uid: 'old' }, verifiedAt: 'T0' },
    { id: 'f2', name: 'B', weight: '2' },
  ],
});

// ── happy paths ─────────────────────────────────────────────────────────────
test('admin/researcher can set uncertain → 200, target only', async () => {
  const db = makeFakeDb(REC());
  const res = await applyFishVerification(deps(db), { id: 'R', auth: AUTH, body: { fishIndex: 1, fishId: 'f2', verificationStatus: 'uncertain' } });
  assert.equal(res.status, 200);
  assert.equal(res.body.resolvedFishIndex, 1);
  const fl = db.store().data.fishList;
  assert.equal(fl[1].verificationStatus, 'uncertain');
  assert.equal(fl[1].verifiedBy.uid, 'rev-1');
  assert.equal(fl[0].verifiedBy.uid, 'old'); // sibling history intact
});

test('resolvedFishIndex reflects relocation after reorder', async () => {
  const db = makeFakeDb({ fishList: [{ id: 'f2', name: 'B' }, { id: 'f1', name: 'A' }] });
  const res = await applyFishVerification(deps(db), { id: 'R', auth: AUTH, body: { fishIndex: 1, fishId: 'f2', verificationStatus: 'verified' } });
  assert.equal(res.status, 200);
  assert.equal(res.body.requestedFishIndex, 1);
  assert.equal(res.body.resolvedFishIndex, 0); // f2 now at 0
  assert.equal(db.store().data.fishList[0].verificationStatus, 'verified');
});

// ── forged reviewer fields dropped ──────────────────────────────────────────
test('forged verifiedBy/verifiedAt from client are ignored', async () => {
  const db = makeFakeDb(REC());
  await applyFishVerification(deps(db), { id: 'R', auth: AUTH, body: {
    fishIndex: 1, fishId: 'f2', verificationStatus: 'uncertain',
    verifiedBy: { uid: 'HACKER' }, verifiedAt: 'FORGED',
  }});
  const fish = db.store().data.fishList[1];
  assert.equal(fish.verifiedBy.uid, 'rev-1');
  assert.notEqual(fish.verifiedAt, 'FORGED');
});

// ── 400 ─────────────────────────────────────────────────────────────────────
test('invalid JSON body → 400, no write', async () => {
  const db = makeFakeDb(REC());
  const res = await applyFishVerification(deps(db), { id: 'R', auth: AUTH, body: null });
  assert.equal(res.status, 400);
  assert.equal(db.commits(), 0);
});

test('invalid status → 400', async () => {
  const db = makeFakeDb(REC());
  const res = await applyFishVerification(deps(db), { id: 'R', auth: AUTH, body: { fishIndex: 0, fishId: 'f1', verificationStatus: 'nope' } });
  assert.equal(res.status, 400);
});

test('out-of-range index → 400', async () => {
  const db = makeFakeDb(REC());
  const res = await applyFishVerification(deps(db), { id: 'R', auth: AUTH, body: { fishIndex: 9, fishId: 'f1', verificationStatus: 'verified' } });
  assert.equal(res.status, 400);
});

// ── 404 ─────────────────────────────────────────────────────────────────────
test('record not found → 404', async () => {
  const db = makeFakeDb(null); // no doc
  const res = await applyFishVerification(deps(db), { id: 'MISSING', auth: AUTH, body: { fishIndex: 0, fishId: 'f1', verificationStatus: 'verified' } });
  assert.equal(res.status, 404);
});

// ── 409 identity conflicts ──────────────────────────────────────────────────
test('fishId not found → 409, no write', async () => {
  const db = makeFakeDb(REC());
  const res = await applyFishVerification(deps(db), { id: 'R', auth: AUTH, body: { fishIndex: 0, fishId: 'GONE', verificationStatus: 'verified' } });
  assert.equal(res.status, 409);
  assert.equal(db.commits(), 0);
});

test('duplicate fishId → 409', async () => {
  const db = makeFakeDb({ fishList: [{ id: 'd', name: 'A' }, { id: 'd', name: 'B' }] });
  const res = await applyFishVerification(deps(db), { id: 'R', auth: AUTH, body: { fishIndex: 0, fishId: 'd', verificationStatus: 'verified' } });
  assert.equal(res.status, 409);
});

// ── concurrency: conflict + retry preserves the OTHER tx's write ─────────────
test('generic-style conflict mid-flight forces retry; both fish survive', async () => {
  // Simulate: our verification tx reads v0; just before it would commit, another
  // writer bumps the doc (adds a status to f1). Our tx must retry, re-read the
  // NEW state, and re-apply f2 on top — so f1's new status is NOT lost.
  let injected = false;
  const db = makeFakeDb(REC(), {
    onBeforeCommit: (attempt, store) => {
      if (attempt === 0 && !injected) {
        injected = true;
        // external committed write lands between our read and commit
        store.data = {
          ...store.data,
          fishList: store.data.fishList.map((f, i) =>
            i === 0 ? { ...f, verificationStatus: 'uncertain', verifiedBy: { uid: 'other' }, verifiedAt: 'T-other' } : f
          ),
        };
        store.version += 1;
      }
    },
  });

  const res = await applyFishVerification(deps(db), { id: 'R', auth: AUTH, body: { fishIndex: 1, fishId: 'f2', verificationStatus: 'verified' } });
  assert.equal(res.status, 200);
  assert.ok(db.commits() >= 1);

  const fl = db.store().data.fishList;
  // f1: the OTHER tx's write survived (not reverted by our stale read)
  assert.equal(fl[0].verificationStatus, 'uncertain');
  assert.equal(fl[0].verifiedBy.uid, 'other');
  assert.equal(fl[0].verifiedAt, 'T-other');
  // f2: our write applied
  assert.equal(fl[1].verificationStatus, 'verified');
  assert.equal(fl[1].verifiedBy.uid, 'rev-1');
});

// ── generic PUT/PATCH atomicity: dedicated write must NOT be reverted ────────
// This mirrors commitGenericUpdate's transaction body: read snapshot inside tx,
// strict-merge the incoming (verification-stripped) fishList against that
// snapshot, write. We inject a conflicting dedicated-style write mid-flight and
// assert the generic edit's retry preserves the latest verifiedBy/verifiedAt.
function commitGenericSim(db, { incomingFishList }) {
  return db.runTransaction(async (tx) => {
    const snap = await tx.get();
    const current = snap.data();
    const merge = mergeExistingVerificationMetadataStrict(current.fishList, incomingFishList);
    if (!merge.ok) { const e = new Error(merge.error); e.statusCode = merge.statusCode; throw e; }
    tx.update(null, { fishList: merge.fishList, totalWeight: 0, totalValue: 0 });
  });
}

test('generic edit that reads stale, conflicts with a dedicated verify, retries, keeps latest status', async () => {
  let injected = false;
  const db2 = makeFakeDb({ fishList: [
    { id: 'f1', name: 'A', weight: '1' },
    { id: 'f2', name: 'B', weight: '2' },
  ]}, {
    onBeforeCommit: (attempt, store) => {
      if (attempt === 0 && !injected) {
        injected = true;
        // A dedicated verify commits on f1 between the generic read and commit.
        store.data = { ...store.data, fishList: store.data.fishList.map((f, i) =>
          i === 0 ? { ...f, verificationStatus: 'verified', verifiedBy: { uid: 'dedicated' }, verifiedAt: 'T-ded' } : f
        )};
        store.version += 1;
      }
    },
  });

  // Generic edit: user changes f2's weight (no verification fields sent).
  await commitGenericSim(db2, { incomingFishList: [
    { id: 'f1', name: 'A', weight: '1' },
    { id: 'f2', name: 'B', weight: '999' },
  ]});

  const fl = db2.store().data.fishList;
  // f1 keeps the dedicated verify (retry re-read it, merge restored it)
  assert.equal(fl[0].verificationStatus, 'verified');
  assert.equal(fl[0].verifiedBy.uid, 'dedicated');
  assert.equal(fl[0].verifiedAt, 'T-ded');
  // f2's weight edit applied, still pending
  assert.equal(fl[1].weight, '999');
  assert.equal(fl[1].verificationStatus, undefined);
});

test('generic edit with duplicate id → 409 (strict), no write', async () => {
  const db = makeFakeDb({ fishList: [{ id: 'd', name: 'A' }, { id: 'd', name: 'B' }] });
  await assert.rejects(
    () => commitGenericSim(db, { incomingFishList: [{ id: 'd', name: 'A', weight: '9' }, { id: 'd', name: 'B' }] }),
    (e) => e.statusCode === 409
  );
  assert.equal(db.commits(), 0);
});

// ── LEVEL A — factory WIRING/ORDERING tests ─────────────────────────────────
// These prove createFishVerificationPATCH's control flow: rate-limit → auth →
// adminDb → transaction, that it HONORS the injected auth guard's verdict, and
// that the handler stamps the reviewer from the auth result. The auth VERDICT is
// injected directly (a denial object or an auth object) — this is NOT a role-
// policy test and makes no claim about which roles production allows. The real
// role policy + production binding are proven in auth-policy.test.js (Level B).
const DENIAL = Symbol('denial');
const makeResponse = (body, init = {}) => ({ status: init.status ?? 200, body });
const makeDenial = (status) => ({ [DENIAL]: true, status, body: { success: false, error: 'denied' } });

// verdict: pass a denial object OR an auth object { uid,... }. The factory must
// honor it verbatim — it never inspects roles itself.
function buildRoute(db, verdict, spies = {}) {
  return createFishVerificationPATCH({
    requireAdminOrResearcher: async () => {
      spies.authCalled = (spies.authCalled || 0) + 1;
      return verdict;
    },
    isDenial: (r) => !!(r && r[DENIAL]),
    rateLimit: () => {
      spies.rlCalled = (spies.rlCalled || 0) + 1;
      return spies.rlResult || { limited: false };
    },
    tooManyRequests: () => makeResponse({ success: false, error: 'rate limited' }, { status: 429 }),
    RATE_LIMITS: { AUTHENTICATED: {} },
    adminDb: db,
    Timestamp: FakeTimestamp,
    computeTotals,
    json: makeResponse,
  });
}

const AUTH_OK = { uid: 'auth-uid', email: 'a@x', role: 'whatever' }; // role unused by factory
const reqWith = (body) => ({ json: async () => body });
const CTX = { params: Promise.resolve({ id: 'R' }) };

test('factory honors auth denial (401): transaction never called', async () => {
  const db = makeFakeDb(REC());
  const PATCH = buildRoute(db, makeDenial(401));
  const res = await PATCH(reqWith({ fishIndex: 0, fishId: 'f1', verificationStatus: 'verified' }), CTX);
  assert.equal(res.status, 401);
  assert.equal(db.commits(), 0);
});

test('factory honors auth denial (403): transaction never called', async () => {
  const db = makeFakeDb(REC());
  const PATCH = buildRoute(db, makeDenial(403));
  const res = await PATCH(reqWith({ fishIndex: 0, fishId: 'f1', verificationStatus: 'verified' }), CTX);
  assert.equal(res.status, 403);
  assert.equal(db.commits(), 0);
});

test('factory: on auth success reaches handler, writes, stamps reviewer from auth', async () => {
  const db = makeFakeDb(REC());
  const PATCH = buildRoute(db, AUTH_OK);
  const res = await PATCH(reqWith({ fishIndex: 1, fishId: 'f2', verificationStatus: 'uncertain' }), CTX);
  assert.equal(res.status, 200);
  assert.equal(db.commits(), 1);
  assert.equal(db.store().data.fishList[1].verifiedBy.uid, 'auth-uid');
});

test('factory: rate limited → 429 BEFORE auth and transaction', async () => {
  const db = makeFakeDb(REC());
  const spies = { rlResult: { limited: true } };
  const PATCH = buildRoute(db, AUTH_OK, spies);
  const res = await PATCH(reqWith({ fishIndex: 1, fishId: 'f2', verificationStatus: 'uncertain' }), CTX);
  assert.equal(res.status, 429);
  assert.equal(spies.authCalled || 0, 0);
  assert.equal(db.commits(), 0);
});

test('factory: rate-limit runs before auth (ordering)', async () => {
  const db = makeFakeDb(REC());
  const spies = {};
  const PATCH = buildRoute(db, AUTH_OK, spies);
  await PATCH(reqWith({ fishIndex: 1, fishId: 'f2', verificationStatus: 'uncertain' }), CTX);
  assert.equal(spies.rlCalled, 1);
  assert.equal(spies.authCalled, 1);
});

test('factory: invalid JSON body → 400 (after auth), no write', async () => {
  const db = makeFakeDb(REC());
  const PATCH = buildRoute(db, AUTH_OK);
  const res = await PATCH(reqWith(null), CTX);
  assert.equal(res.status, 400);
  assert.equal(db.commits(), 0);
});

test('factory: record not found → 404', async () => {
  const db = makeFakeDb(null);
  const PATCH = buildRoute(db, AUTH_OK);
  const res = await PATCH(reqWith({ fishIndex: 0, fishId: 'f1', verificationStatus: 'verified' }), CTX);
  assert.equal(res.status, 404);
});

test('factory: identity conflict → 409, no write', async () => {
  const db = makeFakeDb(REC());
  const PATCH = buildRoute(db, AUTH_OK);
  const res = await PATCH(reqWith({ fishIndex: 0, fishId: 'GONE', verificationStatus: 'verified' }), CTX);
  assert.equal(res.status, 409);
  assert.equal(db.commits(), 0);
});

test('factory: forged verifiedBy/verifiedAt ignored; reviewer from auth', async () => {
  const db = makeFakeDb(REC());
  const PATCH = buildRoute(db, { uid: 'real-rev', email: null, role: 'whatever' });
  await PATCH(reqWith({
    fishIndex: 1, fishId: 'f2', verificationStatus: 'uncertain',
    verifiedBy: { uid: 'HACKER' }, verifiedAt: 'FORGED',
  }), CTX);
  const fish = db.store().data.fishList[1];
  assert.equal(fish.verifiedBy.uid, 'real-rev');
  assert.notEqual(fish.verifiedAt, 'FORGED');
});

test('factory: adminDb unavailable → 500 (after auth passes)', async () => {
  const PATCH = buildRoute(null, AUTH_OK);
  const res = await PATCH(reqWith({ fishIndex: 0, fishId: 'f1', verificationStatus: 'verified' }), CTX);
  assert.equal(res.status, 500);
});

