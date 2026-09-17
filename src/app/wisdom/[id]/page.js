import WisdomDetailClient from './WisdomDetailClient';
import JsonLd from '@/components/seo/JsonLd';
import { getWisdomItem } from '@/lib/seo/content';
import { buildPageMetadata } from '@/lib/seo/site';
import { articleSchema, breadcrumbSchema } from '@/lib/seo/schema';
import { toISOString } from '@/lib/dateUtils';

export const revalidate = 900;

export async function generateMetadata({ params }) {
  const { id } = await params;
  const wisdom = await getWisdomItem(id);

  if (!wisdom) {
    return buildPageMetadata({
      title: 'ภูมิปัญญาการประมงพื้นบ้านแม่น้ำโขง',
      description: 'องค์ความรู้ท้องถิ่นของชาวประมงแม่น้ำโขง',
      path: `/wisdom/${id}`,
    });
  }

  const desc = wisdom.description || wisdom.technique;
  const keywords = [wisdom.category, wisdom.fishType, wisdom.season, 'ภูมิปัญญาประมง', 'แม่น้ำโขง'].filter(Boolean);

  return buildPageMetadata({
    title: wisdom.title,
    description: desc,
    path: `/wisdom/${id}`,
    image: wisdom.image,
    type: 'article',
    keywords,
    publishedTime: toISOString(wisdom.createdAt),
    modifiedTime: toISOString(wisdom.updatedAt),
    authors: wisdom.contributorName ? [wisdom.contributorName] : undefined,
  });
}

export default async function WisdomDetailPage({ params }) {
  const { id } = await params;
  const wisdom = await getWisdomItem(id);

  return (
    <>
      {wisdom && (
        <JsonLd
          data={[
            articleSchema({
              headline: wisdom.title,
              description: wisdom.description || wisdom.technique,
              path: `/wisdom/${id}`,
              image: wisdom.image,
              datePublished: toISOString(wisdom.createdAt),
              dateModified: toISOString(wisdom.updatedAt),
              authorName: wisdom.contributorName,
              section: wisdom.category,
            }),
            breadcrumbSchema([
              { name: 'หน้าแรก', path: '/' },
              { name: 'ภูมิปัญญาการประมงพื้นบ้านแม่น้ำโขง', path: '/wisdom-list' },
              { name: wisdom.title, path: `/wisdom/${id}` },
            ]),
          ]}
        />
      )}
      <WisdomDetailClient initialItem={wisdom} />
    </>
  );
}
