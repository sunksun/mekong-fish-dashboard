import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bangkokYearMonth,
  bangkokPreviousYearMonth,
  formatThaiYearMonthFull,
  extractRecordDate,
  computeAvgIncomePerFisherForPreviousMonth,
} from './avg-income-per-fisher.js';

const REF = new Date('2026-09-03T04:00:00Z'); // 2026-09-03 11:00 Bangkok → current month 2026-09, previous month 2026-08

function verifiedRecord({ id = 'u1', date, price = 50, weight = 10 }) {
  return {
    verified: true,
    userId: id,
    catchDate: date,
    fishList: [{ price, weight }],
  };
}

test('includes only records from the previous month', () => {
  const records = [verifiedRecord({ date: '2026-08-15T00:00:00Z', price: 50, weight: 10 })]; // Aug = previous month
  const { totalIncome, fisherCount, avgIncomePerFisher } = computeAvgIncomePerFisherForPreviousMonth(records, REF);
  assert.equal(totalIncome, 500);
  assert.equal(fisherCount, 1);
  assert.equal(avgIncomePerFisher, 500);
});

test('excludes records from the current month', () => {
  const records = [verifiedRecord({ date: '2026-09-01T00:00:00Z' })]; // Sep = current month
  const { fisherCount, avgIncomePerFisher } = computeAvgIncomePerFisherForPreviousMonth(records, REF);
  assert.equal(fisherCount, 0);
  assert.equal(avgIncomePerFisher, 0);
});

test('excludes records older than the previous month', () => {
  const records = [verifiedRecord({ date: '2026-07-15T00:00:00Z' })]; // July = too old
  const { fisherCount, avgIncomePerFisher } = computeAvgIncomePerFisherForPreviousMonth(records, REF);
  assert.equal(fisherCount, 0);
  assert.equal(avgIncomePerFisher, 0);
});

test('excludes records with a future date', () => {
  const records = [verifiedRecord({ date: '2026-10-01T00:00:00Z' })]; // future month
  const { fisherCount, avgIncomePerFisher } = computeAvgIncomePerFisherForPreviousMonth(records, REF);
  assert.equal(fisherCount, 0);
  assert.equal(avgIncomePerFisher, 0);
});

test('year boundary: January uses December of the previous year', () => {
  const jan5 = new Date('2027-01-05T04:00:00Z'); // 2027-01-05 11:00 Bangkok
  const records = [
    verifiedRecord({ id: 'u1', date: '2026-12-15T00:00:00Z', price: 50, weight: 10 }), // Dec 2026 → qualifies
    verifiedRecord({ id: 'u2', date: '2027-01-02T00:00:00Z', price: 100, weight: 1 }),  // current month → excluded
  ];
  const { totalIncome, fisherCount, previousMonthKey } = computeAvgIncomePerFisherForPreviousMonth(records, jan5);
  assert.equal(previousMonthKey, '2026-12');
  assert.equal(totalIncome, 500);
  assert.equal(fisherCount, 1);
});

test('counts the same fisher only once within the previous month', () => {
  const records = [
    verifiedRecord({ id: 'u1', date: '2026-08-01T00:00:00Z', price: 50, weight: 10 }), // 500
    verifiedRecord({ id: 'u1', date: '2026-08-20T00:00:00Z', price: 20, weight: 5 }),  // 100
  ];
  const { totalIncome, fisherCount, avgIncomePerFisher } = computeAvgIncomePerFisherForPreviousMonth(records, REF);
  assert.equal(totalIncome, 600);
  assert.equal(fisherCount, 1);
  assert.equal(avgIncomePerFisher, 600);
});

test('prefers fisherInfo.id over userId when both present', () => {
  const records = [
    { verified: true, fisherInfo: { id: 'fisher-A' }, userId: 'user-B', catchDate: '2026-08-01T00:00:00Z', fishList: [{ price: 10, weight: 1 }] },
    { verified: true, fisherInfo: { id: 'fisher-A' }, userId: 'user-C', catchDate: '2026-08-10T00:00:00Z', fishList: [{ price: 10, weight: 1 }] },
  ];
  const { fisherCount } = computeAvgIncomePerFisherForPreviousMonth(records, REF);
  assert.equal(fisherCount, 1); // same fisherInfo.id despite different userId
});

test('skips records with no fisherInfo.id and no userId', () => {
  const records = [
    { verified: true, catchDate: '2026-08-01T00:00:00Z', fishList: [{ price: 100, weight: 10 }] }, // no id at all
    verifiedRecord({ id: 'u1', date: '2026-08-01T00:00:00Z', price: 50, weight: 10 }),
  ];
  const { totalIncome, fisherCount } = computeAvgIncomePerFisherForPreviousMonth(records, REF);
  assert.equal(totalIncome, 500); // only u1's record counted
  assert.equal(fisherCount, 1);
});

test('skips unverified records', () => {
  const records = [
    { ...verifiedRecord({ id: 'u1', date: '2026-08-01T00:00:00Z' }), verified: false },
    { userId: 'u2', catchDate: '2026-08-01T00:00:00Z', fishList: [{ price: 50, weight: 10 }] }, // no verified field
  ];
  const { totalIncome, fisherCount } = computeAvgIncomePerFisherForPreviousMonth(records, REF);
  assert.equal(totalIncome, 0);
  assert.equal(fisherCount, 0);
});

test('computes price × weight correctly for a single record', () => {
  const records = [verifiedRecord({ id: 'u1', date: '2026-08-01T00:00:00Z', price: 80, weight: 3 })];
  const { totalIncome } = computeAvgIncomePerFisherForPreviousMonth(records, REF);
  assert.equal(totalIncome, 240);
});

test('supports string-typed price/weight', () => {
  const records = [verifiedRecord({ id: 'u1', date: '2026-08-01T00:00:00Z', price: '50', weight: '10' })];
  const { totalIncome } = computeAvgIncomePerFisherForPreviousMonth(records, REF);
  assert.equal(totalIncome, 500);
});

test('price="0" yields zero income for that item, no throw', () => {
  const records = [verifiedRecord({ id: 'u1', date: '2026-08-01T00:00:00Z', price: '0', weight: '10' })];
  const { totalIncome, fisherCount, avgIncomePerFisher } = computeAvgIncomePerFisherForPreviousMonth(records, REF);
  assert.equal(totalIncome, 0);
  assert.equal(fisherCount, 1); // fisher still counted (record qualifies), income is 0
  assert.equal(avgIncomePerFisher, 0);
});

test('no qualifying data → average is 0, not NaN/Infinity', () => {
  const { avgIncomePerFisher, totalIncome, fisherCount } = computeAvgIncomePerFisherForPreviousMonth([], REF);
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
  assert.doesNotThrow(() => computeAvgIncomePerFisherForPreviousMonth(records, REF));
  const { totalIncome, fisherCount } = computeAvgIncomePerFisherForPreviousMonth(records, REF);
  assert.equal(totalIncome, 0);
  assert.equal(fisherCount, 3);
});

test('skips records with unparseable or missing dates', () => {
  const records = [
    { verified: true, userId: 'u1', catchDate: 'not-a-date', fishList: [{ price: 50, weight: 10 }] },
    { verified: true, userId: 'u2', fishList: [{ price: 50, weight: 10 }] }, // no date field at all
  ];
  const { totalIncome, fisherCount } = computeAvgIncomePerFisherForPreviousMonth(records, REF);
  assert.equal(totalIncome, 0);
  assert.equal(fisherCount, 0);
});

// ── Bangkok month-boundary correctness ──────────────────────────────────────

test('bangkokYearMonth: UTC late-evening on the last day of a month rolls to next month in Bangkok', () => {
  // 2026-08-31 18:00 UTC = 2026-09-01 01:00 Bangkok (+7)
  const d = new Date('2026-08-31T18:00:00Z');
  assert.equal(bangkokYearMonth(d), '2026-09');
});

test('bangkokYearMonth: UTC early-morning on the 1st is still that day in Bangkok when +7 does not cross a boundary', () => {
  // 2026-08-01 00:30 UTC = 2026-08-01 07:30 Bangkok → still August
  const d = new Date('2026-08-01T00:30:00Z');
  assert.equal(bangkokYearMonth(d), '2026-08');
});

test('a record timestamped just after Bangkok month rollover counts toward the new month, not the old one', () => {
  // Reference: 2026-10-01 00:30 UTC = 2026-10-01 07:30 Bangkok → current month = 2026-10, previous = 2026-09
  const ref = new Date('2026-10-01T00:30:00Z');
  // Record: 2026-08-31 18:00 UTC = 2026-09-01 01:00 Bangkok → already September in Bangkok
  const records = [verifiedRecord({ id: 'u1', date: '2026-08-31T18:00:00Z', price: 50, weight: 10 })];
  const { totalIncome, fisherCount, previousMonthKey } = computeAvgIncomePerFisherForPreviousMonth(records, ref);
  assert.equal(previousMonthKey, '2026-09');
  assert.equal(totalIncome, 500); // counts as September (previous month), not August
  assert.equal(fisherCount, 1);
});

test('bangkokPreviousYearMonth: mid-month reference', () => {
  assert.equal(bangkokPreviousYearMonth(new Date('2026-09-03T04:00:00Z')), '2026-08');
});

test('bangkokPreviousYearMonth: year rollover from January to December', () => {
  assert.equal(bangkokPreviousYearMonth(new Date('2027-01-05T04:00:00Z')), '2026-12');
});

test('formatThaiYearMonthFull: converts "YYYY-MM" to Thai month name + BE year', () => {
  assert.equal(formatThaiYearMonthFull('2026-08'), 'สิงหาคม 2569');
  assert.equal(formatThaiYearMonthFull('2026-12'), 'ธันวาคม 2569');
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

test('verifiedOnly: false counts pending records too (dashboard policy)', () => {
  const records = [
    verifiedRecord({ id: 'u1', date: '2026-08-01T00:00:00Z', price: 50, weight: 10 }),                     // 500
    { ...verifiedRecord({ id: 'u2', date: '2026-08-10T00:00:00Z', price: 30, weight: 10 }), verified: false }, // 300
  ];
  const strict = computeAvgIncomePerFisherForPreviousMonth(records, REF);
  assert.equal(strict.fisherCount, 1);
  assert.equal(strict.avgIncomePerFisher, 500);
  const inclusive = computeAvgIncomePerFisherForPreviousMonth(records, REF, { verifiedOnly: false });
  assert.equal(inclusive.fisherCount, 2);
  assert.equal(inclusive.totalIncome, 800);
  assert.equal(inclusive.avgIncomePerFisher, 400);
});
