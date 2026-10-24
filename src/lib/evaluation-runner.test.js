import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QUESTION_SET } from './evaluationQuestions.js';
import { createEvaluationRunner, isCompletePair, isScoredPair } from './evaluation-runner.js';
const q = { id: 'A01', question: 'ปลาบึกมีชื่อวิทยาศาสตร์ว่าอะไร' };
const ok = () => new Response(JSON.stringify({ success: true, answer: 'Pangasianodon gigas', context: { retrieved: [] } }));
function harness(fetcher) {
  let time = 0;
  const waits = [];
  return { waits, runner: createEvaluationRunner({ fetcher: (...args) => fetcher(time, ...args), now: () => time, sleep: async ms => { waits.push(ms); time += ms; } }) };
}
test('60 pairs respect the real rolling 10/min quota, including fast/cache hits', async () => {
  let times = [], calls = 0;
  const { runner } = harness(time => {
    times = times.filter(t => time - t < 60_000);
    assert.ok(times.length < 10, 'batch exceeded API quota');
    times.push(time); calls++;
    return ok();
  });
  const results = await runner.run(QUESTION_SET);
  assert.equal(calls, 120);
  assert.equal(Object.values(results).filter(isCompletePair).length, 60);
});
test('429 follows Retry-After and never counts the error as an answer', async () => {
  let calls = 0; const updates = [];
  const { runner, waits } = harness(() => ++calls === 1 ? new Response(JSON.stringify({ success: false, error: 'Too Many Requests' }), { status: 429, headers: { 'Retry-After': '60' } }) : ok());
  const results = await runner.run([q], { onUpdate: (_, entry) => updates.push(entry) });
  assert.ok(waits.includes(60_500));
  assert.ok(updates.filter(x => !x.condA).every(x => !isCompletePair(x)));
  assert.ok(isCompletePair(results.A01));
});
test('failed B preserves successful A and resume only requests B', async () => {
  let calls = 0;
  const { runner } = harness(() => ++calls === 1 ? ok() : new Response(JSON.stringify({ success: false, answer: 'fallback', error: 'failure' }), { status: 500 }));
  const initial = await runner.run([q]);
  assert.equal(initial.A01.condA, 'Pangasianodon gigas');
  assert.equal(initial.A01.condB, '');
  assert.equal(isCompletePair(initial.A01), false);
  const modes = [];
  const resumed = harness((_, url, options) => { modes.push(JSON.parse(options.body).mode); return ok(); });
  const results = await resumed.runner.run([q], { initial });
  assert.deepEqual(modes, ['rag']);
  assert.ok(isCompletePair(results.A01));
});
test('HTTP 200 failure payload and blank answers are not completed pairs', async () => {
  for (const payload of [{ success: false, answer: 'เกิดข้อผิดพลาด' }, { success: true, answer: '  ' }]) {
    const { runner } = harness(() => new Response(JSON.stringify(payload)));
    assert.equal(isCompletePair((await runner.run([q])).A01), false);
  }
  assert.equal(isCompletePair({ condA: 'เกิดข้อผิดพลาด', condB: 'text' }), false);
  assert.equal(isScoredPair(undefined), false);
  assert.equal(isScoredPair({ condA: 'a', condB: 'b', scoreA: undefined, scoreB: undefined }), false);
});
test('authentication failure stops batch without filling later questions', async () => {
  const { runner } = harness(() => new Response(JSON.stringify({ error: 'sign in' }), { status: 401 }));
  const updates = [];
  await assert.rejects(runner.run([q, { id: 'A02', question: 'next' }], { onUpdate: (id, value) => updates.push([id, value]) }), /sign in/);
  assert.ok(updates.every(([id]) => id === q.id));
});
test('changed question invalidates old answers and cancellation stops queue', async () => {
  let calls = 0;
  const { runner } = harness(() => { calls++; return ok(); });
  await runner.run([q], { initial: { A01: { question: 'old', condA: 'old', condB: 'old' } } });
  assert.equal(calls, 2);
  const controller = new AbortController(); controller.abort();
  await assert.rejects(runner.run([q], { signal: controller.signal }));
  assert.equal(calls, 2);
});
