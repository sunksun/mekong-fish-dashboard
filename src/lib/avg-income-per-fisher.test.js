import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bangkokYearMonth,
  extractRecordDate,
  computeAvgIncomePerFisherBeforeCurrentMonth,
} from './avg-income-per-fisher.js';

const REF = new Date('2026-09-03T04:00:00Z'); // 2026-09-03 11:00 Bangkok

function verifiedRecord({ id = 'u1', date, price = 50, weight = 10 }) {
  return {
    verified: true,
    userId: id,
    catchDate: date,
    fishList: [{ price, weight }],
  };
}

test('excludes records from the current month (Bangkok time)', () => {
  const records = [verifiedRecord({ date: '2026-09-01T00:00:00Z' })]; // Sep = current month
  const { avgIncomePerFisher, fisherCount } = computeAvgIncomePerFisherBeforeCurrentMonth(records, REF);
  assert.equal(fisherCount, 0);
  assert.equal(avgIncomePerFisher, 0);
});

test('includes previous month and older months', () => {
  const records = [
    verifiedRecord({ id: 'u1', date: '2026-08-15T00:00:00Z', price: 50, weight: 10 }), // 500
    verifiedRecord({ id: 'u2', date: '2026-01-01T00:00:00Z', price: 20, weight: 5 }),  // 100
  ];
  const { totalIncome, fisherCount, avgIncomePerFisher } = computeAvgIncomePerFisherBeforeCurrentMonth(records, REF);
  assert.equal(totalIncome, 600);
  assert.equal(fisherCount, 2);
  assert.equal(avgIncomePerFisher, 300);
});

test('counts the same fisher only once even across multiple qualifying records', () => {
  const records = [
    verifiedRecord({ id: 'u1', date: '2026-08-01T00:00:00Z', price: 50, weight: 10 }), // 500
    verifiedRecord({ id: 'u1', date: '2026-07-01T00:00:00Z', price: 20, weight: 5 }),  // 100
  ];
  const { totalIncome, fisherCount, avgIncomePerFisher } = computeAvgIncomePerFisherBeforeCurrentMonth(records, REF);
  assert.equal(totalIncome, 600);
  assert.equal(fisherCount, 1);
  assert.equal(avgIncomePerFisher, 600);
});

test('prefers fisherInfo.id over userId when both present', () => {
  const records = [
    { verified: true, fisherInfo: { id: 'fisher-A' }, userId: 'user-B', catchDate: '2026-08-01T00:00:00Z', fishList: [{ price: 10, weight: 1 }] },
    { verified: true, fisherInfo: { id: 'fisher-A' }, userId: 'user-C', catchDate: '2026-07-01T00:00:00Z', fishList: [{ price: 10, weight: 1 }] },
  ];
  const { fisherCount } = computeAvgIncomePerFisherBeforeCurrentMonth(records, REF);
  assert.equal(fisherCount, 1); // same fisherInfo.id despite different userId
});

test('skips records with no fisherInfo.id and no userId', () => {
  const records = [
    { verified: true, catchDate: '2026-08-01T00:00:00Z', fishList: [{ price: 100, weight: 10 }] }, // no id at all
    verifiedRecord({ id: 'u1', date: '2026-08-01T00:00:00Z', price: 50, weight: 10 }),
  ];
  const { totalIncome, fisherCount } = computeAvgIncomePerFisherBeforeCurrentMonth(records, REF);
  assert.equal(totalIncome, 500); // only u1's record counted
  assert.equal(fisherCount, 1);
});

test('skips unverified records', () => {
  const records = [
    { ...verifiedRecord({ id: 'u1', date: '2026-08-01T00:00:00Z' }), verified: false },
    { userId: 'u2', catchDate: '2026-08-01T00:00:00Z', fishList: [{ price: 50, weight: 10 }] }, // no verified field
  ];
  const { totalIncome, fisherCount } = computeAvgIncomePerFisherBeforeCurrentMonth(records, REF);
  assert.equal(totalIncome, 0);
  assert.equal(fisherCount, 0);
});

test('computes price × weight correctly for a single record', () => {
  const records = [verifiedRecord({ id: 'u1', date: '2026-08-01T00:00:00Z', price: 80, weight: 3 })];
  const { totalIncome } = computeAvgIncomePerFisherBeforeCurrentMonth(records, REF);
  assert.equal(totalIncome, 240);
});

test('supports string-typed price/weight', () => {
  const records = [verifiedRecord({ id: 'u1', date: '2026-08-01T00:00:00Z', price: '50', weight: '10' })];
  const { totalIncome } = computeAvgIncomePerFisherBeforeCurrentMonth(records, REF);
  assert.equal(totalIncome, 500);
});

test('price="0" yields zero income for that item, no throw', () => {
  const records = [verifiedRecord({ id: 'u1', date: '2026-08-01T00:00:00Z', price: '0', weight: '10' })];
  const { totalIncome, fisherCount, avgIncomePerFisher } = computeAvgIncomePerFisherBeforeCurrentMonth(records, REF);
  assert.equal(totalIncome, 0);
  assert.equal(fisherCount, 1); // fisher still counted (record qualifies), income is 0
  assert.equal(avgIncomePerFisher, 0);
});

test('no qualifying data → average is 0, not NaN/Infinity', () => {
  const { avgIncomePerFisher, totalIncome, fisherCount } = computeAvgIncomePerFisherBeforeCurrentMonth([], REF);
  assert.equal(avgIncomePerFisher, 0);
  assert.equal(totalIncome, 0);
  assert.equal(fisherCount, 0);
  assert.ok(Number.isFinite(avgIncomePerFisher));
});

test('handles missing/invalid price, weight, fishList without throwing', () => {
  const records = [
    { verified: true, userId: 'u1', catchDate: '2026-08-01T00:00:00Z' }, // no fishList
    { verified: true, userId: 'u2', catchDate: '2026-08-01T00:00:00Z', fishList: [{}] }, // no price/weight
    { verified: true, userId: 'u3', catchDate: '2026-08-01T00:00:00Z', fishList: null },
  ];
  assert.doesNotThrow(() => computeAvgIncomePerFisherBeforeCurrentMonth(records, REF));
  const { totalIncome, fisherCount } = computeAvgIncomePerFisherBeforeCurrentMonth(records, REF);
  assert.equal(totalIncome, 0);
  assert.equal(fisherCount, 3);
});

test('skips records with unparseable dates', () => {
  const records = [
    { verified: true, userId: 'u1', catchDate: 'not-a-date', fishList: [{ price: 50, weight: 10 }] },
    { verified: true, userId: 'u2', fishList: [{ price: 50, weight: 10 }] }, // no date field at all
  ];
  const { totalIncome, fisherCount } = computeAvgIncomePerFisherBeforeCurrentMonth(records, REF);
  assert.equal(totalIncome, 0);
  assert.equal(fisherCount, 0);
});

// ── Bangkok month-boundary correctness ──────────────────────────────────────

test('bangkokYearMonth: UTC late-evening on the last day of a month rolls to next month in Bangkok', () => {
  // 2026-08-31 18:00 UTC = 2026-09-01 01:00 Bangkok (+7)
  const d = new Date('2026-08-31T18:00:00Z');
  assert.equal(bangkokYearMonth(d), '2026-09');
});

test('bangkokYearMonth: UTC early-morning on the 1st is still previous month in Bangkok is false when +7 pushes into new month', () => {
  // 2026-08-01 00:30 UTC = 2026-08-01 07:30 Bangkok → still August
  const d = new Date('2026-08-01T00:30:00Z');
  assert.equal(bangkokYearMonth(d), '2026-08');
});

test('a record timestamped just after Bangkok month rollover is excluded from "previous month" when reference is also right after rollover', () => {
  // Reference: 2026-09-01 00:30 UTC = 2026-09-01 07:30 Bangkok → current month = 2026-09
  const ref = new Date('2026-09-01T00:30:00Z');
  // Record: 2026-08-31 18:00 UTC = 2026-09-01 01:00 Bangkok → already September in Bangkok
  const records = [verifiedRecord({ id: 'u1', date: '2026-08-31T18:00:00Z', price: 50, weight: 10 })];
  const { totalIncome, fisherCount } = computeAvgIncomePerFisherBeforeCurrentMonth(records, ref);
  assert.equal(totalIncome, 0);
  assert.equal(fisherCount, 0);
});

// ── extractRecordDate fallback order & Timestamp support ───────────────────

test('extractRecordDate: falls back catchDate || date || timestamp', () => {
  assert.equal(extractRecordDate({ date: '2026-01-01T00:00:00Z' }).getUTCFullYear(), 2026);
  assert.equal(extractRecordDate({ timestamp: '2025-01-01T00:00:00Z' }).getUTCFullYear(), 2025);
  assert.equal(
    extractRecordDate({ catchDate: '2026-06-01T00:00:00Z', date: '2020-01-01T00:00:00Z' }).getUTCFullYear(),
    2026
  );
});

test('extractRecordDate: supports Firestore Timestamp-like objects with toDate()', () => {
  const fakeTimestamp = { toDate: () => new Date('2026-05-01T00:00:00Z') };
  const d = extractRecordDate({ catchDate: fakeTimestamp });
  assert.equal(d.getUTCFullYear(), 2026);
  assert.equal(d.getUTCMonth(), 4);
});

test('extractRecordDate: returns null for missing or invalid dates', () => {
  assert.equal(extractRecordDate({}), null);
  assert.equal(extractRecordDate({ catchDate: 'not-a-date' }), null);
  assert.equal(extractRecordDate(null), null);
});
