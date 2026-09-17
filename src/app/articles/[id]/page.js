import { adminDb } from '@/lib/firebase-admin';
import ArticleDetailClient from './ArticleDetailClient';

const SITE_URL = 'https://mekongfish.info';

async function getArticle(id) {
  if (!adminDb) return null;
  try {
    const snap = await adminDb.collection('knowledgeArticles').doc(id).get();
    if (!snap.exists) return null;
    return snap.data();
  } catch (err) {
    console.error('Error fetching article for metadata:', err);
    return null;
  }
}

export async function generateMetadata({ params }) {
  const { id } = await params;
  const article = await getArticle(id);

  if (!article) {
    return {
      title: 'บทความความรู้ท้องถิ่นแม่น้ำโขง',
      description: 'บทความเกี่ยวกับประเพณี วัฒนธรรม และแหล่งเรียนรู้ที่เกี่ยวข้องกับแม่น้ำโขง'
    };
  }

  const title = article.title || 'บทความความรู้ท้องถิ่นแม่น้ำโขง';
  const description = article.summary || 'บทความเกี่ยวกับประเพณี วัฒนธรรม และแหล่งเรียนรู้ที่เกี่ยวข้องกับแม่น้ำโขง';
  const url = `${SITE_URL}/articles/${id}`;

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      url,
      type: 'article',
      siteName: 'Mekong Fish Dashboard',
      images: article.image ? [{ url: article.image }] : undefined
    },
    twitter: {
      card: article.image ? 'summary_large_image' : 'summary',
      title,
      description,
      images: article.image ? [article.image] : undefined
    }
  };
}

export default function ArticleDetailPage() {
  return <ArticleDetailClient />;
}
