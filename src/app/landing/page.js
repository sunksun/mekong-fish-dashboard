import LandingClient from './LandingClient';
import { buildPageMetadata, DEFAULT_TITLE, DEFAULT_DESCRIPTION, DEFAULT_KEYWORDS } from '@/lib/seo/site';

/**
 * /landing ให้เนื้อหาเดียวกับหน้าแรก แต่ตั้ง canonical ชี้ไปที่ "/"
 * เพื่อไม่ให้ Google มองว่าเป็นเนื้อหาซ้ำแล้วแบ่งคะแนนกันเอง
 */
export const metadata = {
  ...buildPageMetadata({
    title: DEFAULT_TITLE,
    description: DEFAULT_DESCRIPTION,
    path: '/',
    keywords: DEFAULT_KEYWORDS,
  }),
};

export default function LandingPage() {
  return <LandingClient />;
}
