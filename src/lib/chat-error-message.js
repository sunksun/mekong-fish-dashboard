/**
 * Turn a failed /api/chat response into something a Thai-speaking visitor can act on.
 *
 * The API answers with English strings meant for logs and developers —
 * "Too Many Requests", "Missing or invalid Authorization header" — and the chat
 * UI used to print whichever one came back verbatim, so a user who asked one
 * question too fast saw the words "Too Many Requests" inside the chat bubble.
 *
 * Pure on purpose: no React, no fetch, so the mapping is unit-tested directly.
 */

export const GENERIC_CHAT_ERROR = 'ขออภัยครับ เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง';
export const SIGN_IN_REQUIRED = 'ต้องเข้าสู่ระบบก่อนถามคำถามนะครับ 🔑';
export const OFFLINE_CHAT_ERROR = 'ขออภัยครับ ไม่สามารถเชื่อมต่อกับระบบ AI ได้ กรุณาลองใหม่อีกครั้ง';

/**
 * @param {number} status  HTTP status ของ response
 * @param {object|null} data  body ที่ parse แล้ว (อาจเป็น null ถ้า parse ไม่ได้)
 * @returns {string} ข้อความภาษาไทยที่พร้อมแสดงในกล่องแชต
 */
export function chatErrorMessage(status, data) {
  // 200 พร้อม answer ภาษาไทย — เช่นตอนยังไม่ได้ตั้ง GEMINI_API_KEY
  if (data?.answer) return data.answer;

  if (status === 401) {
    return 'เซสชันหมดอายุหรือยังไม่ได้เข้าสู่ระบบครับ กรุณาเข้าสู่ระบบแล้วถามใหม่อีกครั้ง 🔑';
  }
  if (status === 429) {
    const wait = Number(data?.retryAfter);
    const when = Number.isFinite(wait) && wait > 0 ? `อีก ${wait} วินาที` : 'สักครู่';
    return `ถามถี่เกินไปแล้วครับ 🐟 รบกวนรอ${when}แล้วถามใหม่นะครับ`;
  }
  if (status === 400) return 'กรุณาพิมพ์คำถามก่อนส่งนะครับ 🐟';
  if (status === 403) return 'บัญชีของคุณยังไม่มีสิทธิ์ใช้งานช่องถาม-ตอบนี้ครับ';
  if (status >= 500) return 'ระบบ AI ขัดข้องชั่วคราวครับ 🌊 กรุณาลองใหม่อีกครั้งในอีกสักครู่';

  return GENERIC_CHAT_ERROR;
}
