import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  JUDGE_PROMPT, buildJudgePrompt, parseJudgeOutput, computeFaithfulnessScore, scoreFaithfulness,
} from './faithfulness.js';

const fakeModel = raw => ({ calls: [], async generateContent(prompt) { this.calls.push(prompt); return { response: Promise.resolve({ text: () => raw }) }; } });

test('abstention is flagged, not turned into a synthetic supported claim', () => {
  assert.doesNotMatch(JUDGE_PROMPT, /ถือว่ามี 1 claim ที่ supported=true/);
  assert.match(JUDGE_PROMPT, /"abstained": true/);
  const r = computeFaithfulnessScore({ abstained: true, claims: [{ text: 'ไม่พบข้อมูล', supported: true }] });
  assert.equal(r.abstained, true);
  assert.equal(r.groundedness, null);
  assert.equal(r.n_claims, 0);
  assert.equal(r.n_supported, 0);
});

test('nine abstentions no longer inflate the mean groundedness', () => {
  const scored = [
    ...Array.from({ length: 9 }, () => computeFaithfulnessScore({ abstained: true, claims: [] })),
    computeFaithfulnessScore({ claims: [{ supported: true }, { supported: false }] }),
  ];
  const numeric = scored.map(s => s.groundedness).filter(v => typeof v === 'number');
  assert.deepEqual(numeric, [0.5]);
  assert.equal(scored.filter(s => s.abstained).length, 9);
});

test('n_claims === 0 returns groundedness null (no division by zero, not 0 or 1)', () => {
  for (const parsed of [{ claims: [] }, {}, null, { claims: 'oops' }]) {
    const r = computeFaithfulnessScore(parsed);
    assert.equal(r.groundedness, null);
    assert.equal(r.n_claims, 0);
    assert.equal(r.abstained, false);
  }
});

test('ordinary answers are scored supported / total', () => {
  const r = computeFaithfulnessScore({ abstained: false, claims: [{ supported: true }, { supported: true }, { supported: false }] });
  assert.equal(r.groundedness, 2 / 3);
  assert.equal(r.n_claims, 3);
  assert.equal(r.n_supported, 2);
});

test('judge output parser tolerates prose around JSON and garbage', () => {
  assert.deepEqual(parseJudgeOutput('ok {"abstained":true,"claims":[]} done'), { abstained: true, claims: [] });
  assert.deepEqual(parseJudgeOutput('no json'), { claims: [] });
  assert.deepEqual(parseJudgeOutput('{bad json}'), { claims: [] });
});

test('prompt uses full chunk text and survives $-patterns in answers', () => {
  const p = buildJudgePrompt('ราคา $& 50 บาท', [{ text: 'ข้อความเต็ม', preview: 'ตัด' }, { preview: 'สำรอง' }]);
  assert.match(p, /\[1\] ข้อความเต็ม/);
  assert.match(p, /\[2\] สำรอง/);
  assert.ok(p.includes('ราคา $& 50 บาท'));
  assert.match(buildJudgePrompt('x', []), /\(ไม่มีบริบท\)/);
});

test('scoreFaithfulness end-to-end with an injected judge model', async () => {
  const abst = await scoreFaithfulness('ไม่พบข้อมูลในระบบ', [{ text: 'a' }], { model: fakeModel('{"abstained":true,"claims":[]}') });
  assert.equal(abst.abstained, true);
  assert.equal(abst.groundedness, null);
  const m = fakeModel('{"abstained":false,"claims":[{"text":"x","supported":true}]}');
  const ok = await scoreFaithfulness('ปลาบึกอยู่วงศ์ Pangasiidae', [{ text: 'บริบท' }], { model: m });
  assert.equal(ok.groundedness, 1);
  assert.match(m.calls[0], /\[1\] บริบท/);
  const empty = await scoreFaithfulness('   ', [], { model: fakeModel('{}') });
  assert.equal(empty.groundedness, null);
});
