import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getFishCommonName, getFishLocalName, formatFishName } from './fish-name-format.js';

test('getFishCommonName prefers thai_name', () => {
  assert.equal(getFishCommonName({ thai_name: 'ปลาสวาย', common_name_thai: 'สวาย', name: 'x' }), 'ปลาสวาย');
});

test('getFishCommonName falls back to common_name_thai then name/species/commonName', () => {
  assert.equal(getFishCommonName({ common_name_thai: 'ปลาสวาย' }), 'ปลาสวาย');
  assert.equal(getFishCommonName({ name: 'ปลาสวาย' }), 'ปลาสวาย');
  assert.equal(getFishCommonName({ species: 'ปลาสวาย' }), 'ปลาสวาย');
  assert.equal(getFishCommonName({ commonName: 'ปลาสวาย' }), 'ปลาสวาย');
});

test('getFishCommonName trims whitespace and handles missing input', () => {
  assert.equal(getFishCommonName({ thai_name: '  ปลาสวาย  ' }), 'ปลาสวาย');
  assert.equal(getFishCommonName(null), '');
  assert.equal(getFishCommonName({}), '');
});

test('getFishLocalName reads local_name or localName', () => {
  assert.equal(getFishLocalName({ local_name: 'ปลาสวายหนัง' }), 'ปลาสวายหนัง');
  assert.equal(getFishLocalName({ localName: 'ปลาสวายหนัง' }), 'ปลาสวายหนัง');
  assert.equal(getFishLocalName({}), '');
  assert.equal(getFishLocalName(null), '');
});

test('formatFishName combines commonName and localName with parentheses', () => {
  assert.equal(formatFishName({ thai_name: 'ปลาสวาย', local_name: 'ปลาสวายหนัง' }), 'ปลาสวาย (ปลาสวายหนัง)');
});

test('formatFishName omits parentheses when localName is missing', () => {
  assert.equal(formatFishName({ thai_name: 'ปลาสวาย' }), 'ปลาสวาย');
});

test('formatFishName omits parentheses when localName equals commonName', () => {
  assert.equal(formatFishName({ thai_name: 'ปลาสวาย', local_name: 'ปลาสวาย' }), 'ปลาสวาย');
});

test('formatFishName falls back to localName alone when commonName is missing', () => {
  assert.equal(formatFishName({ local_name: 'ปลาสวายหนัง' }), 'ปลาสวายหนัง');
});

test('formatFishName returns empty string when neither name is present', () => {
  assert.equal(formatFishName({}), '');
  assert.equal(formatFishName(null), '');
});

test('formatFishName accepts explicit (commonName, localName) string args', () => {
  assert.equal(formatFishName('ปลาสวาย', 'ปลาสวายหนัง'), 'ปลาสวาย (ปลาสวายหนัง)');
  assert.equal(formatFishName('ปลาสวาย', ''), 'ปลาสวาย');
  assert.equal(formatFishName('', 'ปลาสวายหนัง'), 'ปลาสวายหนัง');
});

test('formatFishName reads fishList/fishData shapes (name/species + localName)', () => {
  assert.equal(formatFishName({ name: 'ปลาสวาย', localName: 'ปลาสวายหนัง' }), 'ปลาสวาย (ปลาสวายหนัง)');
  assert.equal(formatFishName({ species: 'ปลาสวาย', localName: 'ปลาสวายหนัง' }), 'ปลาสวาย (ปลาสวายหนัง)');
});
