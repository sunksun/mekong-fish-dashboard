import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchesFishingRecordSearch } from './fishing-record-search.js';

function record(overrides = {}) {
  return {
    fisherName: '',
    location: {},
    fishList: [],
    fishData: [],
    ...overrides,
  };
}

test('empty search term matches everything', () => {
  assert.equal(matchesFishingRecordSearch(record(), ''), true);
  assert.equal(matchesFishingRecordSearch(record(), '   '), true);
});

test('matches fisherName case-insensitively', () => {
  const r = record({ fisherName: 'สมชาย ใจดี' });
  assert.equal(matchesFishingRecordSearch(r, 'สมชาย'), true);
  assert.equal(matchesFishingRecordSearch(r, 'ไม่มี'), false);
});

test('trims leading/trailing whitespace from the search term', () => {
  const r = record({ fisherName: 'สมชาย' });
  assert.equal(matchesFishingRecordSearch(r, '  สมชาย  '), true);
});

test('matches province, district, subDistrict, spotName, waterSource', () => {
  const r = record({
    location: {
      province: 'นครพนม',
      district: 'เมือง',
      subDistrict: 'บ้านผึ้ง',
      spotName: 'แก่งหินขาว',
      waterSource: 'แม่น้ำโขง',
    },
  });
  assert.equal(matchesFishingRecordSearch(r, 'นครพนม'), true);
  assert.equal(matchesFishingRecordSearch(r, 'เมือง'), true);
  assert.equal(matchesFishingRecordSearch(r, 'บ้านผึ้ง'), true);
  assert.equal(matchesFishingRecordSearch(r, 'แก่งหินขาว'), true);
  assert.equal(matchesFishingRecordSearch(r, 'แม่น้ำโขง'), true);
});

test('matches fishList[].name/commonName/localName', () => {
  const byName = record({ fishList: [{ name: 'ปลาสวาย' }] });
  const byCommonName = record({ fishList: [{ commonName: 'ปลาบึก' }] });
  const byLocalName = record({ fishList: [{ localName: 'ปลากด' }] });
  assert.equal(matchesFishingRecordSearch(byName, 'สวาย'), true);
  assert.equal(matchesFishingRecordSearch(byCommonName, 'บึก'), true);
  assert.equal(matchesFishingRecordSearch(byLocalName, 'กด'), true);
});

test('matches fishData[].species/name', () => {
  const bySpecies = record({ fishData: [{ species: 'ปลาเทโพ' }] });
  const byName = record({ fishData: [{ name: 'ปลาช่อน' }] });
  assert.equal(matchesFishingRecordSearch(bySpecies, 'เทโพ'), true);
  assert.equal(matchesFishingRecordSearch(byName, 'ช่อน'), true);
});

test('returns false when nothing matches', () => {
  const r = record({
    fisherName: 'สมชาย',
    location: { province: 'นครพนม' },
    fishList: [{ name: 'ปลาสวาย' }],
  });
  assert.equal(matchesFishingRecordSearch(r, 'ไม่มีอยู่จริง'), false);
});

test('handles missing/null fields without throwing', () => {
  const r = { fisherName: null, location: null, fishList: null, fishData: null };
  assert.equal(matchesFishingRecordSearch(r, 'anything'), false);
  assert.equal(matchesFishingRecordSearch(r, ''), true);
});
