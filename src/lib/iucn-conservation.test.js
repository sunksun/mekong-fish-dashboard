import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  IUCN_BOOK_COUNTS,
  normalizeIucnStatus,
  isThreatenedStatus,
  speciesDedupeKey,
  countUniqueSpeciesByStatus,
  isRealPhotoUrl,
  createPhotoUrlCollector,
  comparePhotoFirstThenThaiName,
  sortIucnSpeciesForDisplay,
  formatIucnStripCaption,
} from './iucn-conservation.js';

test('book counts match the field guide: CR 5, EN 8, VU 15', () => {
  assert.deepEqual(IUCN_BOOK_COUNTS, { CR: 5, EN: 8, VU: 15 });
});

test('normalizeIucnStatus trims and uppercases', () => {
  assert.equal(normalizeIucnStatus('cr'), 'CR');
  assert.equal(normalizeIucnStatus(' CR '), 'CR');
  assert.equal(normalizeIucnStatus('en'), 'EN');
});

test('normalizeIucnStatus returns empty string for non-strings', () => {
  assert.equal(normalizeIucnStatus(null), '');
  assert.equal(normalizeIucnStatus(undefined), '');
  assert.equal(normalizeIucnStatus(42), '');
});

test('isThreatenedStatus is true only for CR/EN/VU regardless of case/whitespace', () => {
  assert.equal(isThreatenedStatus('cr'), true);
  assert.equal(isThreatenedStatus(' en '), true);
  assert.equal(isThreatenedStatus('VU'), true);
  assert.equal(isThreatenedStatus('NT'), false);
  assert.equal(isThreatenedStatus('DD'), false);
  assert.equal(isThreatenedStatus(''), false);
});

test('speciesDedupeKey prefers scientific_name when present', () => {
  const key = speciesDedupeKey({ scientific_name: 'Pangasius sanitwongsei', thai_name: 'ปลาบึก' });
  assert.equal(key, 'sci:pangasius sanitwongsei');
});

test('speciesDedupeKey falls back to thai_name when scientific_name is missing', () => {
  const key = speciesDedupeKey({ thai_name: 'ปลาบึก' });
  assert.equal(key, 'th:ปลาบึก');
});

test('speciesDedupeKey falls back to common_name_thai when thai_name is missing', () => {
  const key = speciesDedupeKey({ common_name_thai: 'ปลาสวาย' });
  assert.equal(key, 'th:ปลาสวาย');
});

test('speciesDedupeKey returns null when no identifying field is present', () => {
  assert.equal(speciesDedupeKey({}), null);
  assert.equal(speciesDedupeKey({ scientific_name: '   ' }), null);
});

test('speciesDedupeKey dedupes scientific names differing only by case or whitespace', () => {
  const keyA = speciesDedupeKey({ scientific_name: 'Pangasius  sanitwongsei' });
  const keyB = speciesDedupeKey({ scientific_name: 'pangasius sanitwongsei ' });
  assert.equal(keyA, keyB);
});

test('countUniqueSpeciesByStatus counts unique species per status', () => {
  const docs = [
    { iucn_status: 'CR', scientific_name: 'Pangasius sanitwongsei' },
    { iucn_status: 'cr', scientific_name: 'pangasius sanitwongsei' }, // duplicate (case-insensitive)
    { iucn_status: 'CR', thai_name: 'ปลาบึก 2' },
    { iucn_status: 'EN', thai_name: 'ปลาอีกชนิด' },
    { iucn_status: 'LC', thai_name: 'ไม่นับ' }, // not threatened
  ];
  const result = countUniqueSpeciesByStatus(docs);
  assert.equal(result.CR, 2);
  assert.equal(result.EN, 1);
  assert.equal(result.VU, 0);
});

test('countUniqueSpeciesByStatus skips records with no identifying name', () => {
  const docs = [
    { iucn_status: 'CR' }, // no name at all
    { iucn_status: 'CR', scientific_name: '' },
  ];
  const result = countUniqueSpeciesByStatus(docs);
  assert.equal(result.CR, 0);
});

test('countUniqueSpeciesByStatus reads conservation_status as a fallback field', () => {
  const docs = [{ conservation_status: 'vu', thai_name: 'ปลา ก' }];
  const result = countUniqueSpeciesByStatus(docs);
  assert.equal(result.VU, 1);
});

test('isRealPhotoUrl accepts non-empty strings only', () => {
  assert.equal(isRealPhotoUrl('https://example.com/a.jpg'), true);
  assert.equal(isRealPhotoUrl(''), false);
  assert.equal(isRealPhotoUrl('   '), false);
  assert.equal(isRealPhotoUrl(null), false);
  assert.equal(isRealPhotoUrl(undefined), false);
  assert.equal(isRealPhotoUrl(123), false);
});

test('createPhotoUrlCollector dedupes identical URLs added multiple times', () => {
  const collector = createPhotoUrlCollector();
  collector.add('https://example.com/a.jpg');
  collector.add('https://example.com/a.jpg'); // same URL from another source
  collector.add('https://example.com/b.jpg');
  assert.equal(collector.size, 2);
});

test('createPhotoUrlCollector ignores empty/placeholder-like non-string values', () => {
  const collector = createPhotoUrlCollector();
  collector.add('');
  collector.add(null);
  collector.add(undefined);
  assert.equal(collector.size, 0);
});

test('createPhotoUrlCollector.addAll adds every valid URL from an array', () => {
  const collector = createPhotoUrlCollector();
  collector.addAll(['https://example.com/a.jpg', '', 'https://example.com/b.jpg', null]);
  assert.equal(collector.size, 2);
});

test('createPhotoUrlCollector.addAll is a no-op for non-array input', () => {
  const collector = createPhotoUrlCollector();
  collector.addAll(null);
  collector.addAll(undefined);
  assert.equal(collector.size, 0);
});

test('comparePhotoFirstThenThaiName sorts photo species before non-photo species', () => {
  const a = { hasPhoto: false, thai_name: 'ก' };
  const b = { hasPhoto: true, thai_name: 'ฮ' };
  assert.ok(comparePhotoFirstThenThaiName(a, b) > 0); // a (no photo) sorts after b (has photo)
  assert.ok(comparePhotoFirstThenThaiName(b, a) < 0);
});

test('comparePhotoFirstThenThaiName sorts by Thai locale name within the same photo group', () => {
  const a = { hasPhoto: true, thai_name: 'กระบอก' };
  const b = { hasPhoto: true, thai_name: 'ฉลาม' };
  assert.ok(comparePhotoFirstThenThaiName(a, b) < 0);
});

test('sortIucnSpeciesForDisplay does not mutate the original array', () => {
  const original = [
    { hasPhoto: false, thai_name: 'ฮ' },
    { hasPhoto: true, thai_name: 'ก' },
  ];
  const originalCopy = [...original];
  const sorted = sortIucnSpeciesForDisplay(original);
  assert.deepEqual(original, originalCopy); // unchanged
  assert.notEqual(sorted, original); // new array
  assert.equal(sorted[0].thai_name, 'ก'); // photo-first
});

test('sortIucnSpeciesForDisplay produces a stable full ordering: photo-first, then Thai name', () => {
  const list = [
    { hasPhoto: false, thai_name: 'ฮ' },
    { hasPhoto: true, thai_name: 'ฉลาม' },
    { hasPhoto: false, thai_name: 'ก' },
    { hasPhoto: true, thai_name: 'กระบอก' },
  ];
  const sorted = sortIucnSpeciesForDisplay(list);
  assert.deepEqual(sorted.map(s => s.thai_name), ['กระบอก', 'ฉลาม', 'ก', 'ฮ']);
});

test('formatIucnStripCaption uses a hyphen, not a middle dot', () => {
  assert.equal(formatIucnStripCaption(5, 3), '(ในฐานข้อมูลชนิดปลา 5 ชนิด - มีภาพ 3 ภาพ)');
});

test('formatIucnStripCaption handles zero photos', () => {
  assert.equal(formatIucnStripCaption(5, 0), '(ในฐานข้อมูลชนิดปลา 5 ชนิด - มีภาพ 0 ภาพ)');
});
