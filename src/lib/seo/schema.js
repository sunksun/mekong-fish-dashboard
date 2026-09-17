import { SITE_URL, SITE_NAME, SITE_SHORT_NAME, DEFAULT_DESCRIPTION, absoluteUrl } from './site';

/**
 * Structured data สำหรับ "หน้าแรก" เท่านั้น
 * (ขอบเขตงาน SEO รอบนี้จำกัดที่หน้าแรก — หน้าอื่นยังไม่ได้ทำ)
 */

const ORG_ID = `${SITE_URL}/#organization`;
const SITE_ID = `${SITE_URL}/#website`;

export function organizationSchema() {
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    '@id': ORG_ID,
    name: SITE_NAME,
    alternateName: SITE_SHORT_NAME,
    url: SITE_URL,
    logo: absoluteUrl('/og-image.jpg'),
    description: DEFAULT_DESCRIPTION,
    areaServed: {
      '@type': 'Place',
      name: 'แม่น้ำโขง ช่วงอำเภอเชียงคาน–อำเภอปากชม จังหวัดเลย ประเทศไทย',
    },
  };
}

export function webSiteSchema() {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    '@id': SITE_ID,
    name: SITE_NAME,
    alternateName: SITE_SHORT_NAME,
    url: SITE_URL,
    inLanguage: 'th-TH',
    description: DEFAULT_DESCRIPTION,
    publisher: { '@id': ORG_ID },
  };
}
