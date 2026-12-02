// Server-only: cached redactor built from the current users collection.
// Used by /api/chat so that names or phone numbers typed into a question are
// replaced before the question is embedded, sent to Gemini or logged.
import { db } from '@/lib/firebase';
import { ensureFirebaseReady } from '@/lib/firebase-ready';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { buildRedactor } from './redact-names.js';

const TTL_MS = 5 * 60 * 1000;
let cached = null;
let cachedAt = 0;

export async function getPeopleRedactor() {
  if (cached && Date.now() - cachedAt < TTL_MS) return cached;
  await ensureFirebaseReady();
  try {
    const snap = await getDocs(query(collection(db, 'users'), where('role', 'in', ['fisher', 'researcher'])));
    cached = buildRedactor(snap.docs.map((d) => d.data()));
    cachedAt = Date.now();
  } catch (err) {
    // Fail closed on phone numbers at least; names need the users list.
    console.error('[people-redactor] could not load users:', err.message);
    cached = buildRedactor([]);
    cachedAt = Date.now() - TTL_MS + 30_000; // retry in 30 s
  }
  return cached;
}
