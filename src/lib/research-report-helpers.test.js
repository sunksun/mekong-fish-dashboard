import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bangkokDayKey,
  buildSpeciesResolver,
  buildWaterLevelAnalysis,
  monthCoverage,
  normalizeDailyWaterLevels,
  numberOrNull,
} from './research-report-helpers.js';

test('Bangkok date keys use UTC+7 calendar boundaries', () => {
  assert.equal(bangkokDayKey(new Date('2025-12-31T20:00:00Z')), '2026-01-01');
});

test('numberOrNull preserves zero and rejects missing or invalid values', () => {
  assert.equal(numberOrNull(0), 0);
  assert.equal(numberOrNull('10.1'), 10.1);
  assert.equal(numberOrNull(''), null);
  assert.equal(numberOrNull('not-a-number'), null);
});

test('daily water normalization keeps newest exact duplicate and preserves missing rain', () => {
  const { records, quality } = normalizeDailyWaterLevels([
    { station: 'เชียงคาน', date: '2026-01-01T00:00:00+07:00', time: '07:00', currentLevel: 10, rainfall: 2, updatedAt: '2026-01-01T08:00:00Z' },
    { station: 'เชียงคาน', date: '2026-01-01T00:00:00+07:00', time: '07:00', currentLevel: 11, rainfall: 3, updatedAt: '2026-01-01T09:00:00Z' },
    { station: 'เชียงคาน', date: '2026-01-02T00:00:00+07:00', time: '07:00', currentLevel: 12, rainfall: null },
  ]);
  assert.equal(quality.exactDuplicatesRemoved, 1);
  assert.equal(records.length, 2);
  assert.equal(records[0].currentLevel, 11);
  assert.equal(records[0].rainfall, 3);
  assert.equal(records[1].rainfall, null);
});

test('water analysis applies Chiang Khan thresholds and calendar-day lag', () => {
  const result = buildWaterLevelAnalysis([
    { station: 'เชียงคาน', date: '2026-01-01T00:00:00+07:00', currentLevel: 14.2, rainfall: 5 },
    { station: 'เชียงคาน', date: '2026-01-03T00:00:00+07:00', currentLevel: 14.6, rainfall: 10 },
    { station: 'เชียงคาน', date: '2026-01-04T00:00:00+07:00', currentLevel: 16, rainfall: 20 },
  ]);
  assert.equal(result.floodRisk.warningCount, 1);
  assert.equal(result.floodRisk.criticalCount, 1);
  assert.equal(result.rainfallLagN.lag1, 1);
  assert.equal(result.rainfallLagN.lag2, 1);
});

test('species resolver canonicalizes unique aliases and refuses ambiguous aliases', () => {
  const resolve = buildSpeciesResolver([
    { id: 'a', thai_name: 'ปลากด', local_name: 'กดเหลือง, เหลือง' },
    { id: 'b', thai_name: 'ปลาอีกชนิด', local_name: 'เหลือง' },
  ]);
  assert.deepEqual(resolve({ name: 'กดเหลือง' }), { speciesId: 'a', name: 'ปลากด' });
  assert.deepEqual(resolve({ speciesId: 'a', name: 'ชื่อสะกดเดิม' }), { speciesId: 'a', name: 'ปลากด' });
  assert.deepEqual(resolve({ name: 'เหลือง' }), { speciesId: null, name: 'เหลือง' });
});

test('month coverage reports calendar gaps and a partial current month', () => {
  assert.deepEqual(monthCoverage(['2026-01', '2026-03'], new Date('2026-03-15T00:00:00+07:00')), {
    observedMonths: 2,
    expectedMonths: 3,
    missingMonths: ['2026-02'],
    currentMonthPartial: true,
    studyYear: '2026',
    studyYearMonths: 3,
    studyYearMissingMonths: ['2026-02'],
  });
});

// ── ตัวหารของความครบถ้วนรายเดือน ────────────────────────────────
test('monthCoverage รายงานตัวหารเทียบกับปีการศึกษา ไม่ใช่แค่ช่วงที่มีข้อมูล', () => {
  // เก็บข้อมูลแค่ มี.ค.–พ.ค. แต่ตอนนี้เป็น ก.ย. แล้ว
  const now = new Date('2026-09-15T05:00:00Z');
  const c = monthCoverage(['2026-03', '2026-04', '2026-05'], now);

  // ตัวหารเดิมบอก 3/3 ซึ่ง "ดูครบ"
  assert.equal(c.observedMonths, 3);
  assert.equal(c.expectedMonths, 3);

  // ตัวหารใหม่เทียบกับ 9 เดือนของปีที่ผ่านมาแล้ว
  assert.equal(c.studyYear, '2026');
  assert.equal(c.studyYearMonths, 9);
  assert.equal(c.studyYearMissingMonths.length, 6);
  assert.deepEqual(c.studyYearMissingMonths,
    ['2026-01', '2026-02', '2026-06', '2026-07', '2026-08', '2026-09']);
});

test('monthCoverage ยังตรวจจับช่องว่างภายในช่วงได้เหมือนเดิม', () => {
  const now = new Date('2026-09-15T05:00:00Z');
  const c = monthCoverage(['2026-03', '2026-05'], now);
  assert.deepEqual(c.missingMonths, ['2026-04']);
  assert.equal(c.expectedMonths, 3);
});

test('monthCoverage กับข้อมูลว่าง', () => {
  const c = monthCoverage([]);
  assert.equal(c.observedMonths, 0);
  assert.equal(c.studyYearMonths, 0);
  assert.deepEqual(c.studyYearMissingMonths, []);
});
