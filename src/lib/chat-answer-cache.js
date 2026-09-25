/**
 * In-memory cache for /api/chat answers, keyed by normalized question text.
 *
 * A RAG request costs 2 sequential Gemini calls (embed + generate) plus,
 * for count/species-count questions, a Firestore aggregation on top — the
 * dominant source of chat latency. Common questions (the UI's own quick-
 * prompt chips, and anything users tend to re-ask) get asked by many
 * different users; there is no reason to re-run the full pipeline for text
 * that's already been answered recently.
 *
 * TTL matches the RAG corpus cache (src/lib/rag/vector-store.js,
 * CACHE_TTL_MS = 5 min) — a cached chat answer is never staler than the
 * embeddings it would have been regenerated from anyway.
 *
 * Same pattern as featured-fish-photos-cache.js / fishing-records-cache.js:
 * a module-level Map surviving for the life of the server instance. Cleared
 * naturally by TTL expiry; no explicit invalidation hook needed since chat
 * answers are read-only summaries, not something a mutation should bust.
 */
const CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_ENTRIES = 200; // bound memory; chat questions are short strings + small payloads

const cache = new Map(); // key -> { value, cachedAt }

/**
 * Normalizes a question for cache-key purposes: trims whitespace and
 * lowercases. Deliberately simple (no stemming/punctuation-stripping) —
 * exact-phrase reuse (e.g. clicking the same quick-prompt chip, or two users
 * typing the identical question) is the common case this targets; near-miss
 * phrasings are expected to fall through to a fresh RAG call, which is the
 * correct outcome since they may retrieve different chunks.
 */
export function buildChatCacheKey(message, ragMode) {
  return `${ragMode}::${String(message || '').trim().toLowerCase()}`;
}

export function getCachedChatAnswer(key) {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.cachedAt >= CACHE_TTL_MS) {
    cache.delete(key);
    return null;
  }
  return entry.value;
}

export function setCachedChatAnswer(key, value) {
  // Evict the oldest entry first so this stays a simple bounded cache
  // rather than an unbounded map of every distinct question ever asked.
  if (cache.size >= MAX_ENTRIES && !cache.has(key)) {
    const oldestKey = cache.keys().next().value;
    cache.delete(oldestKey);
  }
  cache.set(key, { value, cachedAt: Date.now() });
}
