import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FISHING_RECORD_WATER_SOURCES,
  buildFishSpeciesOptions,
  getThailandTodayDateKey,
  parseFishLengthRange,
  validateFishingRecordDataset,
  parseThailandCatchDate,
} from './fishing-record-create.js';

test('water sources match the researcher form choices', () => {
  assert.deepEqual(FISHING_RECORD_WATER_SOURCES, [
    'คก',
    'วัง',
    'หาด',
    'บุ่ง',
    'โซ่',
    'แก่ง',
    'ริมฝั่งโขง',
    'น้ำสาขา/ห้วยสาขา',
    'ดอนทราย',
  ]);
});

test('dataset selection prevents historical dates entering the primary study', () => {
  assert.equal(validateFishingRecordDataset('2026-03-01', 'primary').ok, true);
  assert.equal(validateFishingRecordDataset('2025-12-31', 'primary').ok, false);
  assert.equal(validateFishingRecordDataset('2025-12-31', 'historical').ok, true);
  assert.equal(validateFishingRecordDataset('2026-03-01', '').ok, false);
});

test('Thailand today uses the Bangkok calendar day', () => {
  assert.equal(getThailandTodayDateKey(new Date('2026-09-06T18:00:00Z')), '2026-09-07');
});

test('catch date is stored as Thailand noon and keeps the selected day', () => {
  const result = parseThailandCatchDate('2026-09-07', new Date('2026-09-07T10:00:00Z'));
  assert.equal(result.ok, true);
  assert.equal(result.date.toISOString(), '2026-09-07T05:00:00.000Z');
});

test('catch date accepts the first project day and rejects older/future dates', () => {
  const now = new Date('2026-09-07T10:00:00Z');
  assert.equal(parseThailandCatchDate('2022-01-01', now).ok, true);
  assert.equal(parseThailandCatchDate('2021-12-31', now).ok, false);
  assert.equal(parseThailandCatchDate('2026-09-08', now).ok, false);
  assert.equal(parseThailandCatchDate('2026-02-30', now).ok, false);
});

test('species options include Thai and local names and ignore unusable rows', () => {
  assert.deepEqual(buildFishSpeciesOptions([
    { id: 'b', thai_name: 'บึก', local_name: 'ปลาบึก' },
    { id: 'a', common_name_thai: 'ยี่สกทอง', local_name: 'เอิน' },
    { id: 'empty' },
  ]), [
    { id: 'b', thaiName: 'บึก', localName: 'ปลาบึก', label: 'บึก (ปลาบึก)' },
    { id: 'a', thaiName: 'ยี่สกทอง', localName: 'เอิน', label: 'ยี่สกทอง (เอิน)' },
  ]);
});

test('fish length range is optional but must be a complete valid range when supplied', () => {
  assert.deepEqual(parseFishLengthRange('', ''), { ok: true, minLength: null, maxLength: null });
  assert.deepEqual(parseFishLengthRange('15.5', '20'), { ok: true, minLength: 15.5, maxLength: 20 });
  assert.equal(parseFishLengthRange('15', '').ok, false);
  assert.equal(parseFishLengthRange('0', '20').ok, false);
  assert.equal(parseFishLengthRange('21', '20').ok, false);
});
