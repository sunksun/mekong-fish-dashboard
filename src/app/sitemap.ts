import type { MetadataRoute } from 'next';
import { SITE_URL } from '@/lib/seo/site';
import { getSitemapEntries } from '@/lib/seo/content';

// สร้างใหม่ทุกชั่วโมง เพื่อให้บทความ/ข่าว/ภูมิปัญญาที่เพิ่งเพิ่มเข้า sitemap เอง
export const revalidate = 3600;

/**
 * ใส่เฉพาะ URL ที่ "เปิดสาธารณะจริง" เท่านั้น
 *
 * ของเดิมมี /fish-species, /fish-species/caught, /knowledge/articles,
 * /knowledge/wisdom และ /news ซึ่งทั้งหมดอยู่ใน route group (dashboard)
 * ที่ต้องล็อกอิน — Googlebot จะเจอแต่หน้าให้ล็อกอินแล้วนับเป็น soft 404
 * เสีย crawl budget และทำให้ sitemap ดูไม่น่าเชื่อถือ
 *
 * URL สาธารณะจริงคือ /articles-list, /wisdom-list, /news-list
 * และหน้ารายละเอียด /articles/[id], /wisdom/[id], /news/[id]
 */
const STATIC_ROUTES: Array<{
  path: string;
  changeFrequency: 'daily' | 'weekly' | 'monthly';
  priority: number;
}> = [
  { path: '/', changeFrequency: 'daily', priority: 1.0 },
  { path: '/articles-list', changeFrequency: 'weekly', priority: 0.8 },
  { path: '/wisdom-list', changeFrequency: 'weekly', priority: 0.8 },
  { path: '/news-list', changeFrequency: 'daily', priority: 0.8 },
];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();

  const [articles, news, wisdom] = await Promise.all([
    getSitemapEntries('knowledgeArticles'),
    getSitemapEntries('newsArticles', ['updatedAt', 'publishedAt', 'createdAt']),
    getSitemapEntries('fishingWisdom'),
  ]);

  const staticEntries: MetadataRoute.Sitemap = STATIC_ROUTES.map((r) => ({
    url: `${SITE_URL}${r.path === '/' ? '' : r.path}`,
    lastModified: now,
    changeFrequency: r.changeFrequency,
    priority: r.priority,
  }));

  const withPrefix = (
    prefix: string,
    entries: Array<{ id: string; lastModified: Date }>
  ): MetadataRoute.Sitemap =>
    entries.map((e) => ({
      url: `${SITE_URL}${prefix}/${e.id}`,
      lastModified: e.lastModified,
      changeFrequency: 'monthly' as const,
      priority: 0.7,
    }));

  return [
    ...staticEntries,
    ...withPrefix('/articles', articles),
    ...withPrefix('/wisdom', wisdom),
    ...withPrefix('/news', news),
  ];
}
