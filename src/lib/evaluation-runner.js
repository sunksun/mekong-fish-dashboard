// One queue for batch and individual requests. Keep below chat's 10/min quota.
export const EVALUATION_REQUEST_GAP_MS = 6500;
export const isAnswer = value => typeof value === 'string' && value.trim().length > 0 && value !== 'เกิดข้อผิดพลาด';
export const isCompletePair = value => isAnswer(value?.condA) && isAnswer(value?.condB);
export const isScoredPair = value => isCompletePair(value) && [0, 1, 2].includes(value?.scoreA) && [0, 1, 2].includes(value?.scoreB);

export function abortableDelay(ms, signal) {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const aborted = () => { clearTimeout(timer); reject(signal.reason); };
    const timer = setTimeout(() => { signal?.removeEventListener('abort', aborted); resolve(); }, ms);
    signal?.addEventListener('abort', aborted, { once: true });
  });
}

function retryDelay(response, data, now) {
  const header = response.headers?.get('Retry-After');
  const seconds = header && Number.isFinite(Number(header)) ? Number(header) : data?.retryAfter;
  if (Number.isFinite(Number(seconds)) && seconds != null) return Math.max(1000, Number(seconds) * 1000 + 500);
  const date = Date.parse(header);
  return Number.isFinite(date) ? Math.max(1000, date - now + 500) : 60_500;
}

export function createEvaluationRunner({ fetcher, now = Date.now, sleep = abortableDelay, gapMs = EVALUATION_REQUEST_GAP_MS }) {
  let nextRequestAt = 0;
  let busy = false;

  async function request(question, mode, signal, onWait) {
    for (let attempt = 1; attempt <= 5; attempt++) {
      signal?.throwIfAborted();
      const delay = Math.max(0, nextRequestAt - now());
      if (delay) { onWait?.(delay); await sleep(delay, signal); }
      signal?.throwIfAborted();
      nextRequestAt = now() + gapMs;
      let response, data;
      try {
        // A hung connection must not keep a batch locked indefinitely.
        const timeout = AbortSignal.timeout(90_000);
        response = await fetcher('/api/chat', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: question, mode }),
          signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        });
        data = await response.json();
      } catch (error) {
        if (signal?.aborted) throw error;
        if (error.code === 'NOT_SIGNED_IN') { error.fatal = true; throw error; }
        if (attempt === 5) throw new Error('เชื่อมต่อระบบไม่สำเร็จ กรุณาลองใหม่', { cause: error });
        nextRequestAt = Math.max(nextRequestAt, now() + attempt * 2000);
        continue;
      }
      if (response.ok && data?.success === true && isAnswer(data.answer)) return { ...data, attempts: attempt, receivedAt: new Date(now()).toISOString() };
      const error = new Error(data?.error || `ระบบตอบข้อผิดพลาด HTTP ${response.status}`);
      error.status = response.status;
      error.fatal = response.status === 401 || response.status === 403;
      if (error.fatal) throw error;
      if (attempt < 5 && (response.status === 429 || response.status >= 500)) {
        nextRequestAt = Math.max(nextRequestAt, now() + (response.status === 429 ? retryDelay(response, data, now()) : attempt * 2000));
        continue;
      }
      throw error;
    }
  }

  return {
    async run(questions, { initial = {}, onUpdate, onProgress, signal } = {}) {
      if (busy) throw new Error('มีการส่งคำถามอยู่แล้ว');
      busy = true;
      const results = { ...initial };
      try {
        for (const q of questions) {
          signal?.throwIfAborted();
          // Only reuse answers for the exact same question text.
          let entry = results[q.id]?.question === q.question ? { ...results[q.id] } : { question: q.question, condA: '', condB: '', scoreA: null, scoreB: null };
          const update = patch => {
            entry = { ...entry, ...patch };
            results[q.id] = entry;
            onUpdate?.(q.id, { ...entry });
          };
          for (const [condition, mode] of [['A', 'no-rag'], ['B', 'rag']]) {
            if (isAnswer(entry[`cond${condition}`])) continue;
            update({ loading: true, activeCondition: condition, error: null });
            try {
              onProgress?.({ id: q.id, condition, state: 'sending' });
              const data = await request(q.question, mode, signal, ms => onProgress?.({ id: q.id, condition, state: 'waiting', waitMs: ms }));
              const patch = {
                [`cond${condition}`]: data.answer, [`timing${condition}`]: data.context?.timing || null,
                [`response${condition}`]: data, [`score${condition}`]: null, [`faith${condition}`]: null,
              };
              if (condition === 'B') patch.retrievedB = data.context?.retrieved || [];
              update(patch);
            } catch (error) {
              update({ loading: false, error: `${condition}: ${error.message}` });
              if (signal?.aborted || error.fatal) throw error;
              // Stop at the failed condition. Next run resumes missing answers only.
              return results;
            }
          }
          update({ loading: false, activeCondition: null, error: null });
          onProgress?.({ id: q.id, state: 'complete' });
        }
        return results;
      } finally {
        busy = false;
      }
    },
  };
}
