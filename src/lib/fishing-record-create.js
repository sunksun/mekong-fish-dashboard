import { bangkokDateKey } from './fishing-analytics.js';

export const MIN_FISHING_RECORD_DATE = '2022-01-01'; // 1 มกราคม พ.ศ. 2565

// รายการแหล่งน้ำสำหรับแบบฟอร์มบันทึกการจับปลา ใช้ร่วมกันทั้ง UI และ API
export const FISHING_RECORD_WATER_SOURCES = [
  'คก',
  'วัง',
  'หาด',
  'บุ่ง',
  'โซ่',
  'แก่ง',
  'ริมฝั่งโขง',
  'น้ำสาขา/ห้วยสาขา',
  'ดอนทราย',
];

export function getThailandTodayDateKey(now = new Date()) {
  return bangkokDateKey(now);
}

export function parseThailandCatchDate(dateKey, now = new Date()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey || '')) {
    return { ok: false, error: 'รูปแบบวันที่ไม่ถูกต้อง' };
  }

  // Noon in Thailand is safely inside the selected calendar day in every
  // downstream timezone conversion. Firestore stores the resulting instant.
  const date = new Date(`${dateKey}T12:00:00+07:00`);
  if (Number.isNaN(date.getTime()) || bangkokDateKey(date) !== dateKey) {
    return { ok: false, error: 'วันที่จับปลาไม่ถูกต้อง' };
  }

  if (dateKey < MIN_FISHING_RECORD_DATE) {
    return { ok: false, error: 'วันที่จับปลาต้องไม่ก่อนวันที่ 1 มกราคม พ.ศ. 2565' };
  }

  const today = getThailandTodayDateKey(now);
  if (dateKey > today) {
    return { ok: false, error: 'วันที่จับปลาต้องไม่เกินวันปัจจุบัน (เวลาประเทศไทย)' };
  }

  return { ok: true, date };
}

export function buildFishSpeciesOptions(rows) {
  return (rows || [])
    .map((row) => {
      const thaiName = String(row?.thai_name || row?.common_name_thai || '').trim();
      const localName = String(row?.local_name || '').trim();
      if (!row?.id || (!thaiName && !localName)) return null;
      return {
        id: String(row.id),
        thaiName: thaiName || localName,
        localName,
        label: localName && localName !== thaiName ? `${thaiName} (${localName})` : thaiName || localName,
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.label.localeCompare(b.label, 'th'));
}
