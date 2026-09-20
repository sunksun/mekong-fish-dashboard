/**
 * Rate limiting middleware — in-memory sliding window
 *
 * ใช้ใน dev / small production ได้เลย ไม่ต้องพึ่ง Redis
 * สำหรับ production scale ใหญ่ควรอัปเกรดเป็น Upstash Redis
 *
 * การใช้งาน:
 *   import { rateLimit, tooManyRequests } from '@/lib/rate-limit';
 *
 *   export async function GET(request) {
 *     const rl = rateLimit(request, { max: 60, windowMs: 60_000 });
 *     if (rl.limited) return tooManyRequests(rl);
 *     // ... logic ปกติ
 *   }
 *
 * logic ทั้งหมดอยู่ใน ./rate-limit-core.js (ไม่มี dependency กับ Next) ไฟล์นี้
 * เหลือแค่ตัวที่ต้องใช้ NextResponse จริง ๆ
 */

import { NextResponse } from 'next/server';

export { rateLimit, rateLimitKey, RATE_LIMITS } from './rate-limit-core.js';

/**
 * response แบบมาตรฐานเมื่อเกิน rate limit
 */
export function tooManyRequests(rlResult) {
  return NextResponse.json(
    {
      success: false,
      error: 'Too Many Requests',
      retryAfter: rlResult.retryAfter,
    },
    {
      status: 429,
      headers: {
        'Retry-After': String(rlResult.retryAfter),
        'X-RateLimit-Limit': '0',
        'X-RateLimit-Remaining': '0',
        'X-RateLimit-Reset': String(Math.floor(rlResult.resetAt / 1000)),
      },
    }
  );
}
