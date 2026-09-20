import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GENERIC_CHAT_ERROR,
  chatErrorMessage,
} from './chat-error-message.js';

const isThai = (s) => /[฀-๿]/.test(s);
const hasLatinWords = (s) => /[A-Za-z]{3,}/.test(s);

// Regression: the UI rendered `data.error` straight into the chat bubble, so a
// rate-limited user was shown the literal string "Too Many Requests".
test('English API error strings never reach the user', () => {
  const cases = [
    [401, { success: false, error: 'Missing or invalid Authorization header' }],
    [429, { success: false, error: 'Too Many Requests', retryAfter: 42 }],
    [400, { success: false, error: 'Bad Request' }],
    [403, { success: false, error: 'Insufficient permissions' }],
    [500, { success: false, error: 'Internal Server Error' }],
  ];
  for (const [status, body] of cases) {
    const msg = chatErrorMessage(status, body);
    assert.equal(isThai(msg), true, `${status} should be Thai: ${msg}`);
    assert.equal(hasLatinWords(msg), false, `${status} leaked English: ${msg}`);
  }
});

test('429 tells the user how long to wait when the API says so', () => {
  assert.match(chatErrorMessage(429, { retryAfter: 42 }), /42 วินาที/);
});

test('429 stays readable when retryAfter is missing or nonsense', () => {
  for (const body of [{}, { retryAfter: 'soon' }, { retryAfter: 0 }, { retryAfter: -5 }]) {
    const msg = chatErrorMessage(429, body);
    assert.match(msg, /สักครู่/);
    assert.equal(msg.includes('NaN'), false);
  }
});

test('a Thai answer from the API wins over the status mapping', () => {
  const body = { success: false, answer: 'ขออภัยครับ ระบบ AI ยังไม่ได้ตั้งค่า API Key' };
  assert.equal(chatErrorMessage(200, body), body.answer);
  assert.equal(chatErrorMessage(500, body), body.answer);
});

test('an unparseable body still produces a usable message', () => {
  assert.equal(chatErrorMessage(418, null), GENERIC_CHAT_ERROR);
  assert.equal(chatErrorMessage(0, undefined), GENERIC_CHAT_ERROR);
});
