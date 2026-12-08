import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildFaithfulnessBody, referenceChunks, readyForFaithfulness, withRetry } from './faithfulness-request.js';

const pageSource = fs.readFileSync(new URL('../../app/(dashboard)/research/evaluation/page.js', import.meta.url), 'utf8');
const full = 'ข้อความเต็มของ chunk '.repeat(20);
const entry = {
  condA: 'คำตอบ A', condB: 'คำตอบ B',
  retrievedB: [{ id: '1', text: full, preview: full.slice(0, 140) }, { id: '2', preview: 'มีแต่ preview' }, { id: '3' }],
};

test('Condition B is judged against full chunk text, not the 140-char preview', () => {
  const body = buildFaithfulnessBody('B', entry, 'Gold');
  assert.equal(body.answer, 'คำตอบ B');
  assert.deepEqual(body.chunks, [{ text: full }, { text: 'มีแต่ preview' }]);
  assert.ok(body.chunks[0].text.length > 140);
  assert.ok(!body.chunks.some(c => c.text.includes('Gold')));
});

test('Condition A is judged against B\'s retrieved full text plus the Gold answer', () => {
  const body = buildFaithfulnessBody('A', entry, 'เฉลย 7,463 ตัว');
  assert.equal(body.answer, 'คำตอบ A');
  assert.deepEqual(body.chunks, [{ text: full }, { text: 'มีแต่ preview' }, { text: 'คำตอบอ้างอิง (Gold): เฉลย 7,463 ตัว' }]);
  assert.deepEqual(buildFaithfulnessBody('A', { condA: 'x' }, '').chunks, []);
  assert.deepEqual(referenceChunks(undefined), []);
});

test('faithfulness waits for the complete pair', () => {
  assert.equal(readyForFaithfulness(entry), true);
  assert.equal(readyForFaithfulness({ condA: 'x' }), false);
  assert.equal(readyForFaithfulness(undefined), false);
});

test('withRetry recovers from transient judge failures (e.g. C05 left as null)', async () => {
  let calls = 0;
  const waits = [];
  const out = await withRetry(async () => { calls++; if (calls < 3) throw new Error('503'); return { success: true }; },
    { retries: 2, delayMs: 10, sleep: async ms => waits.push(ms) });
  assert.deepEqual(out, { success: true });
  assert.equal(calls, 3);
  assert.deepEqual(waits, [10, 20]);
});

test('withRetry gives up after the retry budget and stops when aborted', async () => {
  let calls = 0;
  await assert.rejects(withRetry(async () => { calls++; throw new Error('down'); }, { retries: 1, sleep: async () => {} }), /down/);
  assert.equal(calls, 2);
  const ac = new AbortController();
  let n = 0;
  await assert.rejects(withRetry(async () => { n++; ac.abort(new Error('stop')); throw new Error('x'); }, { retries: 3, signal: ac.signal, sleep: async () => {} }));
  assert.equal(n, 1);
});

test('evaluation page uses full-text bodies, retry and awaits scoring before finishing a run', () => {
  assert.match(pageSource, /buildFaithfulnessBody\(condition, entry, GOLD_BY_ID\[id\]\)/);
  assert.match(pageSource, /withRetry\(/);
  assert.match(pageSource, /await Promise\.allSettled\(pendingScores\)/);
  assert.doesNotMatch(pageSource, /c\.preview \|\| c\.text/);
  assert.match(pageSource, /condB_abstained/);
});
