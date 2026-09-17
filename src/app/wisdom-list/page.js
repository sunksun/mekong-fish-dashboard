import WisdomListClient from './WisdomListClient';
import JsonLd from '@/components/seo/JsonLd';
import { getWisdomItems } from '@/lib/seo/content';
import { buildPageMetadata } from '@/lib/seo/site';
import { breadcrumbSchema, itemListSchema } from '@/lib/seo/schema';

export const revalidate = 900;

const TITLE = 'ภูมิปัญญาการประมงพื้นบ้านแม่น้ำโขง';
const DESCRIPTION =
  'รวมภูมิปัญญาและองค์ความรู้ท้องถิ่นของชาวประมงแม่น้ำโขง ทั้งเครื่องมือประมง วิธีการจับปลา ' +
  'แหล่งที่อยู่ปลา ฤดูกาล และการถนอมปลา จากชุมชนเชียงคานถึงปากชม จังหวัดเลย';

export const metadata = buildPageMetadata({
  title: TITLE,
  description: DESCRIPTION,
  path: '/wisdom-list',
  keywords: ['ภูมิปัญญาประมง', 'เครื่องมือประมงพื้นบ้าน', 'วิธีจับปลาแม่น้ำโขง', 'ความรู้ท้องถิ่นแม่น้ำโขง', 'ประมงพื้นบ้านเลย'],
});

export default async function WisdomListPage() {
  const items = await getWisdomItems();

  return (
    <>
      <JsonLd
        data={[
          itemListSchema({
            name: TITLE,
            description: DESCRIPTION,
            path: '/wisdom-list',
            items,
            itemPath: (w) => `/wisdom/${w.id}`,
          }),
          breadcrumbSchema([
            { name: 'หน้าแรก', path: '/' },
            { name: TITLE, path: '/wisdom-list' },
          ]),
        ]}
      />
      <WisdomListClient initialItems={items} />
    </>
  );
}
