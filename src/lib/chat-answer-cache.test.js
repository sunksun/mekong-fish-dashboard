import test from 'node:test';
import assert from 'node:assert/strict';
import { buildChatCacheKey, getCachedChatAnswer, setCachedChatAnswer } from './chat-answer-cache.js';

test('buildChatCacheKey normalizes whitespace and case, and separates by mode', () => {
  assert.equal(
    buildChatCacheKey('  แม่น้ำโขงมีปลากี่ชนิด  ', 'rag'),
    buildChatCacheKey('แม่น้ำโขงมีปลากี่ชนิด', 'rag'),
  );
  assert.notEqual(
    buildChatCacheKey('แม่น้ำโขงมีปลากี่ชนิด', 'rag'),
    buildChatCacheKey('แม่น้ำโขงมีปลากี่ชนิด', 'no-rag'),
  );
});

test('a value set can be read back before it expires', () => {
  const key = buildChatCacheKey('ทดสอบ cache ' + Math.random(), 'rag');
  assert.equal(getCachedChatAnswer(key), null);
  setCachedChatAnswer(key, { success: true, answer: 'คำตอบทดสอบ' });
  assert.deepEqual(getCachedChatAnswer(key), { success: true, answer: 'คำตอบทดสอบ' });
});

test('an unset key returns null', () => {
  assert.equal(getCachedChatAnswer(buildChatCacheKey('ไม่เคยถามคำถามนี้ ' + Math.random(), 'rag')), null);
});

test('setting the same key twice overwrites the cached value', () => {
  const key = buildChatCacheKey('คำถามซ้ำ ' + Math.random(), 'rag');
  setCachedChatAnswer(key, { success: true, answer: 'คำตอบเก่า' });
  setCachedChatAnswer(key, { success: true, answer: 'คำตอบใหม่' });
  assert.deepEqual(getCachedChatAnswer(key), { success: true, answer: 'คำตอบใหม่' });
});
