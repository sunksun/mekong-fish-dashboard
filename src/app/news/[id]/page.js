import NewsDetailClient from './NewsDetailClient';
import JsonLd from '@/components/seo/JsonLd';
import { getNewsArticle } from '@/lib/seo/content';
import { buildPageMetadata, SITE_NAME } from '@/lib/seo/site';
import { articleSchema, breadcrumbSchema } from '@/lib/seo/schema';
import { toISOString } from '@/lib/dateUtils';

export const revalidate = 900;

export async function generateMetadata({ params }) {
  const { id } = await params;
  const article = await getNewsArticle(id);

  if (!article) {
    return buildPageMetadata({
      title: 'ข่าวสารแม่น้ำโขง',
      description: 'ข่าวสารและบทความเกี่ยวกับปลาและระบบนิเวศแม่น้ำโขง',
      path: `/news/${id}`,
    });
  }

  return buildPageMetadata({
    title: article.title,
    description: article.summary || article.content,
    path: `/news/${id}`,
    image: article.image,
    type: 'article',
    publishedTime: toISOString(article.publishedAt || article.date || article.createdAt),
    modifiedTime: toISOString(article.updatedAt),
    authors: article.author ? [article.author] : [SITE_NAME],
  });
}

export default async function NewsDetailPage({ params }) {
  const { id } = await params;
  const article = await getNewsArticle(id);

  return (
    <>
      {article && (
        <JsonLd
          data={[
            articleSchema({
              type: 'NewsArticle',
              headline: article.title,
              description: article.summary || article.content,
              path: `/news/${id}`,
              image: article.image,
              datePublished: toISOString(article.publishedAt || article.date || article.createdAt),
              dateModified: toISOString(article.updatedAt),
              authorName: article.author,
              section: article.category,
            }),
            breadcrumbSchema([
              { name: 'หน้าแรก', path: '/' },
              { name: 'ข่าวสารและบทความแม่น้ำโขง', path: '/news-list' },
              { name: article.title, path: `/news/${id}` },
            ]),
          ]}
        />
      )}
      <NewsDetailClient initialItem={article} />
    </>
  );
}
