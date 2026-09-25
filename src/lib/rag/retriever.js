/**
 * Semantic retriever: embed query → cosine similarity vs all chunks → top-k.
 *
 * Corpus is small enough (~1,800 chunks as of 2026-07-07) that brute-force
 * in-memory is fine. For larger corpora, swap for a vector DB (Pinecone,
 * Weaviate, pgvector) — the retrieve() interface stays the same.
 */

import { embedQuery, cosineSimilarity } from './embed';
import { loadAllChunks } from './vector-store';

export const DEFAULT_TOP_K = Number(process.env.RETRIEVER_TOP_K || 5);

const PRIMARY_FISH_STATS_IDS = new Set([
  'overall', 'top-by-count', 'top-by-weight', 'top-by-value', 'top-by-records',
  'by-gear', 'by-location', 'yearly', 'monthly',
]);

function isPrimaryResearchChunk(chunk) {
  if (chunk.source === 'fishingRecords') {
    return String(chunk.metadata?.date || '').startsWith('2026-')
      && chunk.metadata?.studyDataset !== 'historical';
  }
  if (chunk.source === 'stats' && PRIMARY_FISH_STATS_IDS.has(chunk.sourceDocId)) {
    return Number(chunk.metadata?.studyYear) === 2026;
  }
  return true;
}

/**
 * @param {string} query
 * @param {{ k?: number, sourceFilter?: string[], minScore?: number }} opts
 * @returns {Promise<Array<{id, source, sourceDocId, text, metadata, score}>>}
 */
export async function retrieve(query, opts = {}) {
  const k = opts.k ?? DEFAULT_TOP_K;
  const minScore = opts.minScore ?? 0.0;
  const sourceFilter = opts.sourceFilter;

  const [qVec, chunks] = await Promise.all([
    embedQuery(query),
    loadAllChunks(),
  ]);

  const scored = [];
  for (const c of chunks) {
    if (!c.embedding) continue;
    if (opts.researchScope === 'primary' && !isPrimaryResearchChunk(c)) continue;
    if (sourceFilter && !sourceFilter.includes(c.source)) continue;
    const rawScore = cosineSimilarity(qVec, c.embedding);
    // Guard: cosine(any, zero-vector) = NaN, breaks sort and downstream logging
    const score = Number.isFinite(rawScore) ? rawScore : 0;
    if (score < minScore) continue;
    scored.push({
      id: c.id,
      source: c.source,
      sourceDocId: c.sourceDocId,
      text: c.text,
      metadata: c.metadata || {},
      score,
    });
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, k);
}
