import { buildPageMetadata } from '@/lib/seo/site';

/**
 * หมายเหตุ: หน้านี้ยังอยู่หลัง ProtectedRoute (ต้องล็อกอินระดับ MEMBER ขึ้นไป)
 * Googlebot จึงยังเห็นแค่หน้าให้ล็อกอิน — metadata ชุดนี้จะมีผลต่ออันดับจริง
 * ก็ต่อเมื่อเปิดให้เข้าดูได้โดยไม่ต้องล็อกอิน แต่ตอนนี้ช่วยให้ลิงก์ที่แชร์
 * ใน LINE / Facebook / X แสดงชื่อและคำอธิบายที่ถูกต้องแล้ว
 */
export const metadata = buildPageMetadata({
  title: 'แนวโน้มการจับปลาและชนิดปลาแม่น้ำโขง',
  description: 'แนวโน้มรายเดือนและรายปีของปริมาณการจับปลา ชนิดปลาเด่น และขนาดปลาในแม่น้ำโขง จังหวัดเลย',
  path: '/public-reports/trends',
  keywords: ['แนวโน้มการจับปลา', 'สถิติประมงแม่น้ำโขง', 'ชนิดปลาเด่น'],
});

export default function PublicReportLayout({ children }) {
  return children;
}
