/**
 * ค่าคงที่กลางสำหรับงาน SEO ทั้งเว็บ
 * แก้ที่นี่ที่เดียว แล้วทุกหน้าที่ import จะเปลี่ยนตาม
 */

export const SITE_URL = 'https://mekongfish.info';
export const SITE_NAME = 'ฐานข้อมูลปลาแม่น้ำโขง (Mekong Fish Dashboard)';
export const SITE_SHORT_NAME = 'Mekong Fish Dashboard';
export const LOCALE = 'th_TH';

export const DEFAULT_TITLE =
  'ฐานข้อมูลปลาแม่น้ำโขง เชียงคาน–ปากชม จังหวัดเลย';

export const DEFAULT_DESCRIPTION =
  'ฐานข้อมูลชนิดปลาแม่น้ำโขง ระดับน้ำ คุณภาพน้ำ และภูมิปัญญาการประมงพื้นบ้าน ' +
  'ช่วงเชียงคาน–ปากชม จังหวัดเลย พร้อมบทความและรายงานความหลากหลายทางชีวภาพ';

export const DEFAULT_KEYWORDS = [
  'ปลาแม่น้ำโขง',
  'ชนิดปลาแม่น้ำโขง',
  'ฐานข้อมูลปลา',
  'ระดับน้ำแม่น้ำโขง',
  'คุณภาพน้ำแม่น้ำโขง',
  'ประมงพื้นบ้าน',
  'ภูมิปัญญาการประมง',
  'เชียงคาน',
  'ปากชม',
  'จังหวัดเลย',
  'ความหลากหลายทางชีวภาพแม่น้ำโขง',
  'Mekong fish',
  'Mekong River biodiversity',
];

export const DEFAULT_OG_IMAGE = {
  url: '/og-image.jpg',
  width: 1200,
  height: 630,
  alt: 'ฐานข้อมูลปลาแม่น้ำโขง เชียงคาน–ปากชม จังหวัดเลย',
};

/** ต่อ path ให้เป็น absolute URL (จำเป็นสำหรับ OG image / JSON-LD) */
export function absoluteUrl(path = '/') {
  if (!path) return SITE_URL;
  if (/^https?:\/\//i.test(path)) return path;
  return `${SITE_URL}${path.startsWith('/') ? '' : '/'}${path}`;
}

/**
 * ตัดข้อความยาวให้เหมาะกับ meta description (~160 ตัวอักษร)
 * และล้าง HTML/ช่องว่างส่วนเกินออก
 */
export function toMetaDescription(text, fallback = DEFAULT_DESCRIPTION, max = 160) {
  if (!text) return fallback;
  const clean = String(text)
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return fallback;
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1).trimEnd()}…`;
}

/**
 * metadata พื้นฐานสำหรับหน้าสาธารณะ — ใส่ canonical + OG + Twitter ให้ครบในที่เดียว
 */
export function buildPageMetadata({
  title,
  description,
  path = '/',
  image,
  type = 'website',
  publishedTime,
  modifiedTime,
  authors,
  keywords,
  noIndex = false,
}) {
  const url = absoluteUrl(path);
  const desc = toMetaDescription(description);
  const images = image
    ? [{ url: absoluteUrl(image), alt: title || DEFAULT_TITLE }]
    : [DEFAULT_OG_IMAGE];

  return {
    title,
    description: desc,
    ...(keywords ? { keywords } : {}),
    alternates: { canonical: url },
    ...(noIndex ? { robots: { index: false, follow: true } } : {}),
    openGraph: {
      title,
      description: desc,
      url,
      siteName: SITE_NAME,
      locale: LOCALE,
      type,
      images,
      ...(publishedTime ? { publishedTime } : {}),
      ...(modifiedTime ? { modifiedTime } : {}),
      ...(authors ? { authors } : {}),
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description: desc,
      images: images.map((i) => i.url),
    },
  };
}
