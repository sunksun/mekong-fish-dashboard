import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PLAUSIBLE_MESH_CM,
  UNKNOWN_MESH_KEY,
  hasImplausibleMesh,
  meshStratumKey,
  meshStratumLabel,
} from './mesh-stratification.js';

test('mesh key is order-independent and de-duplicated', () => {
  assert.equal(meshStratumKey([7]), '7');
  assert.equal(meshStratumKey([18, 7]), '7+18');
  assert.equal(meshStratumKey([7, 18]), '7+18');
  assert.equal(meshStratumKey([7, 7, 18]), '7+18');
});

test('missing or invalid mesh sizes fall into a single explicit bucket', () => {
  for (const input of [[], null, undefined, [0], [-3], [NaN], ['']]) {
    assert.equal(meshStratumKey(input), UNKNOWN_MESH_KEY, JSON.stringify(input));
  }
});

test('labels name a two-mesh net "มองซิ่ง" and flag unknowns', () => {
  assert.equal(meshStratumLabel('7'), 'ตา 7 ซม.');
  assert.equal(meshStratumLabel('7+18'), 'มองซิ่ง 7+18 ซม.');
  assert.equal(meshStratumLabel(UNKNOWN_MESH_KEY), 'ไม่ระบุขนาดตา');
  assert.equal(meshStratumLabel(null), 'ไม่ระบุขนาดตา');
});

// ยืนยันโดยผู้ใช้ 2026-09-19: ขนาดตาบันทึกเป็นเซนติเมตรเสมอ ค่า "0.4" ที่เคยโผล่
// จึงเป็นการตกจุดทศนิยมจาก "4" ไม่ใช่ปัญหาหน่วย — ค่าแบบนี้ต้องมองเห็นได้
test('mesh sizes outside the plausible range are flagged', () => {
  assert.equal(hasImplausibleMesh('0.4'), true);
  assert.equal(hasImplausibleMesh('0.5'), true);
  assert.equal(hasImplausibleMesh('60'), true);
  assert.equal(hasImplausibleMesh('4+0.4'), true, 'ชั้นมองซิ่งที่มีค่าน่าสงสัยแม้แค่ค่าเดียวก็ต้องติดธง');
});

test('every mesh size that actually occurs in the dataset passes', () => {
  for (const key of ['2', '2.5', '3.5', '4', '4.7', '7', '14', '18', '18.7', '27', '7+18', '25+40']) {
    assert.equal(hasImplausibleMesh(key), false, key);
  }
});

test('unknown and empty keys are not flagged as implausible', () => {
  assert.equal(hasImplausibleMesh(UNKNOWN_MESH_KEY), false);
  assert.equal(hasImplausibleMesh(null), false);
  assert.equal(hasImplausibleMesh(''), false);
});

test('a flagged stratum says so in its label', () => {
  assert.match(meshStratumLabel('0.4'), /ค่าน่าสงสัย/);
  assert.doesNotMatch(meshStratumLabel('4'), /ค่าน่าสงสัย/);
});

test('the plausible range is exported so the checker script and this module agree', () => {
  assert.deepEqual(PLAUSIBLE_MESH_CM, { min: 1, max: 50 });
});

// ดัชนีการจับรายชั้นถูกถอดออกพร้อมกับดัชนีความพยายามทั้งระบบ
// (ดู docs/FISHING_EFFORT_METHOD.md) — โมดูลนี้ต้องไม่คำนวณอะไรที่หารด้วยความพยายามอีก
test('no effort-normalised helper survives in this module', async () => {
  const mod = await import('./mesh-stratification.js');
  for (const name of ['summarizeMeshStrata', 'dominantMeshStratum', 'compareMeshProfiles']) {
    assert.equal(name in mod, false, `${name} ต้องไม่มีแล้ว`);
  }
});
