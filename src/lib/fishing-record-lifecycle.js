// Framework-free operations; all archive/restore writes commit atomically.
export const FISHING_RECORD_TRASH = 'fishingRecordsTrash';
const fail = (message, statusCode) => { throw Object.assign(new Error(message), { statusCode }); };
const isMap = value => value !== null && typeof value === 'object' && !Array.isArray(value);

export function mergeRecordLocation(current, patch) {
  if (!isMap(patch)) fail('ข้อมูลสถานที่ต้องเป็น object', 400);
  const merged = { ...(isMap(current) ? current : {}) };
  const scalarKeys = ['province', 'district', 'subDistrict', 'waterSource', 'spotName', 'latitude', 'longitude'];
  for (const key of scalarKeys) {
    if (!Object.hasOwn(patch, key)) continue;
    const value = patch[key];
    if (value === null || typeof value === 'object') fail('ไม่สามารถล้างข้อมูลสถานที่ด้วยค่าว่างได้', 400);
    merged[key] = value;
  }
  for (const key of ['address', 'coordinates']) {
    if (!Object.hasOwn(patch, key)) continue;
    if (!isMap(patch[key])) fail('ข้อมูลที่อยู่และพิกัดต้องเป็น object', 400);
    const allowed = key === 'address' ? ['province', 'district', 'subDistrict', 'village', 'postalCode'] : ['latitude', 'longitude'];
    const nested = { ...(isMap(merged[key]) ? merged[key] : {}) };
    for (const field of allowed) {
      if (!Object.hasOwn(patch[key], field)) continue;
      const value = patch[key][field];
      if (value === null || typeof value === 'object') fail('ไม่สามารถล้างที่อยู่หรือพิกัดด้วยค่าว่างได้', 400);
      nested[field] = value;
    }
    merged[key] = nested;
  }
  return merged;
}

export async function archiveFishingRecord(db, Timestamp, id, actor) {
  const active = db.collection('fishingRecords').doc(id);
  const trash = db.collection(FISHING_RECORD_TRASH).doc(id);
  await db.runTransaction(async tx => {
    const [source, archived] = await Promise.all([tx.get(active), tx.get(trash)]);
    if (!source.exists) {
      if (archived.exists) return; // Safe retry after an uncertain response.
      fail('ไม่พบรายการการจับปลา', 404);
    }
    if (archived.exists) fail('พบรายการรหัสเดียวกันในถังขยะ กรุณาตรวจสอบก่อน', 409);
    const record = source.data();
    // Payment transactions also read the active doc, so concurrent payment and
    // archive cannot both commit against the same version.
    if (record.isPaid || record.paymentId) fail('รายการนี้เชื่อมกับการจ่ายเงิน กรุณาจัดการการจ่ายเงินก่อน', 409);
    tx.set(trash, { record, deletedAt: Timestamp.now(), deletedBy: { uid: actor.uid, role: actor.role }, schemaVersion: 1 });
    tx.delete(active);
  });
}

export async function restoreFishingRecord(db, Timestamp, id) {
  const active = db.collection('fishingRecords').doc(id);
  const trash = db.collection(FISHING_RECORD_TRASH).doc(id);
  await db.runTransaction(async tx => {
    const [source, archived] = await Promise.all([tx.get(active), tx.get(trash)]);
    if (!archived.exists) {
      if (source.exists) return; // Already restored; never overwrite it.
      fail('ไม่พบรายการในถังขยะ', 404);
    }
    if (source.exists) fail('มีรายการรหัสเดียวกันอยู่แล้ว ไม่สามารถกู้คืนทับได้', 409);
    const record = archived.data().record;
    if (!isMap(record)) fail('ข้อมูลสำรองไม่สมบูรณ์ กรุณาติดต่อผู้ดูแลระบบ', 409);
    tx.set(active, { ...record, updatedAt: Timestamp.now() });
    tx.delete(trash);
  });
}
