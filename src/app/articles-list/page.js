import ArticlesListClient from './ArticlesListClient';
import JsonLd from '@/components/seo/JsonLd';
import { getArticles } from '@/lib/seo/content';
import { buildPageMetadata } from '@/lib/seo/site';
import { breadcrumbSchema, itemListSchema } from '@/lib/seo/schema';

// ดึงใหม่ทุก 15 นาที — หน้านี้เป็นเนื้อหาสาธารณะที่ไม่ได้เปลี่ยนบ่อย
export const revalidate = 900;

const TITLE = 'บทความความรู้ท้องถิ่นแม่น้ำโขง';
const DESCRIPTION =
  'รวมบทความเกี่ยวกับประเพณี วัฒนธรรม ประวัติศาสตร์ และแหล่งเรียนรู้ริมแม่น้ำโขง ' +
  'ช่วงอำเภอเชียงคานถึงอำเภอปากชม จังหวัดเลย';

export const metadata = buildPageMetadata({
  title: TITLE,
  description: DESCRIPTION,
  path: '/articles-list',
  keywords: ['บทความแม่น้ำโขง', 'วัฒนธรรมลุ่มน้ำโขง', 'ประเพณีริมโขง', 'แหล่งเรียนรู้แม่น้ำโขง', 'เชียงคาน', 'ปากชม'],
});

export default async function ArticlesListPage() {
  // ดึงฝั่งเซิร์ฟเวอร์เพื่อให้รายการบทความอยู่ใน HTML ชุดแรกที่ Googlebot ได้รับ
  const articles = await getArticles();

  return (
    <>
      <JsonLd
        data={[
          itemListSchema({
            name: TITLE,
            description: DESCRIPTION,
            path: '/articles-list',
            items: articles,
            itemPath: (a) => `/articles/${a.id}`,
          }),
          breadcrumbSchema([
            { name: 'หน้าแรก', path: '/' },
            { name: TITLE, path: '/articles-list' },
          ]),
        ]}
      />
      <ArticlesListClient initialItems={articles} />
    </>
  );
}
