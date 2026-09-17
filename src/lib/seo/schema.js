import {
  SITE_URL,
  SITE_NAME,
  SITE_SHORT_NAME,
  DEFAULT_DESCRIPTION,
  absoluteUrl,
  toMetaDescription,
} from './site';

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

export function breadcrumbSchema(items = []) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: item.name,
      item: absoluteUrl(item.path),
    })),
  };
}

export function itemListSchema({ name, description, path, items = [], itemPath }) {
  return {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name,
    description: toMetaDescription(description),
    url: absoluteUrl(path),
    inLanguage: 'th-TH',
    isPartOf: { '@id': SITE_ID },
    mainEntity: {
      '@type': 'ItemList',
      numberOfItems: items.length,
      itemListElement: items.slice(0, 50).map((item, i) => ({
        '@type': 'ListItem',
        position: i + 1,
        url: absoluteUrl(itemPath(item)),
        name: item.title,
      })),
    },
  };
}

export function articleSchema({
  headline,
  description,
  path,
  image,
  datePublished,
  dateModified,
  authorName,
  section,
  type = 'Article',
}) {
  const url = absoluteUrl(path);
  return {
    '@context': 'https://schema.org',
    '@type': type,
    headline,
    description: toMetaDescription(description),
    url,
    mainEntityOfPage: { '@type': 'WebPage', '@id': url },
    inLanguage: 'th-TH',
    ...(image ? { image: [absoluteUrl(image)] } : {}),
    ...(datePublished ? { datePublished } : {}),
    ...(dateModified || datePublished
      ? { dateModified: dateModified || datePublished }
      : {}),
    ...(section ? { articleSection: section } : {}),
    author: authorName
      ? { '@type': 'Person', name: authorName }
      : { '@id': ORG_ID },
    publisher: { '@id': ORG_ID },
  };
}

export function datasetSchema({ name, description, path, keywords = [], temporalCoverage }) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Dataset',
    name,
    description: toMetaDescription(description, undefined, 300),
    url: absoluteUrl(path),
    inLanguage: 'th-TH',
    keywords,
    ...(temporalCoverage ? { temporalCoverage } : {}),
    creator: { '@id': ORG_ID },
    publisher: { '@id': ORG_ID },
    spatialCoverage: {
      '@type': 'Place',
      name: 'แม่น้ำโขง อำเภอเชียงคาน–อำเภอปากชม จังหวัดเลย ประเทศไทย',
      geo: {
        '@type': 'GeoCoordinates',
        latitude: 17.8956,
        longitude: 101.6644,
      },
    },
  };
}
