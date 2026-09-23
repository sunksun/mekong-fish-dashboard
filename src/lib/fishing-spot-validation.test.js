import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCoordinate, validateSpotCoordinates, MEKONG_BOUNDS } from './fishing-spot-validation.js';

test('parseCoordinate distinguishes blank from 0 and rejects non-numeric', () => {
  assert.equal(parseCoordinate(''), null);
  assert.equal(parseCoordinate(null), null);
  assert.equal(parseCoordinate(undefined), null);
  assert.equal(parseCoordinate('abc'), null);
  assert.equal(parseCoordinate('0'), 0);
  assert.equal(parseCoordinate(0), 0);
  assert.equal(parseCoordinate('17.9'), 17.9);
  assert.equal(parseCoordinate(101.65), 101.65);
});

test('valid Mekong coordinates produce no errors', () => {
  assert.deepEqual(validateSpotCoordinates('17.9', '101.65'), {});
  assert.deepEqual(validateSpotCoordinates(20.5, 105.2), {});
});

test('blank coordinates are flagged as required', () => {
  const e = validateSpotCoordinates('', '');
  assert.match(e.latitude, /กรุณากรอกค่าละติจูด/);
  assert.match(e.longitude, /กรุณากรอกค่าลองติจูด/);
});

test('0,0 is rejected explicitly (would vanish from the map)', () => {
  const e = validateSpotCoordinates('0', '0');
  assert.match(e.latitude, /ต้องไม่เป็น 0/);
  assert.match(e.longitude, /ต้องไม่เป็น 0/);
});

test('out-of-geographic-range values are rejected', () => {
  const e = validateSpotCoordinates('95', '200');
  assert.match(e.latitude, /-90 ถึง 90/);
  assert.match(e.longitude, /-180 ถึง 180/);
});

test('in-range but outside Mekong box is flagged (catches swapped lat/lng)', () => {
  // Bangkok-ish but lng/lat swapped, or a far-away valid coordinate
  const e = validateSpotCoordinates('50', '101.65'); // lat 50 is valid range but far north of Mekong
  assert.match(e.latitude, /นอกพื้นที่แม่น้ำโขง/);
  const e2 = validateSpotCoordinates('17.9', '10'); // lng 10 valid range but far west
  assert.match(e2.longitude, /นอกพื้นที่แม่น้ำโขง/);
});

test('bounds are the documented Thai Mekong box', () => {
  assert.deepEqual(MEKONG_BOUNDS, { minLat: 14, maxLat: 21, minLng: 100, maxLng: 106 });
});
