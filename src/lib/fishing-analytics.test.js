import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ANALYTICS_START_BE_YEAR,
  bangkokDateKey,
  bangkokYearMonthParts,
  describeCatchByMethod,
  describeCatchByWaterSource,
  describeMonthlyTrends,
  describeRareFish,
  describeSpeciesDistribution,
  getAnalyticsDateRange,
  getPreviousAnalyticsDateRange,
  recordMatchesAnalyticsRange,
} from './fishing-analytics.js';

test('chart descriptions change with the displayed data and period', () => {
  assert.equal(
    describeMonthlyTrends([
      { month: 'ม.ค. 69', catches: 2, weight: 5.5, value: 400 },
      { month: 'ก.พ. 69', catches: 4, weight: 4, value: 800 },
    ], 'ปี พ.ศ. 2569'),
    'ปี พ.ศ. 2569: จำนวนครั้งสูงสุดอยู่ใน ก.พ. 69 (4 ครั้ง) น้ำหนักสูงสุดอยู่ใน ม.ค. 69 (5.5 กก.) และมูลค่าสูงสุดอยู่ใน ก.พ. 69 (800 บาท)'
  );
  assert.match(describeSpeciesDistribution([
    { species: 'ปลาบึก', count: 3 },
    { species: 'ปลาคัง', count: 1 },
  ], 'ทุกปี'), /ชนิดปลา ปลาบึก พบมากที่สุด 3 ตัว คิดเป็น 75%/);
  assert.match(describeCatchByMethod([{ method: 'อวน', count: 2 }], 'ทุกปี'), /วิธี อวน มีจำนวนรายการสูงสุด 2 ครั้ง/);
  assert.match(describeCatchByWaterSource([{ source: 'แก่ง', count: 2 }], 'ทุกปี'), /แหล่งน้ำ แก่ง มีจำนวนรายการสูงสุด 2 ครั้ง/);
  assert.match(describeRareFish([
    { species: 'a', displayName: 'ปลา ก', iucnStatus: 'EN', yearData: { 2568: 2 } },
    { species: 'b', displayName: 'ปลา ข', iucnStatus: 'VU', yearData: { 2568: 1 } },
  ], 'ปี พ.ศ. 2568'), /ปลา ข \[VU\].*น้อยที่สุด 1 ตัว/);
});

test('chart descriptions clarify units, scope, and single-year axis', () => {
  // ข้อ 1+2: กราฟชนิดปลานับ "ตัว" และไม่รวมกุ้ง — ต้องบอกว่าต่างจากการ์ดน้ำหนักรวม
  assert.match(
    describeSpeciesDistribution([{ species: 'ปลาบึก', count: 3 }], 'ทุกปี'),
    /นับเป็นจำนวนตัว.*ไม่รวมกุ้ง.*ไม่เท่ากับการ์ดน้ำหนักรวม/
  );
  // ข้อ 2: วิธีจับ/แหล่งน้ำ นับ "ครั้ง (record)" ไม่ใช่จำนวนตัว
  assert.match(describeCatchByMethod([{ method: 'อวน', count: 2 }], 'ทุกปี'), /1 บันทึก = 1 ครั้ง.*ไม่ใช่จำนวนตัวปลา/);
  assert.match(describeCatchByWaterSource([{ source: 'แก่ง', count: 2 }], 'ทุกปี'), /1 บันทึก = 1 ครั้ง.*ไม่ใช่จำนวนตัวปลา/);
  // ข้อ 4: มีข้อมูลปีเดียว → ต้องมีหมายเหตุแกนปีเดียว; หลายปี → ไม่มีหมายเหตุนี้
  assert.match(
    describeRareFish([{ species: 'a', displayName: 'ปลา ก', iucnStatus: 'EN', yearData: { 2569: 2 } }], 'ปี พ.ศ. 2569'),
    /แสดงปีเดียว/
  );
  assert.doesNotMatch(
    describeRareFish([{ species: 'a', displayName: 'ปลา ก', iucnStatus: 'EN', yearData: { 2568: 2, 2569: 1 } }], 'ทุกปี'),
    /แสดงปีเดียว/
  );
});

test('chart descriptions explain empty data', () => {
  assert.match(describeMonthlyTrends([], 'ทุกปี'), /ยังไม่มีข้อมูล/);
  assert.match(describeSpeciesDistribution([], 'ทุกปี'), /ยังไม่มีข้อมูล/);
  assert.match(describeRareFish([], 'ทุกปี'), /ยังไม่พบ/);
});

test('analytics year options start with the primary study year 2569', () => {
  assert.equal(ANALYTICS_START_BE_YEAR, 2569);
});

test('monthly ranges use stable calendar strings without UTC date shifting', () => {
  assert.deepEqual(getAnalyticsDateRange(9, 2569), {
    minDate: '2026-09-01',
    maxDate: '2026-10-01',
  });
  assert.deepEqual(getAnalyticsDateRange(12, 2569), {
    minDate: '2026-12-01',
    maxDate: '2027-01-01',
  });
});

test('whole-year and previous-period ranges are correct across year boundaries', () => {
  assert.deepEqual(getAnalyticsDateRange(0, 2568), {
    minDate: '2025-01-01',
    maxDate: '2026-01-01',
  });
  assert.deepEqual(getPreviousAnalyticsDateRange(0, 2568), {
    minDate: '2024-01-01',
    maxDate: '2025-01-01',
  });
  assert.deepEqual(getPreviousAnalyticsDateRange(1, 2569), {
    minDate: '2025-12-01',
    maxDate: '2026-01-01',
  });
});

test('Bangkok calendar bucketing handles UTC timestamps at month boundaries', () => {
  const firstHourInBangkok = new Date('2026-08-31T18:00:00.000Z');
  assert.equal(bangkokDateKey(firstHourInBangkok), '2026-09-01');
  assert.deepEqual(bangkokYearMonthParts(firstHourInBangkok), { year: 2026, month: 9 });
  assert.equal(
    recordMatchesAnalyticsRange(
      { date: firstHourInBangkok },
      '2026-09-01',
      '2026-10-01'
    ),
    true
  );
});

test('date filtering supports catchDate/date/timestamp and an exclusive upper bound', () => {
  assert.equal(recordMatchesAnalyticsRange(
    { catchDate: '2026-09-30T16:59:59.999Z' },
    '2026-09-01',
    '2026-10-01'
  ), true);
  assert.equal(recordMatchesAnalyticsRange(
    { timestamp: '2026-09-30T17:00:00.000Z' },
    '2026-09-01',
    '2026-10-01'
  ), false);
  assert.equal(recordMatchesAnalyticsRange({}, '2026-09-01', '2026-10-01'), false);
});
