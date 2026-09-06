// LEVEL B — production authorization policy + route binding.
//
// These exercise the REAL authorization decision (canManageFishVerification from
// auth-policy.js, which requireAdminOrResearcher uses in production) and the REAL
// production binding function (createProductionFishVerificationPATCH, which the
// route builds its PATCH from). No duplicated role table lives here.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  canManageFishVerification,
  requireAdminOrResearcherWithIO,
} from './auth-policy.js';
import { USER_ROLES } from '../types/index.js';
import { createProductionFishVerificationPATCH } from './fish-verification-handler.js';

// ── Real authorization policy (the production decision) ──────────────────────
test('policy: admin can manage', () => {
  assert.equal(canManageFishVerification(USER_ROLES.ADMIN), true);
});
test('policy: researcher can manage', () => {
  assert.equal(canManageFishVerification(USER_ROLES.RESEARCHER), true);
});
test('policy: member cannot', () => {
  assert.equal(canManageFishVerification(USER_ROLES.MEMBER), false);
});
test('policy: fisher cannot', () => {
  assert.equal(canManageFishVerification(USER_ROLES.FISHER), false);
});
test('policy: government/community_manager cannot', () => {
  assert.equal(canManageFishVerification(USER_ROLES.GOVERNMENT), false);
  assert.equal(canManageFishVerification(USER_ROLES.COMMUNITY_MANAGER), false);
});
test('policy: unknown / null / undefined cannot', () => {
  assert.equal(canManageFishVerification('wizard'), false);
  assert.equal(canManageFishVerification(null), false);
  assert.equal(canManageFishVerification(undefined), false);
});

// ── Production guard flow + route factory binding ─────────────────────────────
// api-auth.js delegates requireAdminOrResearcher to
// requireAdminOrResearcherWithIO. These tests call that exact production flow
// with only token/role IO and the response adapter replaced.

const DENY = Symbol('deny');
const denial = (status) => ({ [DENY]: true, status });
const ok = (status, body) => ({ status, body });

function makeRealGuard(tokenToUser) {
  return (request) => requireAdminOrResearcherWithIO(request, {
    verifyToken: async (req) => {
      if (!req.__token) return { error: 'Missing token', status: 401 };
      const user = tokenToUser(req.__token);
      if (!user) return { error: 'Invalid token', status: 401 };
      return { uid: user.uid, email: user.email || null };
    },
    getUserRole: async (uid) =>
      Object.values(USERS).find((user) => user.uid === uid)?.role || null,
    deny: (status) => denial(status),
  });
}

// A fake Firestore: users table maps token→role; records for the write.
function makeDb(fishListDoc) {
  const store = { data: fishListDoc ? JSON.parse(JSON.stringify(fishListDoc)) : null, version: 0, commits: 0 };
  return {
    _store: store,
    collection: () => ({ doc: () => ({}) }),
    async runTransaction(fn) {
      const snapshot = store.data ? JSON.parse(JSON.stringify(store.data)) : null;
      let pending = null;
      await fn({ get: async () => ({ exists: store.data != null, data: () => snapshot }), update: (_r, u) => { pending = u; } });
      if (pending) { store.data = { ...store.data, ...pending }; store.commits++; }
    },
  };
}
const TS = { now: () => ({ _t: 1, toDate: () => new Date(1) }) };
const totals = () => ({ totalWeight: 0, totalValue: 0 });

function buildProductionPATCH(db, tokenToUser, spies = {}) {
  return createProductionFishVerificationPATCH({
    requireAdminOrResearcher: async (req) => { spies.auth = (spies.auth || 0) + 1; return makeRealGuard(tokenToUser)(req); },
    isDenial: (r) => !!(r && r[DENY]),
    rateLimit: () => { spies.rl = (spies.rl || 0) + 1; return spies.rlResult || { limited: false }; },
    tooManyRequests: () => ok(429, { error: 'rl' }),
    RATE_LIMITS: { AUTHENTICATED: {} },
    adminDb: db,
    Timestamp: TS,
    computeTotals: totals,
    json: (body, init) => ok(init?.status ?? 200, body),
  });
}

const USERS = {
  aTok: { uid: 'admin-1', role: USER_ROLES.ADMIN },
  rTok: { uid: 'res-1', role: USER_ROLES.RESEARCHER },
  mTok: { uid: 'mem-1', role: USER_ROLES.MEMBER },
  fTok: { uid: 'fish-1', role: USER_ROLES.FISHER },
};
const tokenToUser = (t) => USERS[t] || null;
const REC = () => ({ fishList: [{ id: 'f1', name: 'A' }, { id: 'f2', name: 'B' }] });
const req = (token, body) => ({ __token: token, json: async () => body });
const CTX = { params: Promise.resolve({ id: 'R' }) };

test('guard flow: token failure returns 401 without role lookup', async () => {
  let roleLookups = 0;
  const result = await requireAdminOrResearcherWithIO({}, {
    verifyToken: async () => ({ error: 'Invalid token', status: 401 }),
    getUserRole: async () => { roleLookups += 1; return USER_ROLES.ADMIN; },
    deny: (status, error) => ({ status, error }),
  });
  assert.equal(result.status, 401);
  assert.equal(roleLookups, 0);
});

test('guard flow: preserves uid/email from verifier and role from lookup', async () => {
  const result = await requireAdminOrResearcherWithIO({}, {
    verifyToken: async () => ({ uid: 'verified-uid', email: 'verified@example.org' }),
    getUserRole: async () => USER_ROLES.RESEARCHER,
    deny: (status, error) => ({ status, error }),
  });
  assert.deepEqual(result, {
    uid: 'verified-uid',
    email: 'verified@example.org',
    role: USER_ROLES.RESEARCHER,
  });
});

test('binding: no token → 401, transaction never runs', async () => {
  const db = makeDb(REC());
  const PATCH = buildProductionPATCH(db, tokenToUser);
  const res = await PATCH(req(null, { fishIndex: 0, fishId: 'f1', verificationStatus: 'verified' }), CTX);
  assert.equal(res.status, 401);
  assert.equal(db._store.commits, 0);
});

test('binding: invalid token (unknown) → 401', async () => {
  const db = makeDb(REC());
  const PATCH = buildProductionPATCH(db, tokenToUser);
  const res = await PATCH(req('garbage', { fishIndex: 0, fishId: 'f1', verificationStatus: 'verified' }), CTX);
  assert.equal(res.status, 401);
  assert.equal(db._store.commits, 0);
});

test('binding: member → 403 (real policy), transaction never runs', async () => {
  const db = makeDb(REC());
  const PATCH = buildProductionPATCH(db, tokenToUser);
  const res = await PATCH(req('mTok', { fishIndex: 0, fishId: 'f1', verificationStatus: 'verified' }), CTX);
  assert.equal(res.status, 403);
  assert.equal(db._store.commits, 0);
});

test('binding: fisher → 403 (real policy)', async () => {
  const db = makeDb(REC());
  const PATCH = buildProductionPATCH(db, tokenToUser);
  const res = await PATCH(req('fTok', { fishIndex: 0, fishId: 'f1', verificationStatus: 'verified' }), CTX);
  assert.equal(res.status, 403);
  assert.equal(db._store.commits, 0);
});

test('binding: admin → passes, writes, reviewer stamped from auth', async () => {
  const db = makeDb(REC());
  const PATCH = buildProductionPATCH(db, tokenToUser);
  const res = await PATCH(req('aTok', { fishIndex: 1, fishId: 'f2', verificationStatus: 'uncertain', verifiedBy: { uid: 'HACKER' } }), CTX);
  assert.equal(res.status, 200);
  assert.equal(db._store.commits, 1);
  assert.equal(db._store.data.fishList[1].verifiedBy.uid, 'admin-1'); // from auth, not forged
});

test('binding: researcher → passes, writes', async () => {
  const db = makeDb(REC());
  const PATCH = buildProductionPATCH(db, tokenToUser);
  const res = await PATCH(req('rTok', { fishIndex: 1, fishId: 'f2', verificationStatus: 'uncertain' }), CTX);
  assert.equal(res.status, 200);
  assert.equal(db._store.commits, 1);
});

test('binding: rate limited → 429 before auth + transaction', async () => {
  const db = makeDb(REC());
  const spies = { rlResult: { limited: true } };
  const PATCH = buildProductionPATCH(db, tokenToUser, spies);
  const res = await PATCH(req('aTok', { fishIndex: 1, fishId: 'f2', verificationStatus: 'uncertain' }), CTX);
  assert.equal(res.status, 429);
  assert.equal(spies.auth || 0, 0);
  assert.equal(db._store.commits, 0);
});
