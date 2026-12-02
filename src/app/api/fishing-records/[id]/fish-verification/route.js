import { ensureFirebaseReady } from '@/lib/firebase-ready';
import { NextResponse } from 'next/server';
import { adminDb, admin } from '@/lib/firebase-admin';
import { requireAdminOrResearcher } from '@/lib/api-auth';
import { rateLimit, tooManyRequests, RATE_LIMITS } from '@/lib/rate-limit';
import { computeFishListTotals } from '@/lib/fish-value';
import { createProductionFishVerificationPATCH } from '@/lib/fish-verification-handler';

const Timestamp = admin.firestore.Timestamp;

// PATCH - Set verification status for a SINGLE fish inside a fishing record.
//
// Body: { fishIndex, fishId?|fingerprint?, verificationStatus, name?, localName? }
//
// Dedicated, single-index, transactional route (vs the generic PATCH): the
// server reads the record inside a transaction, resolves the target by stable
// identity (id/fingerprint, 409 on mismatch), mutates only that item, and stamps
// verifiedBy (authenticated caller) + verifiedAt (server) itself. Every other
// fish is preserved byte-for-byte; client-supplied reviewer fields are ignored.
//
// Built from createFishVerificationPATCH so the exact same handler (with the
// same rate-limit → auth → adminDb → transaction ordering) is unit-tested with
// injected fakes. requireAdminOrResearcher returns a NextResponse on 401/403;
// isDenial detects that so the route bails before touching the database.
const patchHandler = createProductionFishVerificationPATCH({
  requireAdminOrResearcher,
  isDenial: (r) => r instanceof NextResponse,
  rateLimit,
  tooManyRequests,
  RATE_LIMITS,
  adminDb,
  Timestamp,
  computeTotals: computeFishListTotals,
  json: (body, init) => NextResponse.json(body, init),
});

// Wrapped in a concrete function so Next's route-handler type validation sees a
// call signature (a bare `Function`-typed export fails the build type check).
export async function PATCH(request, ctx) {
  await ensureFirebaseReady();
  return patchHandler(request, ctx);
}
