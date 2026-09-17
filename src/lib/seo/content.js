import { adminDb } from '@/lib/firebase-admin';

/**
 * ดึงเนื้อหาสาธารณะ (บทความ / ข่าว / ภูมิปัญญา) ฝั่งเซิร์ฟเวอร์
 * เพื่อให้ HTML ที่ส่งให้ Googlebot มีเนื้อหาจริง ไม่ใช่หน้าเปล่ารอ JS
 *
 * ทุกฟังก์ชันคืน plain object ที่ serialize ได้ (Timestamp -> ISO string)
 * และคืน [] / null เสมอเมื่อ adminDb ใช้ไม่ได้ เพื่อให้ client fetch ทำงานต่อได้
 */

const MAX_DEPTH = 6;

/** แปลง Firestore Timestamp / Date / object ซ้อน ให้เป็นค่าที่ส่งข้าม server->client ได้ */
function serialize(value, depth = 0) {
  if (value === null || value === undefined) return null;
  if (depth > MAX_DEPTH) return null;

  const t = typeof value;
  if (t === 'string' || t === 'number' || t === 'boolean') return value;

  if (value instanceof Date) return value.toISOString();
  if (typeof value.toDate === 'function') {
    try {
      return value.toDate().toISOString();
    } catch {
      return null;
    }
  }
  // Firestore GeoPoint / DocumentReference -> ข้าม
  if (typeof value.latitude === 'number' && typeof value.longitude === 'number') {
    return { latitude: value.latitude, longitude: value.longitude };
  }
  if (typeof value.path === 'string' && typeof value.id === 'string' && value.firestore) {
    return value.path;
  }

  if (Array.isArray(value)) return value.map((v) => serialize(v, depth + 1));

  if (t === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      const s = serialize(v, depth + 1);
      if (s !== undefined) out[k] = s;
    }
    return out;
  }
  return null;
}

async function fetchCollection(name, { orderField, limit } = {}) {
  if (!adminDb) return [];
  try {
    let q = adminDb.collection(name);
    if (orderField) q = q.orderBy(orderField, 'desc');
    if (limit) q = q.limit(limit);
    const snap = await q.get();
    return snap.docs.map((d) => ({ id: d.id, ...serialize(d.data()) }));
  } catch (err) {
    console.error(`[seo/content] fetchCollection ${name} failed:`, err?.message || err);
    return [];
  }
}

async function fetchDoc(name, id) {
  if (!adminDb || !id) return null;
  try {
    const snap = await adminDb.collection(name).doc(id).get();
    if (!snap.exists) return null;
    return { id: snap.id, ...serialize(snap.data()) };
  } catch (err) {
    console.error(`[seo/content] fetchDoc ${name}/${id} failed:`, err?.message || err);
    return null;
  }
}

export const getArticles = () =>
  fetchCollection('knowledgeArticles', { orderField: 'createdAt' });
export const getNewsArticles = () =>
  fetchCollection('newsArticles', { orderField: 'publishedAt' });
export const getWisdomItems = () =>
  fetchCollection('fishingWisdom', { orderField: 'createdAt' });

export const getArticle = (id) => fetchDoc('knowledgeArticles', id);
export const getNewsArticle = (id) => fetchDoc('newsArticles', id);
export const getWisdomItem = (id) => fetchDoc('fishingWisdom', id);

/** id + วันที่แก้ไขล่าสุด สำหรับ sitemap (เบากว่าการดึงทั้งเอกสาร) */
export async function getSitemapEntries(name, dateFields = ['updatedAt', 'createdAt']) {
  if (!adminDb) return [];
  try {
    const snap = await adminDb.collection(name).get();
    return snap.docs.map((d) => {
      const data = d.data() || {};
      let lastModified = null;
      for (const f of dateFields) {
        const v = data[f];
        if (v && typeof v.toDate === 'function') {
          lastModified = v.toDate();
          break;
        }
        if (v instanceof Date) {
          lastModified = v;
          break;
        }
        if (typeof v === 'string' && !Number.isNaN(Date.parse(v))) {
          lastModified = new Date(v);
          break;
        }
      }
      return { id: d.id, lastModified: lastModified || new Date() };
    });
  } catch (err) {
    console.error(`[seo/content] getSitemapEntries ${name} failed:`, err?.message || err);
    return [];
  }
}
