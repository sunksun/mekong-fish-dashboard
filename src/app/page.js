import LandingClient from './landing/LandingClient';
import HomeGate from './HomeGate';
import JsonLd from '@/components/seo/JsonLd';
import { buildPageMetadata, DEFAULT_TITLE, DEFAULT_DESCRIPTION, DEFAULT_KEYWORDS } from '@/lib/seo/site';
import { organizationSchema, webSiteSchema } from '@/lib/seo/schema';

export const metadata = buildPageMetadata({
  title: DEFAULT_TITLE,
  description: DEFAULT_DESCRIPTION,
  path: '/',
  keywords: DEFAULT_KEYWORDS,
});

export default function HomePage() {
  return (
    <>
      <JsonLd data={[organizationSchema(), webSiteSchema()]} />
      <HomeGate />
      <LandingClient />
    </>
  );
}
