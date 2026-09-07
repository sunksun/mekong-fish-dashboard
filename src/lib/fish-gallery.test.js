import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateFishGalleryData,
  economicQuantityThreshold,
  isEconomicGallerySpecies,
} from './fish-gallery.js';

test('totals every occurrence but retains only real unique photos', () => {
  const records = [
    {
      catchDate: '2026-01-01T00:00:00.000Z',
      fishList: [{ name: 'ปลาทดสอบ', count: 2, weight: 1, price: 50 }],
    },
    {
      date: '2026-01-02T00:00:00.000Z',
      fishList: [{ name: 'ปลาทดสอบ', count: 3, weight: 2, price: 60, photo: 'https://example.com/fish.jpg' }],
    },
    {
      timestamp: '2026-01-03T00:00:00.000Z',
      fishList: [{ name: 'ปลาทดสอบ', count: 1, weight: 0.5, price: 40, photo: 'https://example.com/fish.jpg' }],
    },
  ];

  const [fish] = aggregateFishGalleryData(records);
  assert.equal(fish.quantity, 6);
  assert.equal(fish.weight, 3.5);
  assert.equal(fish.estimatedValue, 190);
  assert.deepEqual(fish.photosWithDates, [
    { url: 'https://example.com/fish.jpg', date: '2026-01-03T00:00:00.000Z' },
  ]);
  assert.equal(fish.latestCatchDate, '2026-01-03T00:00:00.000Z');
});

test('sorts distinct photos from newest to oldest', () => {
  const records = [
    { date: '2026-01-01', fishList: [{ name: 'ปลา', photo: 'old' }] },
    { date: '2026-01-03', fishList: [{ name: 'ปลา', photo: 'new' }] },
    { date: '2026-01-02', fishList: [{ name: 'ปลา', photo: 'middle' }] },
  ];
  const [fish] = aggregateFishGalleryData(records);
  assert.deepEqual(fish.photosWithDates.map(photo => photo.url), ['new', 'middle', 'old']);
});

test('economic classification excludes placeholders but allows กุ้งจ่ม', () => {
  const threshold = economicQuantityThreshold([
    { quantity: 100 }, { quantity: 80 }, { quantity: 20 }, { quantity: 10 }, { quantity: 5 },
  ]);
  assert.equal(threshold, 100);
  assert.equal(isEconomicGallerySpecies({ species: 'ไม่ทราบชื่อปลา', quantity: 200, estimatedValue: 500 }, threshold), false);
  assert.equal(isEconomicGallerySpecies({ species: 'กุ้งจ่ม', quantity: 200, estimatedValue: 500 }, threshold), true);
});
