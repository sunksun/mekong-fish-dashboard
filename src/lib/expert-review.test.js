import test from 'node:test';
import assert from 'node:assert/strict';
import { buildNameIndex, matchTaxon, collectRows, toCsv, parseCsv, planFromRow } from './expert-review.js';

const species = [
  { scientific_name: 'Probarbus jullieni', thai_name: 'ปลายี่สกทอง', local_name: 'ปลาเอิน, ยี่สก' },
  { scientific_name: 'Pangasius larnaudii', thai_name: 'ปลาเทพา' },
];
const idx = buildNameIndex(species);

test('matches catalogue and fallback names, ignoring the ปลา prefix', () => {
  assert.equal(matchTaxon({ name: 'ยี่สกทอง' }, idx), 'Probarbus jullieni');
  assert.equal(matchTaxon({ name: 'ปลาเอิน' }, idx), 'Probarbus jullieni');
  assert.equal(matchTaxon({ name: 'หมากผาง' }, idx), 'Tenualosa thibaudeaui');
  assert.equal(matchTaxon({ name: 'ปลาเทพา' }, idx), null);
});

test('collectRows keeps only photographed target entries, no fisher fields', () => {
  const recs = [
    { id: 'r1', data: { date: '2026-03-02', location: { spotName: 'แก่งคุดคู้' }, fisherInfo: { name: 'X', phone: '08' },
      fishList: [{ name: 'ยี่สกทอง', photo: 'https://p/1.jpg', count: 1, weight: 3.2 }, { name: 'ยี่สกทอง' }, { name: 'ปลาเทพา', photo: 'https://p/2.jpg' }] } },
    { id: 'r2', data: { date: '2026-01-05', fishList: [{ name: 'เสือตอลายเล็ก', photo: 'https://p/3.jpg', verificationStatus: 'verified' }] } },
  ];
  const rows = collectRows(recs, idx, (d) => d);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map((r) => r.photo_id), ['P001', 'P002']);
  assert.equal(rows[0].expected_scientific, 'Probarbus jullieni');   // taxon order first
  assert.equal(rows[1].current_status, 'verified');
  assert.ok(!JSON.stringify(rows).includes('phone') && !JSON.stringify(rows).includes('"X"'));
});

test('CSV round-trips Thai text, commas and quotes', () => {
  const rows = [{ photo_id: 'P001', note: 'ครีบ, "หาง"', record_id: 'r1', fish_index: 0 }];
  const back = parseCsv(toCsv(rows));
  assert.equal(back[0].note, 'ครีบ, "หาง"');
  assert.equal(back[0].fish_index, '0');
});

test('planFromRow maps results and validates', () => {
  assert.deepEqual(planFromRow({ photo_id: 'P1', result: '' }), { skip: true });
  assert.equal(planFromRow({ photo_id: 'P1', result: 'confirmed', record_id: 'r', fish_index: '2' }).verificationStatus, 'verified');
  assert.equal(planFromRow({ photo_id: 'P1', result: 'unidentifiable', record_id: 'r', fish_index: '0' }).verificationStatus, 'uncertain');
  const c = planFromRow({ photo_id: 'P1', result: 'corrected', corrected_name: 'ยี่สกเจ็ดขีด', record_id: 'r', fish_index: '0' });
  assert.equal(c.name, 'ยี่สกเจ็ดขีด');
  assert.ok(planFromRow({ photo_id: 'P1', result: 'corrected', record_id: 'r', fish_index: '0' }).error);
  assert.ok(planFromRow({ photo_id: 'P1', result: 'maybe', record_id: 'r', fish_index: '0' }).error);
});
