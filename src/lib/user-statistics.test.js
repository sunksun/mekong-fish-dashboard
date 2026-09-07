import test from 'node:test';
import assert from 'node:assert/strict';
import { Timestamp } from 'firebase/firestore';
import { monthKey, summarizeUsers, summarizeCatches } from './user-statistics.js';

test('activity uses either recent timestamp and excludes invalid/future values', () => {
  const now = new Date('2026-09-07T12:00:00+07:00');
  const result = summarizeUsers([
    { lastActivity: '2020-01-01', lastLogin: Timestamp.fromDate(now) },
    { lastActivity: 'invalid', lastLogin: now.toISOString() },
    { lastLogin: '2027-01-01' }, { lastLogin: null }
  ], now);
  assert.equal(result.activeUsers, 2);
  assert.equal(result.totalUsers, 4);
  assert.equal(result.growthRate, null);
});
test('Thai month boundaries include last millisecond and exclude next month', () => {
  assert.equal(monthKey('2026-08-31T16:59:59.999Z'), '2026-08');
  assert.equal(monthKey('2026-08-31T17:00:00.000Z'), '2026-09');
  const users = [{ id: 'f', name: 'F', role: 'fisher' }];
  const records = ['2026-08-31T16:59:59.999Z', '2026-08-31T17:00:00Z'].map(catchDate => ({userId:'f', verified:true, catchDate}));
  const result = summarizeCatches(users, records, '2026-08');
  assert.equal(result.fishersData[0].recordCountMonth, 1);
  assert.equal(result.fishersData[0].recordCountTotal, 2);
});
test('reconciliation accounts for all records without reassigning owners', () => {
  const result = summarizeCatches([{id:'f', role:'fisher'}, {id:'a', role:'admin'}], [
    {userId:'f', verified:true, date:'2026-08-01'},
    {userId:'f', verified:true, catchDate:'invalid'},
    {userId:'a', verified:true}, {userId:'missing', verified:true},
    {verified:true}, {userId:'f', verified:false}
  ], '2026-08');
  assert.deepEqual(result.audit, {all:6, included:2, invalidDate:1, missingUser:2, otherRole:1, unverified:1});
  assert.equal(result.fishersData[0].recordCountMonth, 1);
});
test('new users handles year rollover, excludes future dates, and preserves zero growth', () => {
  const result = summarizeUsers([{createdAt:'2025-12-31'}, {createdAt:'2026-01-01'}, {createdAt:'2026-01-31'}], new Date('2026-01-07'));
  assert.equal(result.newUsersThisMonth, 1);
  assert.equal(result.growthRate, 0);
});
