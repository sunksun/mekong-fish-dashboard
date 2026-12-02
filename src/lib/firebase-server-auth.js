// Server-only. Signs the Firebase *client* SDK in as the dashboard server.
//
// Many API routes (and the RAG retriever) use the Firebase client SDK on the
// server. Under stage-1 rules they ran unauthenticated, which is why users,
// fishingRecords and rag_embeddings had to stay world-readable. Stage-2 rules
// close those reads, so the server signs in with a custom token for a fixed
// service uid carrying the claim { svc: true } (see firestore.rules.stage2 →
// isServer()). The token is minted locally with the Admin SDK credentials that
// the app already holds (FIREBASE_SERVICE_ACCOUNT), so no extra secret is needed.
//
// Never import this file from client components.
import { signInWithCustomToken } from 'firebase/auth';
import { admin } from './firebase-admin.js';

export const SERVER_UID = 'svc-dashboard-server';

export async function signInServer(auth) {
  if (auth.currentUser?.uid === SERVER_UID) return auth.currentUser;
  if (!admin?.apps?.length) {
    throw new Error('firebase-admin is not initialised; cannot mint the server token');
  }
  const token = await admin.auth().createCustomToken(SERVER_UID, { svc: true });
  const cred = await signInWithCustomToken(auth, token);
  return cred.user;
}
