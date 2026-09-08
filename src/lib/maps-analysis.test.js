import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateSpeciesByFishingSpot,
  buildCatchMonthOptions,
  getFishingRecordMonthKey,
  orderMekongFlowSpots,
} from './maps-analysis.js';

test('horizontal Mekong flow keeps the specified 11-point sequence for right-to-left rendering', () => {
  const names = [
    'บ้านหาดเบี้ย', 'แก่งคุดคู้', 'หาดขวาง', 'แก่งวัดใหญ่', 'กลุ่มแพประมงพื้นบ้าน', 'ห้วยแม่แพง',
    'คกคำ', 'ดอนไข่', 'ดอนเลย', 'ปากเลย', 'บ้านคกมาด',
  ];
  const shuffled = [names[10], names[5], names[0], names[8], names[2], names[7], names[1], names[9], names[4], names[3], names[6]]
    .map((spotName) => ({ id: spotName, spotName }));
  const ordered = orderMekongFlowSpots(shuffled);
  assert.deepEqual(ordered.map((spot) => spot.spotName), names);
});

const spots = [
  { id: 'spot-a', spotName: 'วังปลา' },
  { id: 'spot-b', spotName: 'ดอนทราย' },
];

const records = [
  {
    date: '2026-01-31T18:00:00.000Z', // 1 ก.พ. ในกรุงเทพฯ
    location: { spotId: 'spot-a', spotName: 'ชื่อเก่า' },
    fishList: [{ name: 'ปลาบึก', count: 2 }],
  },
  {
    date: '2026-02-15T05:00:00.000Z',
    location: { spotName: ' ดอนทราย ' },
    fishList: [{ name: 'ปลาคัง', count: 3 }],
  },
];

test('month keys use the Bangkok calendar month', () => {
  assert.equal(getFishingRecordMonthKey(records[0]), '2026-02');
  assert.deepEqual(buildCatchMonthOptions(records), [
    { key: '2026-02', label: 'กุมภาพันธ์ พ.ศ. 2569' },
  ]);
});

test('monthly aggregation prefers spotId and falls back to normalized legacy names', () => {
  const result = aggregateSpeciesByFishingSpot(spots, records, '2026-02');
  assert.deepEqual(result.spotsWithData.map((spot) => spot.id), ['spot-a', 'spot-b']);
  assert.deepEqual(result.speciesMap, {
    'spot-a': [{ name: 'ปลาบึก', count: 2 }],
    'spot-b': [{ name: 'ปลาคัง', count: 3 }],
  });
});

test('a month with no records returns no plotted spots', () => {
  assert.deepEqual(aggregateSpeciesByFishingSpot(spots, records, '2026-03'), {
    spotsWithData: [],
    speciesMap: {},
  });
});
