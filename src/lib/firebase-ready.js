// Server-only. `await ensureFirebaseReady()` at the top of every API route that
// uses the Firebase client SDK (`db` from '@/lib/firebase') on the server.
//
// It signs that client SDK in as the dashboard service account (custom token,
// claim svc == true), which firestore.rules.stage2 requires for users,
// fishingRecords, payments and rag_embeddings. Kept in its own module so that
// firebase-admin is never pulled into client bundles. A failed sign-in is not
// cached: the next call retries.
import { auth } from './firebase';
import { signInServer } from './firebase-server-auth';

let pending = null;

export function ensureFirebaseReady() {
  if (!pending) {
    pending = signInServer(auth).catch((err) => {
      pending = null;
      console.error('[firebase] server sign-in failed — protected reads will be denied:', err.message);
      return null;
    });
  }
  return pending;
}
