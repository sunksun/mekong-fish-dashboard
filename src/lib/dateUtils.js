/**
 * รองรับทั้ง Firestore Timestamp (ฝั่ง client) และ ISO string
 * (ที่ serialize มาจาก Server Component) ในฟังก์ชันเดียว
 */
export function toDateSafe(value) {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value.toDate === 'function') {
    try {
      return value.toDate();
    } catch {
      return null;
    }
  }
  if (typeof value.seconds === 'number') return new Date(value.seconds * 1000);
  if (typeof value._seconds === 'number') return new Date(value._seconds * 1000);
  if (typeof value === 'string' || typeof value === 'number') {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

export function formatThaiDate(value) {
  const d = toDateSafe(value);
  return d ? d.toLocaleDateString('th-TH') : '';
}

export function toISOString(value) {
  const d = toDateSafe(value);
  return d ? d.toISOString() : undefined;
}
