import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildRagContextBlock, toRetrievedPayload, sourceLabel } from './chat-prompt.js';

const routeSource = fs.readFileSync(new URL('../../app/api/chat/route.js', import.meta.url), 'utf8');
const longText = 'ปลาน้ำฝาย '.repeat(40);
const chunks = [
  { id: 'c1', source: 'stats', sourceDocId: 'overall', score: 0.876543, metadata: { type: 'overall' }, text: longText },
  { id: 'c2', source: 'fish_species', sourceDocId: 'x', score: NaN, metadata: {}, text: 'สั้น' },
];

test('retrieved payload carries the full chunk text alongside the 140-char preview', () => {
  const [a, b] = toRetrievedPayload(chunks);
  assert.equal(a.text, longText);
  assert.ok(a.text.length > 140);
  assert.equal(a.preview, longText.substring(0, 140));
  assert.equal(a.score, 0.8765);
  assert.equal(b.score, 0); // NaN guard
  assert.equal(b.text, 'สั้น');
  assert.deepEqual(toRetrievedPayload(undefined), []);
  assert.match(routeSource, /retrieved: toRetrievedPayload\(retrievedChunks\)/);
});

test('Condition B context block numbers chunks with source labels but no similarity score', () => {
  const block = buildRagContextBlock(chunks);
  assert.match(block, /\[1\] \(สรุปสถิติ\)\n/);
  assert.match(block, /\[2\] \(ฐานข้อมูลชนิดปลา\)\nสั้น/);
  assert.ok(block.includes(longText));
  assert.doesNotMatch(block, /score/i);
  assert.doesNotMatch(block, /0\.87/);
  assert.match(buildRagContextBlock([]), /ไม่พบเอกสารที่เกี่ยวข้อง/);
});

test('chat route no longer injects score into the prompt', () => {
  assert.doesNotMatch(routeSource, /score=\$\{/);
  assert.match(routeSource, /const contextBlock = buildRagContextBlock\(chunks\);/);
  assert.equal(sourceLabel('waterLevels'), 'ระดับน้ำ');
  assert.equal(sourceLabel('other'), 'other');
});
