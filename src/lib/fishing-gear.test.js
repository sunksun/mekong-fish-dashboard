import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PLAUSIBLE_NET_DEPTH_M,
  getFishingGear,
  isPlausibleNetDepth,
  parseMeshSizes,
  positiveNumberOrNull,
} from './fishing-gear.js';

test('gillnet gear is recognised by any of its recorded names', () => {
  for (const name of ['มอง', 'อวนลอย', 'gill net', 'Gillnet']) {
    assert.equal(getFishingGear({ fishingGear: { name } }).gearFamily, 'gillnet', name);
  }
  for (const name of ['เบ็ดราว', 'ตุ้ม', 'ลอบ', 'แห']) {
    assert.equal(getFishingGear({ fishingGear: { name } }).gearFamily, 'other', name);
  }
});

test('a two-mesh gillnet is named มองซิ่ง', () => {
  const gear = getFishingGear({ fishingGear: { name: 'มอง', details: { meshSize: '7,18' } } });
  assert.equal(gear.gearName, 'มองซิ่ง');
  assert.deepEqual(gear.meshSizesCm, [7, 18]);
});

test('recorded measurements are returned as-is, never converted into an index', () => {
  const gear = getFishingGear({
    fishingGear: { name: 'มอง', details: { length: '280', depth: '1.5', quantity: '2', meshSize: '14' } },
  });
  assert.equal(gear.totalDeployedLengthMeters, 280);
  assert.equal(gear.netDepthMeters, 1.5);
  assert.equal(gear.panelCount, 2);
  // ไม่มีฟิลด์ใดที่เป็นหน่วยความพยายามหรือดัชนีหลงเหลืออยู่
  for (const key of ['lengthUnits100m', 'areaUnits100sqm', 'netAreaSqm', 'eligible', 'areaEligible', 'effortUnit']) {
    assert.equal(key in gear, false, `${key} ต้องไม่มีแล้ว`);
  }
});

test('mesh sizes parse from delimited strings, arrays and {value, unit} objects', () => {
  assert.deepEqual(parseMeshSizes('7,18'), [7, 18]);
  assert.deepEqual(parseMeshSizes('18;7'), [18, 7]);
  assert.deepEqual(parseMeshSizes([7, '18', 7, '']), [7, 18]);
  assert.deepEqual(parseMeshSizes([{ value: 7, unit: 'cm' }, { value: 18, unit: 'cm' }]), [7, 18]);
  assert.deepEqual(parseMeshSizes(null), []);
});

test('missing or non-positive measurements become null, not zero', () => {
  const gear = getFishingGear({ fishingGear: { name: 'มอง', details: { length: '0', depth: '', quantity: -1 } } });
  assert.equal(gear.totalDeployedLengthMeters, null);
  assert.equal(gear.netDepthMeters, null);
  assert.equal(gear.panelCount, null);
  assert.equal(positiveNumberOrNull('abc'), null);
});

test('net depth plausibility is reported for data QC without dropping the value', () => {
  const bad = getFishingGear({ fishingGear: { name: 'มอง', details: { length: 250, depth: 200 } } });
  assert.equal(bad.netDepthMeters, 200, 'ค่าดิบยังอ่านได้');
  assert.equal(bad.netDepthPlausible, false);

  const good = getFishingGear({ fishingGear: { name: 'มอง', details: { depth: 1.2 } } });
  assert.equal(good.netDepthPlausible, true);

  assert.equal(getFishingGear({ fishingGear: { name: 'มอง' } }).netDepthPlausible, null, 'ไม่ได้กรอก ≠ กรอกผิด');
});

test('the plausible depth range matches what the checker script uses', () => {
  assert.deepEqual(PLAUSIBLE_NET_DEPTH_M, { min: 0.3, max: 10 });
  assert.equal(isPlausibleNetDepth(1.2), true);
  assert.equal(isPlausibleNetDepth(0.1), false);
  assert.equal(isPlausibleNetDepth(300), false);
  assert.equal(isPlausibleNetDepth(null), false);
});

test('a record with no gear block does not throw', () => {
  const gear = getFishingGear({});
  assert.equal(gear.gearFamily, 'other');
  assert.equal(gear.gearName, 'ไม่ระบุ');
  assert.deepEqual(gear.meshSizesCm, []);
  assert.equal(getFishingGear(null).gearName, 'ไม่ระบุ');
});
