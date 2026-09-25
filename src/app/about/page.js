import AboutClient from './AboutClient';
import { buildPageMetadata } from '@/lib/seo/site';

export const metadata = {
  ...buildPageMetadata({
    title: 'เกี่ยวกับโครงการ | ฐานข้อมูลปลาแม่น้ำโขง',
    description:
      'กรอบงานวิจัยโครงการการประยุกต์ใช้เทคโนโลยีสารสนเทศและ Big Data เพื่อการอนุรักษ์ ' +
      'และจัดการความหลากหลายทางชีวภาพของพันธุ์ปลาในแม่น้ำโขง กรณีศึกษาเชียงคานถึงปากชม จังหวัดเลย',
    path: '/about',
  }),
};

export default function AboutPage() {
  return <AboutClient />;
}
