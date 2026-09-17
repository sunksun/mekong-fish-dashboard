import ArticleDetailClient from './ArticleDetailClient';
import JsonLd from '@/components/seo/JsonLd';
import { getArticle } from '@/lib/seo/content';
import { buildPageMetadata } from '@/lib/seo/site';
import { articleSchema, breadcrumbSchema } from '@/lib/seo/schema';
import { toISOString } from '@/lib/dateUtils';

export const revalidate = 900;

const FALLBACK_TITLE = 'บทความความรู้ท้องถิ่นแม่น้ำโขง';
const FALLBACK_DESC =
  'บทความเกี่ยวกับประเพณี วัฒนธรรม และแหล่งเรียนรู้ที่เกี่ยวข้องกับแม่น้ำโขง';

export async function generateMetadata({ params }) {
  const { id } = await params;
  const article = await getArticle(id);

  if (!article) {
    return buildPageMetadata({
      title: FALLBACK_TITLE,
      description: FALLBACK_DESC,
      path: `/articles/${id}`,
    });
  }

  return buildPageMetadata({
    title: article.title || FALLBACK_TITLE,
    description: article.summary || article.content || FALLBACK_DESC,
    path: `/articles/${id}`,
    image: article.image,
    type: 'article',
    keywords: [article.category, 'แม่น้ำโขง', 'ความรู้ท้องถิ่น'].filter(Boolean),
    publishedTime: toISOString(article.createdAt),
    modifiedTime: toISOString(article.updatedAt),
    authors: article.authorName ? [article.authorName] : undefined,
  });
}

export default async function ArticleDetailPage({ params }) {
  const { id } = await params;
  const article = await getArticle(id);

  return (
    <>
      {article && (
        <JsonLd
          data={[
            articleSchema({
              headline: article.title,
              description: article.summary || article.content,
              path: `/articles/${id}`,
              image: article.image,
              datePublished: toISOString(article.createdAt),
              dateModified: toISOString(article.updatedAt),
              authorName: article.authorName,
              section: article.category,
            }),
            breadcrumbSchema([
              { name: 'หน้าแรก', path: '/' },
              { name: FALLBACK_TITLE, path: '/articles-list' },
              { name: article.title, path: `/articles/${id}` },
            ]),
          ]}
        />
      )}
      <ArticleDetailClient initialItem={article} />
    </>
  );
}
