import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateNominalCatchIndex,
  calculateNominalCatchIndex,
  getFishingGearEffort,
  parseMeshSizes,
} from './fishing-effort.js';

test('reads total deployed gillnet length without multiplying by panel quantity', () => {
  const effort = getFishingGearEffort({
    fishingGear: { name: 'มอง', details: { length: '280', quantity: '2', meshSize: '7,18' } },
  });
  assert.equal(effort.eligible, true);
  assert.equal(effort.gearName, 'มองซิ่ง');
  assert.equal(effort.totalDeployedLengthMeters, 280);
  assert.equal(effort.lengthUnits100m, 2.8);
  assert.deepEqual(effort.meshSizesCm, [7, 18]);
});

test('calculates the documented sample as a nominal reporting-day index', () => {
  const effort = getFishingGearEffort({ fishingGear: { name: 'มอง', details: { length: 280 } } });
  const result = calculateNominalCatchIndex({ count: 25, weight: 2.4, effort });
  assert.ok(Math.abs(result.countPer100mDay - 8.9285714286) < 1e-9);
  assert.ok(Math.abs(result.kgPer100mDay - 0.8571428571) < 1e-9);
});

test('missing length and non-gillnet gear are not eligible', () => {
  assert.equal(getFishingGearEffort({ fishingGear: { name: 'มอง', details: {} } }).eligible, false);
  assert.equal(getFishingGearEffort({ fishingGear: { name: 'เบ็ด', details: { length: 280 } } }).eligible, false);
});

test('zero catch remains zero and is not converted to missing', () => {
  assert.deepEqual(
    calculateNominalCatchIndex({ count: 0, weight: 0, effort: getFishingGearEffort({ fishingGear: { name: 'มอง', details: { length: 100 } } }) }),
    { countPer100mDay: 0, kgPer100mDay: 0 }
  );
});

test('aggregate index uses ratio of sums', () => {
  assert.deepEqual(aggregateNominalCatchIndex({ count: 30, weight: 6, lengthUnits100m: 5 }), {
    countPer100mDay: 6,
    kgPer100mDay: 1.2,
  });
});

test('mesh sizes support arrays and delimited legacy strings', () => {
  assert.deepEqual(parseMeshSizes('7,18'), [7, 18]);
  assert.deepEqual(parseMeshSizes([7, '18', 7, '']), [7, 18]);
  assert.deepEqual(parseMeshSizes([{ value: 7, unit: 'cm' }, { value: 18, unit: 'cm' }]), [7, 18]);
});
