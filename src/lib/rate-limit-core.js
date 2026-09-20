/**
 * Rate limiting core — in-memory sliding window, ไม่มี dependency กับ Next.js
 *
 * แยกออกมาจาก ./rate-limit.js เพื่อให้ unit-test ได้ตรง ๆ ด้วย `node --test`
 * (ไฟล์เดิม import NextResponse จาก 'next/server' ซึ่ง node เปล่า resolve ไม่ได้)
 * — ตรงกับที่ auth-policy.js ทำไว้แล้วสำหรับ logic ของ authorization
 *
 * โค้ดฝั่ง app ควร import จาก './rate-limit.js' ต่อไปตามเดิม
 */

// bucket : { ip -> timestamps[] } — เก็บใน memory ของ process นั้นๆ
// หลาย instances/serverless cold start จะได้ counter ใหม่ (ยอมรับได้สำหรับ MVP)
const buckets = new Map();

/**
 * ดึง IP ของ requester จาก headers ที่ proxy/CDN เซ็ตให้
 *
 * ⚠️ X-Forwarded-For เป็น header ที่ client ปลอมได้ ค่าที่อยู่ "ซ้ายสุด" คือค่าที่
 * client ส่งมาเอง proxy จะ append IP จริงต่อท้าย ดังนั้นการหยิบตัวแรกแปลว่า
 * ผู้โจมตีเปลี่ยน header ไปเรื่อย ๆ ก็ได้ bucket ใหม่ทุกครั้ง = เลี่ยง rate limit ได้
 *
 * ตัวที่เชื่อถือได้คือตัวที่ proxy ของเราเป็นคน append นับจากขวามาซ้ายตามจำนวน
 * proxy ที่อยู่หน้าเรา — ซึ่งขึ้นกับ deployment จึงตั้งผ่าน env `TRUSTED_PROXY_HOPS`
 *
 *   0 (default) = หยิบตัวซ้ายสุด (พฤติกรรมเดิม — ปลอมได้ ใช้เป็น guard หยาบ ๆ)
 *   1           = Cloud Run / Firebase App Hosting ที่ XFF เป็น `<client>, <lb>`
 *
 * ก่อนตั้งเป็น 1 ให้ log ค่า XFF จริงบน production ดูก่อนว่ามีกี่ hop — ถ้าตั้งเกิน
 * จริง ทุกคนจะไปกองอยู่ bucket เดียวกัน (IP ของ proxy) แล้วโดน 429 กันหมด
 *
 * โควตาที่กันการปลอมได้จริงคือโควตาราย uid ดู rateLimitKey() ด้านล่าง
 */
function getClientIp(request) {
  const hops = Math.max(0, Number(process.env.TRUSTED_PROXY_HOPS) || 0);
  const xff = request.headers.get('x-forwarded-for');
  if (xff) {
    const parts = xff.split(',').map(p => p.trim()).filter(Boolean);
    if (parts.length > 0) {
      const idx = Math.max(0, parts.length - 1 - hops);
      return parts[idx];
    }
  }
  return request.headers.get('x-real-ip')
    || request.headers.get('cf-connecting-ip')
    || 'unknown';
}

/**
 * ล้าง bucket ที่หมดอายุแล้วออกจาก Map
 *
 * buckets เป็น Map ที่ key เกิดใหม่ได้เรื่อย ๆ (ทุก IP, ทุก uid) และเดิมจะถูกตัด
 * เฉพาะตอนที่ key นั้นถูกเรียกซ้ำ — key ที่มาครั้งเดียวแล้วหายไปจึงค้างถาวร
 * กวาดแบบ amortized ทุก ๆ SWEEP_EVERY_MS พอสำหรับ single-process MVP
 */
let lastSweepAt = 0;
const SWEEP_EVERY_MS = 60_000;

function sweepExpired(now, windowMs) {
  if (now - lastSweepAt < SWEEP_EVERY_MS) return;
  lastSweepAt = now;
  for (const [key, timestamps] of buckets) {
    const live = timestamps.filter(t => now - t < windowMs);
    if (live.length === 0) buckets.delete(key);
    else if (live.length !== timestamps.length) buckets.set(key, live);
  }
}

/**
 * ตรวจว่า request นี้ยังอยู่ในโควตาไหม
 *
 * @param {Request} request
 * @param {object} opts
 * @param {number} opts.max         จำนวน request สูงสุดในช่วง windowMs (default 60)
 * @param {number} opts.windowMs    ช่วงเวลาเป็น ms (default 60000 = 1 นาที)
 * @param {string} [opts.key]       key เพิ่มเติม เช่น route name ทำให้แยก quota per endpoint
 * @returns {{ limited: boolean, retryAfter: number, remaining: number, resetAt: number }}
 */
export function rateLimit(request, opts = {}) {
  return rateLimitKey(getClientIp(request), opts);
}

/**
 * เหมือน rateLimit() แต่ระบุ identifier เองแทนการอ่าน IP จาก request
 *
 * ใช้สำหรับโควตาที่ผูกกับ "ตัวตน" ไม่ใช่ที่มาของ request เช่น uid ของผู้ใช้ที่
 * ล็อกอินแล้ว — identifier แบบนั้นมาจาก Firebase ID token ที่ผ่านการ verify
 * ฝั่ง server จึงปลอมไม่ได้ ต่างจาก IP ที่อ่านจาก header (ดู getClientIp)
 *
 * @param {string} identifier  ตัวระบุ bucket เช่น uid
 * @param {object} opts        เหมือน rateLimit()
 */
export function rateLimitKey(identifier, opts = {}) {
  const max = opts.max ?? 60;
  const windowMs = opts.windowMs ?? 60_000;
  const id = identifier || 'unknown';
  const bucketKey = opts.key ? `${opts.key}::${id}` : id;

  const now = Date.now();
  sweepExpired(now, windowMs);
  const arr = (buckets.get(bucketKey) || []).filter(t => now - t < windowMs);

  if (arr.length >= max) {
    const oldest = arr[0];
    const retryAfter = Math.ceil((windowMs - (now - oldest)) / 1000);
    return {
      limited: true,
      retryAfter,
      remaining: 0,
      resetAt: oldest + windowMs,
    };
  }

  arr.push(now);
  buckets.set(bucketKey, arr);

  return {
    limited: false,
    retryAfter: 0,
    remaining: max - arr.length,
    resetAt: now + windowMs,
  };
}

/**
 * Preset สำหรับ endpoint ประเภทต่างๆ
 */
export const RATE_LIMITS = {
  // Public endpoints — โดนโดยไม่ต้อง login
  PUBLIC: { max: 60, windowMs: 60_000 },       // 60/นาที
  // Authenticated endpoints — user ปกติ
  AUTHENTICATED: { max: 120, windowMs: 60_000 }, // 120/นาที
  // Expensive endpoints (Gemini/scraping)
  EXPENSIVE: { max: 10, windowMs: 60_000 },    // 10/นาที
  // Admin utilities
  ADMIN: { max: 30, windowMs: 60_000 },        // 30/นาที
};
