import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CRITICAL_WATER_LEVEL, WARNING_WATER_LEVEL, HEAVY_RAINFALL_MM, buildWaterAlerts,
} from './water-alerts.js';
import { CHIANG_KHAN_THRESHOLDS } from './research-report-helpers.js';

const day = (iso) => new Date(`${iso}T07:00:00+07:00`);
const rec = (id, iso, level, rain = NaN) => ({
  id, date: day(iso), dateLabel: iso, level, rain, station: 'เชียงคาน',
});

test('เกณฑ์แจ้งเตือนตรงกับเกณฑ์ที่รายงานระดับน้ำใช้', () => {
  // บั๊กเดิม: แจ้งเตือนใช้ 14.0 แต่รายงานใช้ 14.5 ทำให้จำนวนวันเตือนสองหน้าไม่ตรงกัน
  assert.equal(WARNING_WATER_LEVEL, CHIANG_KHAN_THRESHOLDS.ALARM_LEVEL);
  assert.equal(CRITICAL_WATER_LEVEL, CHIANG_KHAN_THRESHOLDS.FLOOD_LEVEL);
  assert.equal(HEAVY_RAINFALL_MM, CHIANG_KHAN_THRESHOLDS.HEAVY_RAIN_THRESHOLD);
});

test('ระดับ 14.2 ม. ไม่ใช่เหตุการณ์เตือนอีกต่อไป (ต่ำกว่า 14.5)', () => {
  const alerts = buildWaterAlerts([rec('a', '2026-06-10', 14.2)]);
  assert.equal(alerts.filter(a => a.type === 'water-level').length, 0);
});

test('ระดับ 14.6 ม. เป็นเหตุการณ์เตือน และ 16.1 ม. เป็นวิกฤต', () => {
  const warn = buildWaterAlerts([rec('a', '2026-06-10', 14.6)]);
  assert.equal(warn[0].severity, 'warning');
  const crit = buildWaterAlerts([rec('b', '2026-06-11', 16.1)]);
  assert.equal(crit[0].severity, 'critical');
  assert.ok(crit[0].detail.includes('เชียงคาน'));
});

test('ข้อความเตือนอ้างระดับวิกฤตจากค่าคงที่ ไม่ใช่ตัวเลขฝังในโค้ด', () => {
  const alerts = buildWaterAlerts([rec('a', '2026-06-10', 14.6)]);
  assert.ok(alerts[0].detail.includes(String(CRITICAL_WATER_LEVEL.toFixed(1))));
});

test('น้ำเพิ่มเร็วต้องเป็นบันทึกที่ห่างกัน 3 วันจริง', () => {
  // เรียงใหม่สุดก่อน: 3 บันทึกภายใน 3 วัน → ต้องแจ้งเตือน
  const near = buildWaterAlerts([
    rec('c', '2026-06-12', 13.0),
    rec('b', '2026-06-11', 12.7),
    rec('a', '2026-06-10', 12.3),
  ]);
  const rise = near.find(a => a.title.includes('เพิ่มเร็ว'));
  assert.ok(rise, 'ควรแจ้งเตือนเมื่อระดับเพิ่ม 0.7 ม. ใน 2 วัน');
  assert.ok(rise.title.includes('2 วัน'), `ต้องบอกจำนวนวันจริง: ${rise.title}`);
});

test('ไม่แจ้ง "เพิ่มเร็วใน 3 วัน" เมื่อข้อมูลขาดช่วงเป็นเดือน', () => {
  // บั๊กเดิม: โค้ดสมมติว่า records[2] คือ 3 วันก่อนเสมอ
  const sparse = buildWaterAlerts([
    rec('c', '2026-06-12', 13.0),
    rec('b', '2026-05-20', 12.7),
    rec('a', '2026-04-10', 12.3),
  ]);
  assert.equal(sparse.filter(a => a.title.includes('เพิ่มเร็ว')).length, 0);
});

test('ฝนเกินเกณฑ์จึงแจ้งเตือน', () => {
  assert.equal(buildWaterAlerts([rec('a', '2026-06-10', 10, 50)]).length, 0);
  const heavy = buildWaterAlerts([rec('a', '2026-06-10', 10, 51)]);
  assert.equal(heavy[0].type, 'rainfall');
  assert.equal(heavy[0].severity, 'warning');
  assert.equal(buildWaterAlerts([rec('a', '2026-06-10', 10, 120)])[0].severity, 'critical');
});
