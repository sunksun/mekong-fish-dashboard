import { buildPageMetadata } from '@/lib/seo/site';

/**
 * หมายเหตุ: หน้านี้ยังอยู่หลัง ProtectedRoute (ต้องล็อกอินระดับ MEMBER ขึ้นไป)
 * Googlebot จึงยังเห็นแค่หน้าให้ล็อกอิน — metadata ชุดนี้จะมีผลต่ออันดับจริง
 * ก็ต่อเมื่อเปิดให้เข้าดูได้โดยไม่ต้องล็อกอิน แต่ตอนนี้ช่วยให้ลิงก์ที่แชร์
 * ใน LINE / Facebook / X แสดงชื่อและคำอธิบายที่ถูกต้องแล้ว
 */
export const metadata = buildPageMetadata({
  title: 'รายงานวิเคราะห์คุณภาพน้ำแม่น้ำโขง',
  description: 'ผลตรวจวัดคุณภาพน้ำแม่น้ำโขง ทั้งค่า pH ออกซิเจนละลายน้ำ อุณหภูมิ และความขุ่น ช่วงเชียงคาน–ปากชม จังหวัดเลย',
  path: '/public-reports/water-quality-analysis',
  keywords: ['คุณภาพน้ำแม่น้ำโขง', 'ค่า DO', 'pH แม่น้ำโขง', 'water quality Mekong'],
});

export default function PublicReportLayout({ children }) {
  return children;
}
