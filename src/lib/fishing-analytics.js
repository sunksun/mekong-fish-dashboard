import { getRecordDate } from './firestore-helpers.js';

export const ANALYTICS_START_BE_YEAR = 2569;

const BANGKOK_DATE_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Bangkok',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function bangkokDateKey(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return null;
  const parts = BANGKOK_DATE_FORMATTER.formatToParts(date);
  const part = (type) => parts.find((item) => item.type === type)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export function bangkokYearMonthParts(date) {
  const key = bangkokDateKey(date);
  if (!key) return null;
  const [year, month] = key.split('-').map(Number);
  return { year, month };
}

export function getAnalyticsDateRange(month, beYear) {
  if (beYear === 0) return {};
  const ceYear = beYear - 543;
  if (month === 0) {
    return { minDate: `${ceYear}-01-01`, maxDate: `${ceYear + 1}-01-01` };
  }

  const nextMonthYear = month === 12 ? ceYear + 1 : ceYear;
  const nextMonth = month === 12 ? 1 : month + 1;
  return {
    minDate: `${ceYear}-${String(month).padStart(2, '0')}-01`,
    maxDate: `${nextMonthYear}-${String(nextMonth).padStart(2, '0')}-01`,
  };
}

export function getPreviousAnalyticsDateRange(month, beYear) {
  if (beYear === 0) return null;
  if (month === 0) return getAnalyticsDateRange(0, beYear - 1);
  if (month === 1) return getAnalyticsDateRange(12, beYear - 1);
  return getAnalyticsDateRange(month - 1, beYear);
}

export function recordMatchesAnalyticsRange(record, minDate, maxDate) {
  if (!minDate && !maxDate) return true;
  const key = bangkokDateKey(getRecordDate(record));
  if (!key) return false;
  if (minDate && key < minDate) return false;
  if (maxDate && key >= maxDate) return false;
  return true;
}

const formatNumber = (value, maximumFractionDigits = 1) => Number(value || 0).toLocaleString('th-TH', {
  maximumFractionDigits,
});

const maxBy = (rows, key) => rows.reduce(
  (highest, row) => Number(row?.[key] || 0) > Number(highest?.[key] || 0) ? row : highest,
  rows[0]
);

export function describeMonthlyTrends(rows, periodLabel) {
  if (!Array.isArray(rows) || rows.length === 0) {
    return `ยังไม่มีข้อมูลแนวโน้มรายเดือนสำหรับ${periodLabel}`;
  }

  if (rows.length === 1) {
    const row = rows[0];
    return `${periodLabel} มีข้อมูลใน ${row.month}: ${formatNumber(row.catches, 0)} ครั้ง น้ำหนัก ${formatNumber(row.weight)} กก. และมูลค่า ${formatNumber(row.value, 0)} บาท`;
  }

  const catchesPeak = maxBy(rows, 'catches');
  const weightPeak = maxBy(rows, 'weight');
  const valuePeak = maxBy(rows, 'value');
  return `${periodLabel}: จำนวนครั้งสูงสุดอยู่ใน ${catchesPeak.month} (${formatNumber(catchesPeak.catches, 0)} ครั้ง) น้ำหนักสูงสุดอยู่ใน ${weightPeak.month} (${formatNumber(weightPeak.weight)} กก.) และมูลค่าสูงสุดอยู่ใน ${valuePeak.month} (${formatNumber(valuePeak.value, 0)} บาท)`;
}

function describeRankedRows(rows, periodLabel, { key, label, unit, subject, scope, prefix, finding, note }) {
  if (!Array.isArray(rows) || rows.length === 0) {
    return `ยังไม่มีข้อมูล${subject}สำหรับ${periodLabel}`;
  }

  const top = maxBy(rows, key);
  const total = rows.reduce((sum, row) => sum + Number(row?.[key] || 0), 0);
  const percent = total > 0 ? (Number(top[key] || 0) / total) * 100 : 0;
  const main = `${periodLabel}: ${prefix}${top[label]} ${finding} ${formatNumber(top[key], 0)} ${unit} คิดเป็น ${formatNumber(percent)}% ของ${scope}`;
  return note ? `${main} — ${note}` : main;
}

export function describeSpeciesDistribution(rows, periodLabel) {
  return describeRankedRows(rows, periodLabel, {
    key: 'count',
    label: 'species',
    unit: 'ตัว',
    subject: 'การกระจายตัวของชนิดปลา',
    scope: 'จำนวนปลาในชนิดที่แสดงบนกราฟ',
    prefix: 'ชนิดปลา ',
    finding: 'พบมากที่สุด',
    // ข้อ 1+2: กราฟนี้นับ "จำนวนตัว" และตัดกุ้งออก จึงไม่ตรงกับการ์ดน้ำหนักรวม (นับ กก. รวมกุ้ง)
    note: 'นับเป็นจำนวนตัว และไม่รวมกุ้ง/รายการที่ไม่ระบุชนิด จึงไม่เท่ากับการ์ดน้ำหนักรวมด้านบน (ที่นับกิโลกรัมและรวมทุกชนิด)',
  });
}

export function describeCatchByMethod(rows, periodLabel) {
  return describeRankedRows(rows, periodLabel, {
    key: 'count',
    label: 'method',
    unit: 'ครั้ง',
    subject: 'วิธีการจับปลา',
    scope: 'รายการที่แสดงบนกราฟ',
    prefix: 'วิธี ',
    finding: 'มีจำนวนรายการสูงสุด',
    // ข้อ 2: นับ "จำนวนครั้งที่บันทึก (record)" ไม่ใช่จำนวนตัวปลา
    note: 'นับเป็นจำนวนครั้งที่บันทึก (1 บันทึก = 1 ครั้ง) ไม่ใช่จำนวนตัวปลา',
  });
}

export function describeCatchByWaterSource(rows, periodLabel) {
  return describeRankedRows(rows, periodLabel, {
    key: 'count',
    label: 'source',
    unit: 'ครั้ง',
    subject: 'แหล่งน้ำ',
    scope: 'รายการที่แสดงบนกราฟ',
    prefix: 'แหล่งน้ำ ',
    finding: 'มีจำนวนรายการสูงสุด',
    // ข้อ 2: นับ "จำนวนครั้งที่บันทึก (record)" ไม่ใช่จำนวนตัวปลา
    note: 'นับเป็นจำนวนครั้งที่บันทึก (1 บันทึก = 1 ครั้ง) ไม่ใช่จำนวนตัวปลา',
  });
}

export function describeRareFish(rows, periodLabel) {
  if (!Array.isArray(rows) || rows.length === 0) {
    return `ยังไม่พบปลาที่มีสถานะ IUCN ระดับ CR, EN, VU หรือ NT สำหรับ${periodLabel}`;
  }

  const totals = rows.map((row) => ({
    ...row,
    total: Object.values(row.yearData || {}).reduce((sum, count) => sum + Number(count || 0), 0),
  }));
  const lowest = totals.reduce((result, row) => row.total < result.total ? row : result, totals[0]);
  const status = lowest.iucnStatus ? ` [${lowest.iucnStatus}]` : '';
  // ข้อ 4: กราฟแบ่งตามปี พ.ศ. แต่รายงานหลักจำกัดที่ปีการศึกษาเดียว จึงมักเห็นปีเดียว
  const years = new Set();
  rows.forEach((row) => Object.keys(row.yearData || {}).forEach((y) => years.add(y)));
  const yearNote = years.size <= 1
    ? ' — ช่วงที่เลือกมีข้อมูลปีเดียว แกนปีจึงแสดงปีเดียว'
    : '';
  return `${periodLabel}: กราฟแสดงปลาที่มีสถานะ IUCN จำนวน ${formatNumber(rows.length, 0)} ชนิด โดย ${lowest.displayName || lowest.species}${status} มีจำนวนรวมน้อยที่สุด ${formatNumber(lowest.total, 0)} ตัว${yearNote}`;
}
