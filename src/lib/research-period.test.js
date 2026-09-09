import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RESEARCH_DATASET,
  classifyFishingRecordDataset,
  recordMatchesResearchDataset,
  intersectWithPrimaryStudyRange,
} from './research-period.js';

const now = new Date('2026-09-09T12:00:00+07:00');
const record = (date, studyDataset) => ({ date, ...(studyDataset ? { studyDataset } : {}) });

test('legacy records are classified from their Bangkok catch date', () => {
  assert.equal(classifyFishingRecordDataset(record('2025-12-31T12:00:00+07:00')), RESEARCH_DATASET.HISTORICAL);
  assert.equal(classifyFishingRecordDataset(record('2026-01-01T00:01:00+07:00')), RESEARCH_DATASET.PRIMARY);
  assert.equal(classifyFishingRecordDataset(record('2026-12-31T23:59:00+07:00')), RESEARCH_DATASET.PRIMARY);
  assert.equal(classifyFishingRecordDataset(record('2027-01-01T00:00:00+07:00')), RESEARCH_DATASET.HISTORICAL);
});

test('explicit historical provenance takes precedence even inside 2026', () => {
  const historical = record('2026-03-01T12:00:00+07:00', RESEARCH_DATASET.HISTORICAL);
  assert.equal(recordMatchesResearchDataset(historical, RESEARCH_DATASET.PRIMARY, now), false);
  assert.equal(recordMatchesResearchDataset(historical, RESEARCH_DATASET.HISTORICAL, now), true);
});

test('primary research excludes future dates and years outside 2026', () => {
  assert.equal(recordMatchesResearchDataset(record('2026-09-10T00:00:00+07:00'), RESEARCH_DATASET.PRIMARY, now), false);
  assert.equal(recordMatchesResearchDataset(record('2026-09-09T23:59:00+07:00'), RESEARCH_DATASET.PRIMARY, now), true);
  assert.equal(recordMatchesResearchDataset(record('2025-12-31T23:59:00+07:00'), RESEARCH_DATASET.PRIMARY, now), false);
});

test('all dataset keeps malformed legacy records accessible to administrators', () => {
  assert.equal(recordMatchesResearchDataset(record(null), RESEARCH_DATASET.ALL, now), true);
  assert.equal(recordMatchesResearchDataset(record('2027-01-01'), RESEARCH_DATASET.ALL, now), true);
});

test('requested ranges are clamped to the primary study year', () => {
  assert.deepEqual(intersectWithPrimaryStudyRange(null, null), { minDate: '2026-01-01', maxDate: '2027-01-01' });
  assert.deepEqual(intersectWithPrimaryStudyRange('2026-03-01', '2026-04-01'), { minDate: '2026-03-01', maxDate: '2026-04-01' });
});
