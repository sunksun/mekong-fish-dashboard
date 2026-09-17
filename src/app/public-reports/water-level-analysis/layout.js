import { buildPageMetadata } from '@/lib/seo/site';

/**
 * หมายเหตุ: หน้านี้ยังอยู่หลัง ProtectedRoute (ต้องล็อกอินระดับ MEMBER ขึ้นไป)
 * Googlebot จึงยังเห็นแค่หน้าให้ล็อกอิน — metadata ชุดนี้จะมีผลต่ออันดับจริง
 * ก็ต่อเมื่อเปิดให้เข้าดูได้โดยไม่ต้องล็อกอิน แต่ตอนนี้ช่วยให้ลิงก์ที่แชร์
 * ใน LINE / Facebook / X แสดงชื่อและคำอธิบายที่ถูกต้องแล้ว
 */
export const metadata = buildPageMetadata({
  title: 'รายงานวิเคราะห์ระดับน้ำแม่น้ำโขง',
  description: 'ข้อมูลและการวิเคราะห์ระดับน้ำแม่น้ำโขง สถานีเชียงคาน จังหวัดเลย พร้อมการเปรียบเทียบรายปีและผลต่อการประมง',
  path: '/public-reports/water-level-analysis',
  keywords: ['ระดับน้ำแม่น้ำโขง', 'ระดับน้ำเชียงคาน', 'สถานีวัดน้ำแม่น้ำโขง', 'Mekong water level'],
});

export default function PublicReportLayout({ children }) {
  return children;
}
