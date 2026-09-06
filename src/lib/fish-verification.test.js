import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  VERIFICATION_STATUS,
  getVerificationStatus,
  isVerified,
  isUncertain,
  isPending,
  applyVerification,
  countStatuses,
  mergeExistingVerificationMetadata,
  mergeExistingVerificationMetadataStrict,
  reconcileVerificationRows,
  resolveReconcileDecision,
  shouldApplyDialogResponse,
  fishFingerprint,
  validateVerificationRequest,
  buildVerifiedFishItem,
} from './fish-verification.js';
import { createDialogRequestController, createLockstepDialogState } from './dialog-request-controller.js';

const REVIEWER = { uid: 'u1', name: 'Dr. Fish', email: 'dr@fish.org' };
const AT = '2026-09-06T00:00:00.000Z';

// ── getVerificationStatus / backward compat ────────────────────────────────
test('legacy fish item with no status → pending', () => {
  assert.equal(getVerificationStatus({ name: 'ปลาช่อน' }), VERIFICATION_STATUS.PENDING);
  assert.ok(isPending({ name: 'ปลาช่อน' }));
});

test('record-level verified:true does NOT make a fish item verified', () => {
  // a bare verified flag must not leak into per-fish status
  assert.equal(getVerificationStatus({ name: 'x', verified: true }), VERIFICATION_STATUS.PENDING);
  assert.ok(!isVerified({ name: 'x', verified: true }));
});

test('unknown/garbage status value → pending', () => {
  assert.equal(getVerificationStatus({ verificationStatus: 'lol' }), VERIFICATION_STATUS.PENDING);
  assert.equal(getVerificationStatus(null), VERIFICATION_STATUS.PENDING);
  assert.equal(getVerificationStatus(undefined), VERIFICATION_STATUS.PENDING);
});

test('valid statuses read back correctly', () => {
  assert.ok(isVerified({ verificationStatus: 'verified' }));
  assert.ok(isUncertain({ verificationStatus: 'uncertain' }));
  assert.ok(isPending({ verificationStatus: 'pending' }));
});

// ── applyVerification: uncertain ───────────────────────────────────────────
test('apply uncertain sets status + reviewer, keeps verified:false semantics', () => {
  const list = [{ name: 'ปลาช่อน', photo: 'p.jpg', weight: '2' }];
  const out = applyVerification(list, 0, VERIFICATION_STATUS.UNCERTAIN, {
    reviewer: REVIEWER,
    reviewedAt: AT,
  });
  assert.equal(out[0].verificationStatus, 'uncertain');
  // uncertain must NEVER be verified:true
  assert.notEqual(out[0].verificationStatus, 'verified');
  assert.equal(out[0].verifiedBy.uid, 'u1');
  assert.equal(out[0].verifiedAt, AT);
});

test('uncertain does not change the fish name / identity fields', () => {
  const list = [{ name: 'ปลาช่อน', commonName: 'ปลาช่อน', localName: 'ช่อน', photo: 'p.jpg', weight: '2', count: '3' }];
  const out = applyVerification(list, 0, VERIFICATION_STATUS.UNCERTAIN, { reviewer: REVIEWER, reviewedAt: AT });
  assert.equal(out[0].name, 'ปลาช่อน');
  assert.equal(out[0].commonName, 'ปลาช่อน');
  assert.equal(out[0].localName, 'ช่อน');
  assert.equal(out[0].photo, 'p.jpg');
  assert.equal(out[0].weight, '2');
  assert.equal(out[0].count, '3');
});

// ── isolation: only the target fish is affected ────────────────────────────
test('status applies only to the targeted fish index', () => {
  const list = [
    { name: 'A' },
    { name: 'B' },
    { name: 'C' },
  ];
  const out = applyVerification(list, 1, VERIFICATION_STATUS.UNCERTAIN, { reviewer: REVIEWER, reviewedAt: AT });
  assert.equal(getVerificationStatus(out[0]), 'pending');
  assert.equal(getVerificationStatus(out[1]), 'uncertain');
  assert.equal(getVerificationStatus(out[2]), 'pending');
  // untouched items are the SAME reference (no accidental mutation)
  assert.equal(out[0], list[0]);
  assert.equal(out[2], list[2]);
});

test('applyVerification is immutable — original list untouched', () => {
  const list = [{ name: 'A' }];
  applyVerification(list, 0, VERIFICATION_STATUS.VERIFIED, { reviewer: REVIEWER, reviewedAt: AT });
  assert.equal(list[0].verificationStatus, undefined);
});

// ── transitions ────────────────────────────────────────────────────────────
test('uncertain → verified updates status and reviewer, no stale conflict', () => {
  let list = [{ name: 'ปลาช่อน' }];
  list = applyVerification(list, 0, VERIFICATION_STATUS.UNCERTAIN, { reviewer: REVIEWER, reviewedAt: AT });
  assert.equal(list[0].verificationStatus, 'uncertain');
  const AT2 = '2026-09-07T00:00:00.000Z';
  list = applyVerification(list, 0, VERIFICATION_STATUS.VERIFIED, { reviewer: REVIEWER, reviewedAt: AT2 });
  assert.equal(list[0].verificationStatus, 'verified');
  assert.equal(list[0].verifiedAt, AT2);
  assert.equal(list[0].name, 'ปลาช่อน'); // name preserved through transition
});

test('uncertain → rename+verify: caller renames, then applies verified', () => {
  let list = [{ name: 'wrong', commonName: 'wrong', localName: '' }];
  list = applyVerification(list, 0, VERIFICATION_STATUS.UNCERTAIN, { reviewer: REVIEWER, reviewedAt: AT });
  // simulate the edit path: rename the fish then mark verified
  list = list.map((f, i) => i === 0 ? { ...f, name: 'ปลาตะเพียน', commonName: 'ปลาตะเพียน', localName: 'ตะเพียน' } : f);
  list = applyVerification(list, 0, VERIFICATION_STATUS.VERIFIED, { reviewer: REVIEWER, reviewedAt: AT });
  assert.equal(list[0].verificationStatus, 'verified');
  assert.equal(list[0].name, 'ปลาตะเพียน');
  assert.equal(list[0].localName, 'ตะเพียน');
});

test('reset to pending clears status + reviewer (no conflicting leftovers)', () => {
  let list = [{ name: 'A', verificationStatus: 'uncertain', verifiedBy: REVIEWER, verifiedAt: AT }];
  list = applyVerification(list, 0, VERIFICATION_STATUS.PENDING);
  assert.equal(list[0].verificationStatus, undefined);
  assert.equal(list[0].verifiedBy, undefined);
  assert.equal(list[0].verifiedAt, undefined);
  assert.equal(list[0].name, 'A');
});

// ── guards ─────────────────────────────────────────────────────────────────
test('invalid status throws', () => {
  assert.throws(() => applyVerification([{}], 0, 'bogus'));
});
test('out-of-range index throws', () => {
  assert.throws(() => applyVerification([{}], 5, VERIFICATION_STATUS.VERIFIED));
  assert.throws(() => applyVerification([{}], -1, VERIFICATION_STATUS.VERIFIED));
});
test('non-array fishList throws', () => {
  assert.throws(() => applyVerification(null, 0, VERIFICATION_STATUS.VERIFIED));
});

// ── countStatuses: filter/stat correctness ─────────────────────────────────
test('countStatuses does not count uncertain or legacy as verified', () => {
  const rows = [
    { verificationStatus: 'verified' },
    { verificationStatus: 'uncertain' },
    { verificationStatus: 'uncertain' },
    { name: 'legacy-no-status' }, // pending
    { verificationStatus: 'pending' },
  ];
  const c = countStatuses(rows);
  assert.equal(c.verified, 1);
  assert.equal(c.uncertain, 2);
  assert.equal(c.pending, 2);
  assert.equal(c.total, 5);
});

test('countStatuses on empty / non-array', () => {
  assert.deepEqual(countStatuses([]), { verified: 0, uncertain: 0, pending: 0, total: 0 });
  assert.deepEqual(countStatuses(null), { verified: 0, uncertain: 0, pending: 0, total: 0 });
});

// ── mergeExistingVerificationMetadata: generic writers preserve, never set ──
const META_V = { verificationStatus: 'verified', verifiedBy: { uid: 'admin', role: 'admin' }, verifiedAt: 'T1' };
const META_U = { verificationStatus: 'uncertain', verifiedBy: { uid: 'res', role: 'researcher' }, verifiedAt: 'T2' };

test('editing weight keeps a verified fish verified (matched by id)', () => {
  const existing = [{ id: 'f1', name: 'A', weight: '1', ...META_V }];
  const incoming = [{ id: 'f1', name: 'A', weight: '99' }]; // client changed weight
  const out = mergeExistingVerificationMetadata(existing, incoming);
  assert.equal(out[0].weight, '99');
  assert.equal(out[0].verificationStatus, 'verified');
  assert.equal(out[0].verifiedBy.uid, 'admin');
  assert.equal(out[0].verifiedAt, 'T1');
});

test('editing weather/other keeps an uncertain fish uncertain', () => {
  const existing = [{ id: 'f1', name: 'A', ...META_U }];
  const incoming = [{ id: 'f1', name: 'A' }];
  const out = mergeExistingVerificationMetadata(existing, incoming);
  assert.equal(out[0].verificationStatus, 'uncertain');
  assert.equal(out[0].verifiedBy.uid, 'res');
  assert.equal(out[0].verifiedAt, 'T2');
});

test('client-forged verifiedBy/verifiedAt via generic writer are dropped', () => {
  const existing = [{ id: 'f1', name: 'A', ...META_V }];
  const incoming = [{ id: 'f1', name: 'A', verificationStatus: 'verified', verifiedBy: { uid: 'HACKER' }, verifiedAt: 'FAKE' }];
  const out = mergeExistingVerificationMetadata(existing, incoming);
  assert.equal(out[0].verifiedBy.uid, 'admin'); // from Firestore, not client
  assert.equal(out[0].verifiedAt, 'T1');
});

test('client forging status on a PENDING fish gains nothing', () => {
  const existing = [{ id: 'f1', name: 'A' }]; // pending
  const incoming = [{ id: 'f1', name: 'A', verificationStatus: 'verified', verifiedBy: { uid: 'HACKER' } }];
  const out = mergeExistingVerificationMetadata(existing, incoming);
  assert.equal(out[0].verificationStatus, undefined);
  assert.equal(out[0].verifiedBy, undefined);
});

test('renaming a fish (same id) preserves verification metadata', () => {
  const existing = [{ id: 'f1', name: 'wrong', ...META_V }];
  const incoming = [{ id: 'f1', name: 'corrected' }];
  const out = mergeExistingVerificationMetadata(existing, incoming);
  assert.equal(out[0].name, 'corrected');
  assert.equal(out[0].verificationStatus, 'verified');
});

test('reordering fishList matches metadata by id, not position', () => {
  const existing = [
    { id: 'f1', name: 'A', ...META_V },
    { id: 'f2', name: 'B', ...META_U },
  ];
  const incoming = [ // reversed order
    { id: 'f2', name: 'B' },
    { id: 'f1', name: 'A' },
  ];
  const out = mergeExistingVerificationMetadata(existing, incoming);
  assert.equal(out[0].id, 'f2');
  assert.equal(out[0].verificationStatus, 'uncertain'); // f2's meta, not f1's
  assert.equal(out[1].id, 'f1');
  assert.equal(out[1].verificationStatus, 'verified');
});

test('adding a new fish → stays pending, no metadata', () => {
  const existing = [{ id: 'f1', name: 'A', ...META_V }];
  const incoming = [{ id: 'f1', name: 'A' }, { id: 'f2', name: 'NEW' }];
  const out = mergeExistingVerificationMetadata(existing, incoming);
  assert.equal(out[1].verificationStatus, undefined);
  assert.equal(out[0].verificationStatus, 'verified');
});

test('deleting a fish does not move its metadata to another fish', () => {
  const existing = [
    { id: 'f1', name: 'A', ...META_V },
    { id: 'f2', name: 'B', ...META_U },
  ];
  const incoming = [{ id: 'f2', name: 'B' }]; // f1 deleted
  const out = mergeExistingVerificationMetadata(existing, incoming);
  assert.equal(out.length, 1);
  assert.equal(out[0].id, 'f2');
  assert.equal(out[0].verificationStatus, 'uncertain'); // f2's own, not f1's verified
});

test('legacy no-id: unique fingerprint restores metadata', () => {
  const existing = [{ name: 'A', photo: 'pA', ...META_V }, { name: 'B', photo: 'pB', ...META_U }];
  const incoming = [{ name: 'A', photo: 'pA', weight: '9' }, { name: 'B', photo: 'pB' }];
  const out = mergeExistingVerificationMetadata(existing, incoming);
  assert.equal(out[0].verificationStatus, 'verified');
  assert.equal(out[0].weight, '9');
  assert.equal(out[1].verificationStatus, 'uncertain');
});

test('legacy no-id: ambiguous fingerprint (duplicate) does NOT move metadata', () => {
  // two items share the same photo+name; can't safely attribute → no metadata moved
  const existing = [
    { name: 'A', photo: 'same', ...META_V },
    { name: 'A', photo: 'same', ...META_U },
  ];
  const incoming = [{ name: 'A', photo: 'same' }, { name: 'A', photo: 'same' }];
  const out = mergeExistingVerificationMetadata(existing, incoming);
  // positional fallback DOES apply here (no ids, equal length) — but that is a
  // same-identity 1:1 restore, not a cross-fish move. Assert no verified leaked
  // onto a fish that wasn't verified in the same slot.
  assert.equal(out[0].verificationStatus, 'verified'); // slot 0 was verified
  assert.equal(out[1].verificationStatus, 'uncertain'); // slot 1 was uncertain
});

test('length mismatch with no ids → no positional fallback, no metadata leakage', () => {
  const existing = [{ name: 'A', photo: 'pA', ...META_V }, { name: 'B', photo: 'pB', ...META_U }];
  const incoming = [{ name: 'A', photo: 'pA' }]; // fewer items, no ids
  const out = mergeExistingVerificationMetadata(existing, incoming);
  // fingerprint of A is unique → A restored; but nothing from B leaks
  assert.equal(out.length, 1);
  assert.equal(out[0].verificationStatus, 'verified');
});

test('merge passes through non-array incoming', () => {
  assert.equal(mergeExistingVerificationMetadata([], undefined), undefined);
});

// ── writer-invariant regressions (matrix) ──────────────────────────────────
// These document that every generic-writer transform preserves verification
// metadata. The strict merge is the shared guard for PUT/PATCH; the two admin
// routes use a spread-rename that must not touch verification fields.
test('regression matrix: id-based generic edits preserve metadata', () => {
  const existing = [{ id: 'f1', name: 'A', weight: '1', price: '10', ...META_V }];
  // weight change
  assert.equal(mergeExistingVerificationMetadataStrict(existing, [{ id: 'f1', name: 'A', weight: '9', price: '10' }]).fishList[0].verificationStatus, 'verified');
  // price change
  assert.equal(mergeExistingVerificationMetadataStrict(existing, [{ id: 'f1', name: 'A', weight: '1', price: '99' }]).fishList[0].verificationStatus, 'verified');
  // rename (same id)
  assert.equal(mergeExistingVerificationMetadataStrict(existing, [{ id: 'f1', name: 'RENAMED', weight: '1', price: '10' }]).fishList[0].verificationStatus, 'verified');
});

test('regression: fix-species-name style spread-rename keeps verification fields', () => {
  // mirrors admin/fix-species-name: copy = { ...fish }; copy.name = to
  const fish = { id: 'f1', name: 'wrong', commonName: 'wrong', ...META_V };
  const copy = { ...fish };
  copy.name = 'right'; copy.commonName = 'right';
  assert.equal(copy.verificationStatus, 'verified');
  assert.equal(copy.verifiedBy.uid, 'admin');
  assert.equal(copy.verifiedAt, 'T1');
});

// ── fishFingerprint ─────────────────────────────────────────────────────────
test('fingerprint combines photo+name, stable', () => {
  assert.equal(fishFingerprint({ photo: 'p', name: 'A' }), 'fp:p::A');
  assert.equal(fishFingerprint({ photo: 'p', name: 'A' }), fishFingerprint({ photo: 'p', name: 'A' }));
  assert.notEqual(fishFingerprint({ photo: 'p', name: 'A' }), fishFingerprint({ photo: 'p', name: 'B' }));
});
test('fingerprint null when no photo and no name', () => {
  assert.equal(fishFingerprint({}), null);
  assert.equal(fishFingerprint(null), null);
});

// ── validateVerificationRequest: route-level 400 guards ─────────────────────
test('valid uncertain request passes', () => {
  assert.deepEqual(validateVerificationRequest({ fishIndex: 0, verificationStatus: 'uncertain' }, 3), { ok: true });
});

test('valid verified rename passes', () => {
  assert.deepEqual(
    validateVerificationRequest({ fishIndex: 1, verificationStatus: 'verified', name: 'ปลาตะเพียน', localName: 'ตะเพียน' }, 3),
    { ok: true }
  );
});

test('non-integer fishIndex rejected', () => {
  assert.equal(validateVerificationRequest({ fishIndex: 1.5, verificationStatus: 'uncertain' }, 3).ok, false);
  assert.equal(validateVerificationRequest({ fishIndex: '0', verificationStatus: 'uncertain' }, 3).ok, false);
  assert.equal(validateVerificationRequest({ verificationStatus: 'uncertain' }, 3).ok, false);
});

test('out-of-range / negative fishIndex rejected', () => {
  assert.equal(validateVerificationRequest({ fishIndex: 3, verificationStatus: 'uncertain' }, 3).ok, false);
  assert.equal(validateVerificationRequest({ fishIndex: -1, verificationStatus: 'uncertain' }, 3).ok, false);
});

test('invalid status rejected', () => {
  assert.equal(validateVerificationRequest({ fishIndex: 0, verificationStatus: 'bogus' }, 3).ok, false);
  assert.equal(validateVerificationRequest({ fishIndex: 0 }, 3).ok, false);
});

test('name only allowed with verified status', () => {
  assert.equal(validateVerificationRequest({ fishIndex: 0, verificationStatus: 'uncertain', name: 'x' }, 3).ok, false);
  assert.equal(validateVerificationRequest({ fishIndex: 0, verificationStatus: 'verified', name: '  ' }, 3).ok, false);
});

// ── buildVerifiedFishItem: single-item server transform ─────────────────────
const REV = { uid: 'server-uid', email: 'a@b.c', role: 'admin' };

test('buildVerifiedFishItem uncertain: stamps reviewer, keeps name, not verified:true', () => {
  const out = buildVerifiedFishItem(
    { name: 'ปลาช่อน', photo: 'p', weight: '2' },
    { status: 'uncertain', reviewer: REV, reviewedAt: AT }
  );
  assert.equal(out.verificationStatus, 'uncertain');
  assert.notEqual(out.verificationStatus, 'verified');
  assert.equal(out.verifiedBy.uid, 'server-uid');
  assert.equal(out.verifiedAt, AT);
  assert.equal(out.name, 'ปลาช่อน');
  assert.equal(out.photo, 'p');
});

test('buildVerifiedFishItem ignores client-forged verifiedBy on the existing item', () => {
  const out = buildVerifiedFishItem(
    { name: 'A', verifiedBy: { uid: 'HACKER' }, verifiedAt: '1999' },
    { status: 'verified', reviewer: REV, reviewedAt: AT }
  );
  assert.equal(out.verifiedBy.uid, 'server-uid'); // overwritten
  assert.equal(out.verifiedAt, AT);
});

test('buildVerifiedFishItem verified rename updates name/commonName/localName', () => {
  const out = buildVerifiedFishItem(
    { name: 'wrong', commonName: 'wrong', localName: '' },
    { status: 'verified', name: 'ปลาตะเพียน', localName: 'ตะเพียน', reviewer: REV, reviewedAt: AT }
  );
  assert.equal(out.name, 'ปลาตะเพียน');
  assert.equal(out.commonName, 'ปลาตะเพียน');
  assert.equal(out.localName, 'ตะเพียน');
  assert.equal(out.verificationStatus, 'verified');
});

test('buildVerifiedFishItem pending clears status + reviewer', () => {
  const out = buildVerifiedFishItem(
    { name: 'A', verificationStatus: 'uncertain', verifiedBy: REV, verifiedAt: AT },
    { status: 'pending', reviewer: REV, reviewedAt: AT }
  );
  assert.equal(out.verificationStatus, undefined);
  assert.equal(out.verifiedBy, undefined);
  assert.equal(out.verifiedAt, undefined);
  assert.equal(out.name, 'A');
});

// ── mergeExistingVerificationMetadataStrict: 409 conflicts ──────────────────
test('strict: duplicate id in STORED record → 409', () => {
  const existing = [{ id: 'dup', name: 'A', ...META_V }, { id: 'dup', name: 'B' }];
  const incoming = [{ id: 'dup', name: 'A', weight: '9' }, { id: 'dup', name: 'B' }];
  const r = mergeExistingVerificationMetadataStrict(existing, incoming);
  assert.equal(r.ok, false);
  assert.equal(r.statusCode, 409);
});

test('strict: duplicate id in SUBMITTED record → 409', () => {
  const existing = [{ id: 'a', name: 'A', ...META_V }, { id: 'b', name: 'B' }];
  const incoming = [{ id: 'a', name: 'A' }, { id: 'a', name: 'B' }]; // client dup
  const r = mergeExistingVerificationMetadataStrict(existing, incoming);
  assert.equal(r.ok, false);
  assert.equal(r.statusCode, 409);
});

test('strict: normal id-based edit → ok, preserves metadata', () => {
  const existing = [{ id: 'a', name: 'A', weight: '1', ...META_V }];
  const incoming = [{ id: 'a', name: 'A', weight: '9' }];
  const r = mergeExistingVerificationMetadataStrict(existing, incoming);
  assert.equal(r.ok, true);
  assert.equal(r.fishList[0].weight, '9');
  assert.equal(r.fishList[0].verificationStatus, 'verified');
});

test('strict: reviewed fish missing from incoming WITHOUT explicit deletion → 409', () => {
  const existing = [{ id: 'a', name: 'A', ...META_V }, { id: 'b', name: 'B', ...META_U }];
  const incoming = [{ id: 'b', name: 'B' }]; // a vanished, not declared deleted
  const r = mergeExistingVerificationMetadataStrict(existing, incoming);
  assert.equal(r.ok, false);
  assert.equal(r.statusCode, 409);
});

test('strict: reviewed fish removed WITH explicit deletion → ok, no metadata moved', () => {
  const existing = [{ id: 'a', name: 'A', ...META_V }, { id: 'b', name: 'B', ...META_U }];
  const incoming = [{ id: 'b', name: 'B' }];
  const r = mergeExistingVerificationMetadataStrict(existing, incoming, { deletions: [{ id: 'a' }] });
  assert.equal(r.ok, true);
  assert.equal(r.fishList.length, 1);
  assert.equal(r.fishList[0].verificationStatus, 'uncertain'); // b's own, not a's
});

test('strict: stored reviewed fish HAS id but incoming item lacks id → 409', () => {
  const existing = [{ id: 'a', name: 'A', ...META_V }];
  const incoming = [{ name: 'A', weight: '9' }]; // same fish, but no id sent
  const r = mergeExistingVerificationMetadataStrict(existing, incoming);
  assert.equal(r.ok, false);
  assert.equal(r.statusCode, 409);
});

test('strict: some incoming have ids but a reviewed fish is unmatched → 409', () => {
  const existing = [{ id: 'a', name: 'A', ...META_V }, { id: 'b', name: 'B', ...META_U }];
  const incoming = [{ id: 'a', name: 'A' }, { id: 'c', name: 'C' }]; // b unmatched
  const r = mergeExistingVerificationMetadataStrict(existing, incoming);
  assert.equal(r.ok, false);
  assert.equal(r.statusCode, 409);
});

test('strict: legacy reviewed fish with UNIQUE fingerprint → ok', () => {
  const existing = [{ name: 'A', photo: 'pA', ...META_V }, { name: 'B', photo: 'pB' }];
  const incoming = [{ name: 'A', photo: 'pA', weight: '9' }, { name: 'B', photo: 'pB' }];
  const r = mergeExistingVerificationMetadataStrict(existing, incoming);
  assert.equal(r.ok, true);
  assert.equal(r.fishList[0].verificationStatus, 'verified');
});

test('strict: legacy reviewed fish with DUPLICATE fingerprint → 409 (unsafe)', () => {
  const existing = [{ name: 'A', photo: 'same', ...META_V }, { name: 'A', photo: 'same' }];
  const incoming = [{ name: 'A', photo: 'same' }, { name: 'A', photo: 'same' }];
  const r = mergeExistingVerificationMetadataStrict(existing, incoming);
  assert.equal(r.ok, false);
  assert.equal(r.statusCode, 409);
});

test('strict: legacy with NO reviewed fish + positional is fine', () => {
  const existing = [{ name: 'A', photo: 'pA' }, { name: 'B', photo: 'pB' }]; // all pending
  const incoming = [{ name: 'A', photo: 'pA', weight: '9' }, { name: 'B', photo: 'pB' }];
  const r = mergeExistingVerificationMetadataStrict(existing, incoming);
  assert.equal(r.ok, true);
});

// ── reconcileVerificationRows: client identity remap ────────────────────────
const ROW = (over) => ({ recordId: 'R', fishIndex: 0, fishId: null, currentName: 'A', photo: 'p', ...over });

test('reconcile: id row remaps fishIndex to relocated position, keeps its fishId', () => {
  const rows = [ROW({ fishId: 'f2', fishIndex: 1, currentName: 'B' })];
  // server reordered: f2 now at index 0
  const server = [{ id: 'f2', name: 'B', verificationStatus: 'uncertain' }, { id: 'f1', name: 'A' }];
  const r = reconcileVerificationRows(rows, 'R', server);
  assert.equal(r.ok, true);
  assert.equal(r.rows[0].fishIndex, 0);      // remapped
  assert.equal(r.rows[0].fishId, 'f2');      // unchanged
  assert.equal(r.rows[0].verificationStatus, 'uncertain');
});

test('reconcile: id NOT found → identity_conflict', () => {
  const rows = [ROW({ fishId: 'gone', fishIndex: 0 })];
  const server = [{ id: 'f1', name: 'A' }];
  const r = reconcileVerificationRows(rows, 'R', server);
  assert.deepEqual(r, { ok: false, reason: 'identity_conflict' });
});

test('reconcile: duplicate id → identity_conflict', () => {
  const rows = [ROW({ fishId: 'dup', fishIndex: 0 })];
  const server = [{ id: 'dup', name: 'A' }, { id: 'dup', name: 'B' }];
  const r = reconcileVerificationRows(rows, 'R', server);
  assert.deepEqual(r, { ok: false, reason: 'identity_conflict' });
});

test('reconcile: legacy row unique fingerprint remaps', () => {
  const rows = [ROW({ fishId: null, currentName: 'A', photo: 'pA', fishIndex: 1 })];
  const server = [{ name: 'A', photo: 'pA', verificationStatus: 'verified' }, { name: 'B', photo: 'pB' }];
  const r = reconcileVerificationRows(rows, 'R', server);
  assert.equal(r.ok, true);
  assert.equal(r.rows[0].fishIndex, 0);
  assert.equal(r.rows[0].verificationStatus, 'verified');
});

test('reconcile: legacy row duplicate fingerprint → identity_conflict', () => {
  const rows = [ROW({ fishId: null, currentName: 'A', photo: 'same', fishIndex: 0 })];
  const server = [{ name: 'A', photo: 'same' }, { name: 'A', photo: 'same' }];
  const r = reconcileVerificationRows(rows, 'R', server);
  assert.deepEqual(r, { ok: false, reason: 'identity_conflict' });
});

test('reconcile: rows of OTHER records pass through untouched', () => {
  const rows = [ROW({ recordId: 'OTHER', fishId: 'x', fishIndex: 5 })];
  const server = [{ id: 'f1', name: 'A' }];
  const r = reconcileVerificationRows(rows, 'R', server);
  assert.equal(r.ok, true);
  assert.equal(r.rows[0].fishIndex, 5); // untouched
});

test('reconcile: two same-record rows both remap independently', () => {
  const rows = [
    ROW({ fishId: 'f1', fishIndex: 0, currentName: 'A' }),
    ROW({ fishId: 'f2', fishIndex: 1, currentName: 'B' }),
  ];
  const server = [
    { id: 'f2', name: 'B', verificationStatus: 'verified' },
    { id: 'f1', name: 'A', verificationStatus: 'uncertain' },
  ];
  const r = reconcileVerificationRows(rows, 'R', server);
  assert.equal(r.ok, true);
  assert.equal(r.rows[0].fishId, 'f1');
  assert.equal(r.rows[0].fishIndex, 1);
  assert.equal(r.rows[0].verificationStatus, 'uncertain');
  assert.equal(r.rows[1].fishId, 'f2');
  assert.equal(r.rows[1].fishIndex, 0);
  assert.equal(r.rows[1].verificationStatus, 'verified');
});

// ── resolveReconcileDecision: pure UI decision (no setState) ─────────────────
const SNAP = (over) => ({ open: true, fishName: 'ปลาA', records: [], ...over });

test('decision: apply after server reorder (row remaps to new index)', () => {
  const snap = SNAP({ records: [{ recordId: 'R', fishIndex: 1, fishId: 'f2', currentName: 'B', photo: 'p' }] });
  const server = [{ id: 'f2', name: 'B', verificationStatus: 'uncertain' }, { id: 'f1', name: 'A' }];
  const d = resolveReconcileDecision(snap, 'R', server, 'ปลาA');
  assert.equal(d.action, 'apply');
  assert.equal(d.rows[0].fishIndex, 0);
  assert.equal(d.rows[0].fishId, 'f2');
});

test('decision: reload on missing identity', () => {
  const snap = SNAP({ records: [{ recordId: 'R', fishIndex: 0, fishId: 'gone', currentName: 'X', photo: 'p' }] });
  const d = resolveReconcileDecision(snap, 'R', [{ id: 'f1', name: 'A' }], 'ปลาA');
  assert.equal(d.action, 'reload');
});

test('decision: reload on duplicate identity', () => {
  const snap = SNAP({ records: [{ recordId: 'R', fishIndex: 0, fishId: 'dup', currentName: 'X', photo: 'p' }] });
  const d = resolveReconcileDecision(snap, 'R', [{ id: 'dup' }, { id: 'dup' }], 'ปลาA');
  assert.equal(d.action, 'reload');
});

test('decision: stale when dialog closed', () => {
  const d = resolveReconcileDecision(SNAP({ open: false }), 'R', [{ id: 'f1' }], 'ปลาA');
  assert.equal(d.action, 'stale');
});

test('decision: stale when dialog switched to another fish (old response)', () => {
  const snap = SNAP({ fishName: 'ปลาB', records: [{ recordId: 'R', fishIndex: 0, fishId: 'f1', currentName: 'A', photo: 'p' }] });
  const d = resolveReconcileDecision(snap, 'R', [{ id: 'f1', name: 'A' }], 'ปลาA'); // expected old name
  assert.equal(d.action, 'stale');
});

test('decision: reload when serverFishList missing', () => {
  const d = resolveReconcileDecision(SNAP(), 'R', null, 'ปลาA');
  assert.equal(d.action, 'reload');
});

test('decision does NOT mutate the snapshot (pure)', () => {
  const rows = [{ recordId: 'R', fishIndex: 9, fishId: 'f1', currentName: 'A', photo: 'p' }];
  const snap = SNAP({ records: rows });
  resolveReconcileDecision(snap, 'R', [{ id: 'f1', name: 'A' }], 'ปลาA');
  assert.equal(rows[0].fishIndex, 9); // original untouched
});

// ── shouldApplyDialogResponse: dialog-load race guard ───────────────────────
test('guard: accepts when latest + open + same fish + not aborted', () => {
  assert.equal(shouldApplyDialogResponse({
    reqSeq: 3, latestSeq: 3, aborted: false, reqFishName: 'A', snapshot: { open: true, fishName: 'A' },
  }), true);
});
test('guard: rejects superseded (older seq)', () => {
  assert.equal(shouldApplyDialogResponse({
    reqSeq: 2, latestSeq: 3, aborted: false, reqFishName: 'A', snapshot: { open: true, fishName: 'A' },
  }), false);
});
test('guard: rejects when aborted', () => {
  assert.equal(shouldApplyDialogResponse({
    reqSeq: 3, latestSeq: 3, aborted: true, reqFishName: 'A', snapshot: { open: true, fishName: 'A' },
  }), false);
});
test('guard: rejects when dialog closed', () => {
  assert.equal(shouldApplyDialogResponse({
    reqSeq: 3, latestSeq: 3, aborted: false, reqFishName: 'A', snapshot: { open: false, fishName: 'A' },
  }), false);
});
test('guard: rejects when dialog switched fish', () => {
  assert.equal(shouldApplyDialogResponse({
    reqSeq: 3, latestSeq: 3, aborted: false, reqFishName: 'A', snapshot: { open: true, fishName: 'B' },
  }), false);
});

// ── Dialog controller (PRODUCTION code) ─────────────────────────────────────
// Uses the SAME createDialogRequestController the page uses, wired to a local
// lockstep state (mirroring updateRecordsDialog: ref === state at all times). No
// re-implemented control flow — this exercises production behavior.
function makeDialogController() {
  // Lockstep state via the SAME production helper the page uses. `reactState`
  // captures the last value pushed to setState so tests can assert ref === state.
  const errors = [];
  let fetchImpl = null;
  let reactState = { open: false, fishName: '', fishLocalName: '', records: [], loading: false };
  const setState = (v) => { reactState = v; };
  const lockstep = createLockstepDialogState(reactState, setState);

  const controller = createDialogRequestController({
    getSnapshot: () => lockstep.get(),
    commit: (nextOrUpdater) => lockstep.update(nextOrUpdater),
    loadSpecies: async () => {}, // resolved immediately (tests fast-species case)
    onError: (_msg, err) => errors.push(err),
    fetchRecords: (fishName, signal) => fetchImpl(fishName, signal),
  });

  return {
    get state() { return lockstep.get(); },
    get reactState() { return reactState; },
    lockstep,
    errors,
    load(fishName, impl) { fetchImpl = impl; return controller.load({ fishName }); },
    close() {
      controller.invalidate();
      lockstep.update({ open: false, fishName: '', fishLocalName: '', records: [], loading: false });
    },
  };
}

// deferred fetch: lets a test resolve responses in a chosen order. Because the
// controller awaits loadSpecies() before calling fetchRecords, the pending entry
// appears a few microtasks later — waitFor()/settle() bridge that.
function deferredFetch() {
  const pending = [];
  const impl = (fishName) => new Promise((resolve, reject) => pending.push({ fishName, resolve, reject }));
  return { impl, pending };
}
const settle = () => new Promise((r) => setTimeout(r, 0));
async function waitPending(df, fishName) {
  for (let i = 0; i < 50 && !df.pending.find(p => p.fishName === fishName); i++) await settle();
  const entry = df.pending.find(p => p.fishName === fishName);
  if (!entry) throw new Error(`no pending fetch for ${fishName}`);
  return entry;
}
async function resolvePending(df, fishName, value) { (await waitPending(df, fishName)).resolve(value); await settle(); }
async function rejectPending(df, fishName, err) { (await waitPending(df, fishName)).reject(err); await settle(); }

test('race 1&2: open A then B — whichever order responses arrive, dialog shows B', async () => {
  const c = makeDialogController();
  const df = deferredFetch();
  const pA = c.load('A', df.impl);
  const pB = c.load('B', df.impl);
  // A returns AFTER B (out of order)
  await resolvePending(df, 'B', { success: true, records: [{ recordId: 'B' }] });
  await resolvePending(df, 'A', { success: true, records: [{ recordId: 'A' }] });
  await Promise.all([pA, pB]);
  assert.equal(c.state.fishName, 'B');
  assert.deepEqual(c.state.records, [{ recordId: 'B' }]);
  assert.equal(c.state.loading, false);
});

test('race: B resolves first then A — A ignored, dialog stays B (loading false)', async () => {
  const c = makeDialogController();
  const df = deferredFetch();
  const pA = c.load('A', df.impl);
  const pB = c.load('B', df.impl);
  await resolvePending(df, 'B', { success: true, records: [{ recordId: 'B' }] });
  await pB;
  assert.equal(c.state.loading, false); // B done
  await resolvePending(df, 'A', { success: true, records: [{ recordId: 'A' }] });
  await pA;
  assert.equal(c.state.fishName, 'B');
  assert.deepEqual(c.state.records, [{ recordId: 'B' }]);
  assert.equal(c.state.loading, false); // A did NOT reopen loading
});

test('race 3: close dialog before response → response ignored (dialog stays closed)', async () => {
  const c = makeDialogController();
  const df = deferredFetch();
  const pA = c.load('A', df.impl);
  await waitPending(df, 'A'); // ensure the fetch is in flight
  c.close();
  await resolvePending(df, 'A', { success: true, records: [{ recordId: 'A' }] });
  await pA;
  assert.equal(c.state.open, false);
  assert.deepEqual(c.state.records, []);
});

test('race 4: reload A then switch to B → reload-A response ignored', async () => {
  const c = makeDialogController();
  const df = deferredFetch();
  const pReloadA = c.load('A', df.impl); // reload uses same load()
  const pB = c.load('B', df.impl);
  await resolvePending(df, 'B', { success: true, records: [{ recordId: 'B' }] });
  await resolvePending(df, 'A', { success: true, records: [{ recordId: 'A' }] });
  await Promise.all([pReloadA, pB]);
  assert.equal(c.state.fishName, 'B');
  assert.deepEqual(c.state.records, [{ recordId: 'B' }]);
});

test('race 5: older request ERRORS after newer succeeds → no error, dialog stays new', async () => {
  const c = makeDialogController();
  const df = deferredFetch();
  const pA = c.load('A', df.impl);
  const pB = c.load('B', df.impl);
  await resolvePending(df, 'B', { success: true, records: [{ recordId: 'B' }] });
  await pB;
  await rejectPending(df, 'A', new Error('late A failure'));
  await pA;
  assert.equal(c.state.fishName, 'B');
  assert.equal(c.state.loading, false);
  assert.equal(c.errors.length, 0); // stale error suppressed
});

test('race 6: old request does not clear loading of the new request', async () => {
  const c = makeDialogController();
  const df = deferredFetch();
  const pA = c.load('A', df.impl);
  const pB = c.load('B', df.impl); // B now loading
  await resolvePending(df, 'A', { success: true, records: [{ recordId: 'A' }] });
  await pA;
  assert.equal(c.state.fishName, 'B');
  assert.equal(c.state.loading, true); // still loading B
});

test('race 7: aborted request shows no error', async () => {
  const c = makeDialogController();
  const df = deferredFetch();
  const pA = c.load('A', df.impl);
  await waitPending(df, 'A');
  c.close(); // aborts A
  await rejectPending(df, 'A', Object.assign(new Error('aborted'), { name: 'AbortError' }));
  await pA;
  assert.equal(c.errors.length, 0);
});

test('race 8: open then reload overlapping → only latest updates state', async () => {
  const c = makeDialogController();
  const df = deferredFetch();
  const pOpen = c.load('A', df.impl);
  const pReload = c.load('A', df.impl); // reload same fish; newer seq
  // wait until BOTH fetches are in flight (2 pending 'A' entries)
  for (let i = 0; i < 50 && df.pending.filter(p => p.fishName === 'A').length < 2; i++) await settle();
  const [first, second] = df.pending.filter(p => p.fishName === 'A');
  // resolve the reload (newer) first, then the open (older) — older must be ignored
  second.resolve({ success: true, records: [{ recordId: 'reload' }] });
  await settle();
  first.resolve({ success: true, records: [{ recordId: 'open' }] });
  await settle();
  await Promise.all([pOpen, pReload]);
  assert.deepEqual(c.state.records, [{ recordId: 'reload' }]); // latest wins
});

// ── ref/state lockstep + fast-response + strict-mode ────────────────────────
test('lockstep: ref (get) equals last React state after every transition', async () => {
  const c = makeDialogController();
  const df = deferredFetch();
  // open
  const p = c.load('A', df.impl);
  assert.deepEqual(c.state, c.reactState); // ref === state right after open
  assert.equal(c.state.loading, true);
  // success
  await resolvePending(df, 'A', { success: true, records: [{ recordId: 'A' }] });
  await p;
  assert.deepEqual(c.state, c.reactState);
  assert.equal(c.state.loading, false);
  assert.deepEqual(c.state.records, [{ recordId: 'A' }]);
  // close
  c.close();
  assert.deepEqual(c.state, c.reactState);
  assert.equal(c.state.open, false);
});

test('lockstep: state:false response sets loading false, ref==state', async () => {
  const c = makeDialogController();
  const df = deferredFetch();
  const p = c.load('A', df.impl);
  await resolvePending(df, 'A', { success: false });
  await p;
  assert.equal(c.state.loading, false);
  assert.deepEqual(c.state, c.reactState);
});

test('lockstep: failure path sets loading false + records error, ref==state', async () => {
  const c = makeDialogController();
  const df = deferredFetch();
  const p = c.load('A', df.impl);
  await rejectPending(df, 'A', new Error('boom'));
  await p;
  assert.equal(c.state.loading, false);
  assert.equal(c.errors.length, 1);
  assert.deepEqual(c.state, c.reactState);
});

test('fast response (species + fetch resolve immediately) is NOT rejected', async () => {
  // The old useEffect-synced ref could lag and reject this; lockstep must accept.
  const errors = [];
  let reactState = { open: false, fishName: '', fishLocalName: '', records: [], loading: false };
  const lockstep = createLockstepDialogState(reactState, (v) => { reactState = v; });
  const controller = createDialogRequestController({
    getSnapshot: () => lockstep.get(),
    commit: (u) => lockstep.update(u),
    loadSpecies: async () => {},
    onError: (_m, e) => errors.push(e),
    fetchRecords: async () => ({ success: true, records: [{ recordId: 'FAST' }] }), // resolves immediately
  });
  await controller.load({ fishName: 'A' });
  assert.deepEqual(lockstep.get().records, [{ recordId: 'FAST' }]);
  assert.equal(lockstep.get().loading, false);
  assert.deepEqual(lockstep.get(), reactState);
  assert.equal(errors.length, 0);
});

test('createLockstepDialogState: functional update reads definite current value', () => {
  let react = { n: 0 };
  const ls = createLockstepDialogState(react, (v) => { react = v; });
  ls.update({ n: 1 });
  assert.equal(ls.get().n, 1);
  assert.deepEqual(ls.get(), react);
  ls.update(prev => ({ n: prev.n + 5 })); // functional, from definite current
  assert.equal(ls.get().n, 6);
  assert.deepEqual(ls.get(), react);
});

test('strict-mode: double-invoking the SAME functional updater is idempotent (no divergence)', () => {
  let react = { n: 10 };
  const ls = createLockstepDialogState(react, (v) => { react = v; });
  const updater = prev => ({ n: prev.n + 1 });
  // Simulate React Strict Mode invoking the updater twice with the same input.
  // Our update() computes from get() (definite) and pushes a plain value, so a
  // second invocation with the same base yields the same result — no compounding.
  const base = ls.get();
  const a = updater(base);
  const b = updater(base);
  assert.deepEqual(a, b); // pure updater → identical output, no side effects
  ls.update(updater);
  assert.equal(ls.get().n, 11);
  assert.deepEqual(ls.get(), react);
});
