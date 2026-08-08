/** @type {import('next').NextConfig} */
const nextConfig = {
  // output: 'standalone' สร้าง self-contained server (.next/standalone/server.js)
  // ที่ App Hosting นำไปรัน
  // สำคัญ: standalone mode จงใจ "ไม่" copy public/ และ .next/static เข้า output
  // (Next.js docs — คาดหวังให้ CDN จัดการ) เราจึงต้อง copy เองใน build script
  // ของ package.json ("next build && cp -r public .next/standalone/public && ...")
  // ไม่งั้น /icons/*.svg (โลโก้ + หมุดแผนที่), robots.txt ฯลฯ จะ 404 บน prod
  output: 'standalone',
};

export default nextConfig;
