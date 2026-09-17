import NewsListClient from './NewsListClient';
import JsonLd from '@/components/seo/JsonLd';
import { getNewsArticles } from '@/lib/seo/content';
import { buildPageMetadata } from '@/lib/seo/site';
import { breadcrumbSchema, itemListSchema } from '@/lib/seo/schema';

export const revalidate = 900;

const TITLE = 'ข่าวสารและบทความแม่น้ำโขง';
const DESCRIPTION =
  'ข่าวสารและบทความล่าสุดเกี่ยวกับปลา ระดับน้ำ คุณภาพน้ำ และระบบนิเวศแม่น้ำโขง จังหวัดเลย';

export const metadata = buildPageMetadata({
  title: TITLE,
  description: DESCRIPTION,
  path: '/news-list',
  keywords: ['ข่าวแม่น้ำโขง', 'ข่าวปลาแม่น้ำโขง', 'ระบบนิเวศแม่น้ำโขง', 'ข่าวจังหวัดเลย'],
});

export default async function NewsListPage() {
  const articles = await getNewsArticles();

  return (
    <>
      <JsonLd
        data={[
          itemListSchema({
            name: TITLE,
            description: DESCRIPTION,
            path: '/news-list',
            items: articles,
            itemPath: (a) => `/news/${a.id}`,
          }),
          breadcrumbSchema([
            { name: 'หน้าแรก', path: '/' },
            { name: TITLE, path: '/news-list' },
          ]),
        ]}
      />
      <NewsListClient initialItems={articles} />
    </>
  );
}
