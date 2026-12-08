import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QUESTION_SET, EVALUATION_REFERENCE } from './evaluationQuestions.js';

test('A15 Gold answers the IOC round-2 wording (what Cyprinidae look like), not the old comparison', () => {
  const q = QUESTION_SET.find(x => x.id === 'A15');
  assert.equal(q.question, 'ปลาในวงศ์ Cyprinidae ที่พบในแม่น้ำโขงตอนบนมีลักษณะอย่างไร');
  const gold = EVALUATION_REFERENCE.gold.A15;
  assert.match(gold.answer, /82 รายการ/);
  assert.match(gold.answer, /ไม่มีฟิลด์ habitat หรือ description/);
  assert.match(gold.answer, /มีลักษณะอย่างไร/);
  assert.doesNotMatch(gold.answer, /เปรียบเทียบลักษณะร่วมและความแตกต่าง/);
  assert.equal(gold.requiredFacts.length, 2);
  for (const f of gold.requiredFacts) assert.doesNotMatch(f, /เปรียบเทียบ|ลักษณะร่วม/);
  assert.deepEqual(gold.scoring.requiredFacts, gold.requiredFacts);
  assert.match(gold.scoring.acceptance, /82 รายการ/);
  assert.equal(gold.answerability, 'evidence-limited');
  assert.equal(q.goldAnswer, gold.answer);
  assert.equal(EVALUATION_REFERENCE.version, 'gold-2026-11-26-v2');
  assert.equal(q.goldVersion, 'gold-2026-11-26-v2');
});
