import { buildPageMetadata } from '@/lib/seo/site';

/**
 * หมายเหตุ: หน้านี้ยังอยู่หลัง ProtectedRoute (ต้องล็อกอินระดับ MEMBER ขึ้นไป)
 * Googlebot จึงยังเห็นแค่หน้าให้ล็อกอิน — metadata ชุดนี้จะมีผลต่ออันดับจริง
 * ก็ต่อเมื่อเปิดให้เข้าดูได้โดยไม่ต้องล็อกอิน แต่ตอนนี้ช่วยให้ลิงก์ที่แชร์
 * ใน LINE / Facebook / X แสดงชื่อและคำอธิบายที่ถูกต้องแล้ว
 */
export const metadata = buildPageMetadata({
  title: 'รายงานแหล่งจับปลาในแม่น้ำโขง',
  description: 'ตำแหน่งและลักษณะแหล่งจับปลาสำคัญในแม่น้ำโขง ช่วงอำเภอเชียงคานถึงอำเภอปากชม จังหวัดเลย พร้อมข้อมูลเชิงพื้นที่',
  path: '/public-reports/spots',
  keywords: ['แหล่งจับปลาแม่น้ำโขง', 'จุดตกปลาแม่น้ำโขง', 'วังปลา', 'fishing spots Mekong'],
});

export default function PublicReportLayout({ children }) {
  return children;
}
