import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  parseFishCount, parseFishWeight, isExcludedCorpusSpecies, CORPUS_EXCLUDED_SPECIES, sumFishListWeights,
  dedupeWaterLevelsByDay, summarizeWaterLevelMonths, WATER_QUALITY_PARAM_FORMATS, formatParamStatLine,
} from './corpus-stats.js';
import { isExcludedOrPlaceholder } from '../firestore-helpers.js';
import { computeCatchReference } from '../evaluation-reference.js';

const snapshot = JSON.parse(fs.readFileSync(new URL('../../../docs/evaluation/snapshots/gold-2026-11-26.json', import.meta.url)));
const primary = snapshot.collections.fishingRecords.documents
  .filter(r => r.studyDataset !== 'historical' && r.day >= snapshot.primaryCatchFrom && r.day <= snapshot.cutoff);
const embeddingsSource = fs.readFileSync(new URL('../../scripts/build-embeddings.js', import.meta.url), 'utf8');

test('parseFishCount returns 0 for blank / non-numeric / negative values, never a default 1', () => {
  assert.equal(parseFishCount(''), 0);
  assert.equal(parseFishCount('   '), 0);
  assert.equal(parseFishCount(null), 0);
  assert.equal(parseFishCount(undefined), 0);
  assert.equal(parseFishCount('abc'), 0);
  assert.equal(parseFishCount('7abc'), 0);
  assert.equal(parseFishCount(NaN), 0);
  assert.equal(parseFishCount(-3), 0);
  assert.equal(parseFishCount('0'), 0); // parseInt('0') || 1 used to give 1
  assert.equal(parseFishCount('12'), 12);
  assert.equal(parseFishCount(' 1,200 '), 1200);
  assert.equal(parseFishCount(5), 5);
});

test('B02: น้ำฝาย count from raw fishList counts is 7,463 (old parseInt||1 logic gave 7,464)', () => {
  let fixed = 0, legacy = 0;
  for (const r of primary) for (const f of r.fishList || []) {
    if (f.name !== 'น้ำฝาย') continue;
    fixed += parseFishCount(f.rawCount);
    legacy += typeof f.rawCount === 'number' ? f.rawCount : (parseInt(f.rawCount) || 1);
  }
  assert.equal(fixed, 7463);
  assert.equal(legacy, 7464);
  assert.equal(fixed, computeCatchReference(snapshot).counts['น้ำฝาย']);
});

test('corpus EXCLUDED_SPECIES = shrimp + placeholders, same rule as the Gold helper', () => {
  for (const name of ['ไม่ทราบชื่อปลา', 'ไม่ระบุ', 'ไม่ทราบ', '', 'กุ้งฝอย', 'กุ้งก้ามกราม', 'กุ้งขาว', 'กุ้งจ่ม']) {
    assert.ok(CORPUS_EXCLUDED_SPECIES.has(name), name);
    assert.equal(isExcludedCorpusSpecies(name), true, name);
  }
  assert.equal(isExcludedCorpusSpecies('  ไม่ทราบชื่อปลา '), true);
  assert.equal(isExcludedCorpusSpecies('น้ำฝาย'), false);
  const names = new Set(primary.flatMap(r => (r.fishList || []).map(f => f.name)));
  for (const n of names) assert.equal(CORPUS_EXCLUDED_SPECIES.has(String(n ?? '').trim()), isExcludedOrPlaceholder(n), n);
});

test('build-embeddings uses parseFishCount and the shared excluded set (no parseInt(...)||1)', () => {
  assert.doesNotMatch(embeddingsSource, /parseInt\(f\.count\)\s*\|\|\s*1/);
  assert.match(embeddingsSource, /const EXCLUDED_SPECIES = CORPUS_EXCLUDED_SPECIES;/);
  assert.match(embeddingsSource, /const cnt = parseFishCount\(f\.count\);/);
});

test('B04: stats weights come from fishList (7,221.37 kg all catch; 6,983.92 kg fish only), not record totalWeight', () => {
  const w = sumFishListWeights(primary);
  const ref = computeCatchReference(snapshot);
  assert.equal(w.totalCatchWeight, 7221.37);
  assert.equal(w.fishWeight, 6983.92);
  assert.equal(w.totalCatchWeight, ref.totalCatchWeight);
  assert.equal(w.fishWeight, ref.fishWeight);
  assert.equal(w.excludedWeight, ref.excludedWeight);
  assert.equal(w.individuals, ref.individuals);
  assert.doesNotMatch(embeddingsSource, /parseFloat\(d\.totalWeight\) \|\| 0/);
  assert.match(embeddingsSource, /sumFishListWeights\(primaryRecords\)/);
  assert.match(embeddingsSource, /น้ำหนักเฉพาะปลา/);
});

test('sumFishListWeights ignores blank/negative weights and handles records without fishList', () => {
  const w = sumFishListWeights([
    { fishList: [{ name: 'น้ำฝาย', count: '2', weight: '1.5' }, { name: 'กุ้งฝอย', count: 10, weight: 0.5 },
      { name: 'ไม่ทราบชื่อปลา', count: 1, weight: '0.25' }, { name: 'ตะกาก', count: '', weight: '' }, { name: 'x', weight: -4 }] },
    {}, { fishList: null },
  ]);
  assert.deepEqual(w, { totalCatchWeight: 2.25, fishWeight: 1.5, excludedWeight: 0.75, individuals: 2 });
  assert.equal(parseFishWeight('abc'), 0);
});

test('water levels: duplicate documents of one day collapse to one averaged day before monthly totals', () => {
  const rows = [
    { day: '2026-01-01', level: '3.00', rain: '10' },
    { day: '2026-01-01', level: '3.20', rain: '10' }, // duplicate import of the same day
    { day: '2026-01-02', level: 3.1, rain: '' },
    { day: '2026-01-02', level: 'n/a', rain: 4 },
    { day: '2026-01-03', level: 30, rain: 600 },     // out of physical range → ignored
    { day: '2026-02-01', level: 14.5, rain: 0 },
    { day: '2026-02-01', level: 16.5, rain: 0 },
  ];
  const daily = dedupeWaterLevelsByDay(rows);
  assert.equal(daily.length, 4);
  assert.deepEqual(daily[0], { day: '2026-01-01', level: 3.1, rain: 10, nDocs: 2, province: '' });
  assert.equal(daily[1].rain, 4);
  assert.equal(daily[2].level, null);
  const months = summarizeWaterLevelMonths(daily);
  const jan = months.get('2026-01');
  assert.equal(jan.days, 3);
  assert.equal(jan.docs, 5);
  assert.equal(jan.rains.reduce((s, v) => s + v, 0), 14); // not 24: the duplicate day's rain is counted once
  const feb = months.get('2026-02');
  assert.equal(feb.levels[0], 15.5);
  assert.equal(feb.warnings, 1); // 15.5 is a warning day, not one warning + one critical
  assert.equal(feb.criticals, 0);
});

test('water level months never exceed 31 unique days even with every day duplicated', () => {
  const rows = [];
  for (let d = 1; d <= 31; d++) for (let k = 0; k < 3; k++) rows.push({ day: `2026-03-${String(d).padStart(2, '0')}`, level: 5 + k, rain: 1 });
  const m = summarizeWaterLevelMonths(dedupeWaterLevelsByDay(rows)).get('2026-03');
  assert.equal(m.days, 31);
  assert.equal(m.rains.reduce((s, v) => s + v, 0), 31);
  assert.match(embeddingsSource, /dedupeWaterLevelsByDay\(rows\)/);
});

test('water quality overview reports arsenic in mg/L with 4 decimals (same as per-measurement chunks)', () => {
  const as = WATER_QUALITY_PARAM_FORMATS.find(([p]) => p === 'As');
  assert.deepEqual(as, ['As', 'mg/L (สารหนู)', 4]);
  const line = formatParamStatLine(...as.slice(0, 2), [0.0114, 0.02], as[2]);
  assert.equal(line, '- As (mg/L (สารหนู)): 0.0157 เฉลี่ย (ต่ำสุด 0.0114, สูงสุด 0.0200, จำนวน 2 ครั้ง)');
  // values as stored in the DB stay sub-0.1 mg/L, i.e. not rescaled to µg/L
  assert.match(formatParamStatLine('As', 'mg/L', [0.01605], 4), /0\.01(60|61) เฉลี่ย/);
  assert.equal(formatParamStatLine('As', 'mg/L', [], 4), '');
  assert.doesNotMatch(embeddingsSource, /µg\/L/);
  assert.match(embeddingsSource, /สารหนู \$\{num\(d\.arsenic\)\.toFixed\(4\)\} mg\/L/);
});
