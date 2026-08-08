/** @type {import('next').NextConfig} */
const nextConfig = {
  // NOTE: อย่าตั้ง output: 'standalone' สำหรับ Firebase App Hosting
  // App Hosting ใช้ @apphosting/adapter-nextjs ที่ build แบบ default แล้ว serve
  // public/ + .next/static ให้เอง การตั้ง standalone จะทำให้ Next ไม่ copy
  // public/ เข้า output → /icons/*.svg (โลโก้ + หมุดแผนที่) 404 บน prod
  // (adapter ไม่ต้องการ standalone — ยืนยันจาก overrides.ts ของ adapter)
};

export default nextConfig;
