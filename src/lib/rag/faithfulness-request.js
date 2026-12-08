/**
 * Builds the /api/research/faithfulness request body for each condition
 * (Paper 4 §3.4): both conditions are judged against the same reference context.
 *  - Condition B: the full text of the chunks B retrieved (not the 140-char preview)
 *  - Condition A: the same retrieved chunks (full text) plus the Gold answer, so the
 *    baseline is not scored against an empty context.
 */
export function referenceChunks(entry) {
  return (entry?.retrievedB || [])
    .map(c => ({ text: c?.text || c?.preview || '' }))
    .filter(c => c.text);
}

export function buildFaithfulnessBody(condition, entry, goldAnswer) {
  const answer = entry?.[`cond${condition}`];
  const chunks = referenceChunks(entry);
  if (condition === 'A' && goldAnswer) chunks.push({ text: `คำตอบอ้างอิง (Gold): ${goldAnswer}` });
  return { answer, chunks };
}

/** A needs B's retrieved chunks as its reference, so score only once both answers exist. */
export const readyForFaithfulness = entry => Boolean(entry?.condA && entry?.condB);

/**
 * Retry an async call with linear backoff; stops at once if the signal aborts.
 * Used so a transient judge failure (e.g. C05) does not leave the score as null.
 */
export async function withRetry(fn, { retries = 2, delayMs = 1500, signal, sleep } = {}) {
  const wait = sleep || (ms => new Promise(r => setTimeout(r, ms)));
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (signal?.aborted) throw signal.reason ?? new Error('aborted');
    try {
      return await fn(attempt);
    } catch (err) {
      lastError = err;
      if (signal?.aborted || attempt === retries) break;
      await wait(delayMs * (attempt + 1));
    }
  }
  throw lastError;
}
