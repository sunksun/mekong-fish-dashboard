import { buildPageMetadata } from '@/lib/seo/site';

/**
 * หมายเหตุ: หน้านี้ยังอยู่หลัง ProtectedRoute (ต้องล็อกอินระดับ MEMBER ขึ้นไป)
 * Googlebot จึงยังเห็นแค่หน้าให้ล็อกอิน — metadata ชุดนี้จะมีผลต่ออันดับจริง
 * ก็ต่อเมื่อเปิดให้เข้าดูได้โดยไม่ต้องล็อกอิน แต่ตอนนี้ช่วยให้ลิงก์ที่แชร์
 * ใน LINE / Facebook / X แสดงชื่อและคำอธิบายที่ถูกต้องแล้ว
 */
export const metadata = buildPageMetadata({
  title: 'พยากรณ์แนวโน้มการจับปลาแม่น้ำโขง',
  description: 'การพยากรณ์แนวโน้มปริมาณการจับปลาและฤดูกาลจับปลาในแม่น้ำโขง ช่วงเชียงคาน–ปากชม จังหวัดเลย',
  path: '/public-reports/forecast',
  keywords: ['พยากรณ์การจับปลา', 'แนวโน้มประมง', 'ฤดูกาลจับปลาแม่น้ำโขง'],
});

export default function PublicReportLayout({ children }) {
  return children;
}
