// Framework-free core for the dedicated single-fish verification write.
//
// Kept in /lib (no next/server or firebase-admin imports) so it can be unit-
// tested under `node --test` with injected fakes for adminDb / Timestamp. The
// route (src/app/api/fishing-records/[id]/fish-verification/route.js) is a thin
// wrapper that supplies the real dependencies and maps { status, body } to a
// NextResponse. Production behavior is identical — the route just injects deps.

import { computeVerificationUpdate } from './fish-verification.js';

/**
 * Route factory for `PATCH /api/fishing-records/[id]/fish-verification`.
 *
 * All framework/service bindings are injected so the EXACT production handler can
 * be exercised in tests with fakes — the ordering (rate-limit → auth → adminDb →
 * transaction) lives here, so a test fails if production is changed to skip auth,
 * call the handler before auth, or admit a disallowed role.
 *
 * The production route builds its PATCH from this same factory (see
 * src/app/api/fishing-records/[id]/fish-verification/route.js).
 *
 * @param {object} deps
 * @param {function} deps.requireAdminOrResearcher  (request) => authObj | denialResponse
 * @param {function} deps.isDenial                  (authResult) => boolean (is it a denial response?)
 * @param {function} deps.rateLimit                 (request, opts) => { limited, ... }
 * @param {function} deps.tooManyRequests           (rl) => response (429)
 * @param {object}   deps.RATE_LIMITS
 * @param {object}   deps.adminDb                   Firestore Admin (or null)
 * @param {object}   deps.Timestamp
 * @param {function} deps.computeTotals
 * @param {function} deps.json                      (body, { status }) => response
 * @returns {function} async (request, ctx) => response
 */
export function createFishVerificationPATCH(deps) {
  const {
    requireAdminOrResearcher, isDenial, rateLimit, tooManyRequests, RATE_LIMITS,
    adminDb, Timestamp, computeTotals, json,
  } = deps;

  return async function PATCH(request, ctx) {
    const rl = rateLimit(request, { ...RATE_LIMITS.AUTHENTICATED, key: 'fishing-record-fish-verification' });
    if (rl.limited) return tooManyRequests(rl);

    const auth = await requireAdminOrResearcher(request);
    if (isDenial(auth)) return auth; // 401/403 NextResponse from the guard

    if (!adminDb) {
      return json({ success: false, error: 'Server not configured for database access' }, { status: 500 });
    }

    const params = ctx && ctx.params ? await ctx.params : {};
    const id = params.id;
    const body = await request.json().catch(() => null);

    const { status, body: payload } = await applyFishVerification(
      { adminDb, Timestamp, computeTotals },
      { id, auth, body }
    );
    return json(payload, { status });
  };
}

/**
 * Production binding for the PATCH route. Kept in a firebase-free module so a
 * test can import it and prove the production PATCH:
 *   - is built via createFishVerificationPATCH,
 *   - wires the REAL requireAdminOrResearcher (whose decision is the real
 *     canManageFishVerification) as the auth guard,
 *   - orders rate-limit → auth → transaction.
 *
 * The route (route.js) calls this with the real deps; a test calls it with a
 * requireAdminOrResearcher built from the REAL canManageFishVerification + fake
 * token IO, so the auth policy under test is production's, not a duplicate.
 *
 * @param {object} deps  same shape as createFishVerificationPATCH deps
 */
export function createProductionFishVerificationPATCH(deps) {
  return createFishVerificationPATCH(deps);
}

/**
 * @param {object} deps
 * @param {object} deps.adminDb        Firestore Admin instance (real or fake)
 * @param {object} deps.Timestamp      { now(): Timestamp }
 * @param {function} deps.computeTotals (fishList) => { totalWeight, totalValue }
 * @param {object} args
 * @param {string} args.id             record id
 * @param {object} args.auth           { uid, email, role } (already authorized)
 * @param {object} args.body           request body (may be null)
 * @returns {Promise<{ status:number, body:object }>}
 */
export async function applyFishVerification({ adminDb, Timestamp, computeTotals }, { id, auth, body }) {
  if (!body || typeof body !== 'object') {
    return { status: 400, body: { success: false, error: 'Invalid JSON body' } };
  }

  const { fishIndex, fishId, fingerprint, verificationStatus, name, localName } = body;
  const reviewer = { uid: auth.uid, email: auth.email || null, role: auth.role || null };
  const reviewedAt = Timestamp.now();

  const docRef = adminDb.collection('fishingRecords').doc(id);

  let updatedRecord;
  let resolvedFishIndex;
  try {
    // Atomic read+write. On a Firestore retry the callback re-reads the latest
    // snapshot, so the merge is always computed from fresh data.
    await adminDb.runTransaction(async (tx) => {
      const snap = await tx.get(docRef);
      if (!snap.exists) {
        const err = new Error('Record not found');
        err.statusCode = 404;
        throw err;
      }
      const data = snap.data();

      const result = computeVerificationUpdate(
        data,
        { fishIndex, fishId, fingerprint, verificationStatus, name, localName },
        { reviewer, reviewedAt, now: Timestamp.now(), computeTotals }
      );
      if (!result.ok) {
        const err = new Error(result.error);
        err.statusCode = result.statusCode || 400;
        throw err;
      }

      tx.update(docRef, result.updateData);
      updatedRecord = { id, ...data, ...result.updateData };
      resolvedFishIndex = result.index;
    });
  } catch (error) {
    const status = error.statusCode || 500;
    if (status >= 500) console.error('Error updating fish verification:', error);
    return { status, body: { success: false, error: error.message || 'Failed to update verification' } };
  }

  const toIso = (v) => (v && typeof v.toDate === 'function' ? v.toDate().toISOString() : v);
  const responseRecord = {
    id: updatedRecord.id,
    fishList: (updatedRecord.fishList || []).map((f) => ({ ...f, verifiedAt: toIso(f.verifiedAt) || null })),
    fishData: updatedRecord.fishData,
    updatedAt: toIso(updatedRecord.updatedAt),
  };

  return {
    status: 200,
    body: {
      success: true,
      message: 'Verification status updated',
      // resolvedFishIndex is authoritative (post-relocation). The request's
      // fishIndex is echoed only for reference and must NOT be treated as latest.
      requestedFishIndex: fishIndex,
      resolvedFishIndex,
      verificationStatus,
      record: responseRecord,
    },
  };
}
