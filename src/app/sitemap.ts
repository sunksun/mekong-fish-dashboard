import type { MetadataRoute } from 'next';
import { SITE_URL } from '@/lib/seo/site';

/**
 * ขอบเขต SEO รอบนี้คือ "หน้าแรก" เท่านั้น sitemap จึงมี URL เดียว
 *
 * ของเดิมมี /fish-species, /fish-species/caught, /knowledge/articles,
 * /knowledge/wisdom และ /news ซึ่งทั้งหมดอยู่ใน route group (dashboard)
 * ที่ต้องล็อกอิน — Googlebot เจอแต่หน้าให้ล็อกอินแล้วนับเป็น soft 404
 * ทำให้ sitemap เสียความน่าเชื่อถือ จึงตัดออกทั้งหมด
 *
 * เมื่อไหร่ที่พร้อมทำ SEO หน้าบทความ/ภูมิปัญญา/ข่าว ให้เพิ่ม
 * /articles-list, /wisdom-list, /news-list และหน้ารายละเอียดเข้ามาที่นี่
 * (หน้าเหล่านั้นยังดึงข้อมูลฝั่ง client อยู่ ต้องย้ายมาเรนเดอร์ฝั่งเซิร์ฟเวอร์ก่อน
 * ไม่งั้น Googlebot จะได้ HTML ที่ไม่มีเนื้อหา)
 */
export default function sitemap(): MetadataRoute.Sitemap {
  return [
    {
      url: SITE_URL,
      lastModified: new Date(),
      changeFrequency: 'daily',
      priority: 1.0,
    },
  ];
}
