import { getRecordDate } from './firestore-helpers.js';

export const PRIMARY_STUDY_YEAR = 2026;
export const PRIMARY_STUDY_BE_YEAR = 2569;
export const PRIMARY_STUDY_START = '2026-01-01';
export const PRIMARY_STUDY_END_EXCLUSIVE = '2027-01-01';

export const RESEARCH_DATASET = Object.freeze({
  PRIMARY: 'primary',
  HISTORICAL: 'historical',
  ALL: 'all',
});

const BANGKOK_DATE_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Bangkok',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function bangkokResearchDayKey(value) {
  const date = value instanceof Date ? value : getRecordDate({ date: value });
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return null;
  const parts = BANGKOK_DATE_FORMATTER.formatToParts(date);
  const read = (type) => parts.find((part) => part.type === type)?.value;
  return `${read('year')}-${read('month')}-${read('day')}`;
}

export function normalizeResearchDataset(value, fallback = RESEARCH_DATASET.PRIMARY) {
  return Object.values(RESEARCH_DATASET).includes(value) ? value : fallback;
}

export function classifyFishingRecordDataset(record) {
  if (record?.studyDataset === RESEARCH_DATASET.HISTORICAL) return RESEARCH_DATASET.HISTORICAL;
  if (record?.studyDataset === RESEARCH_DATASET.PRIMARY) return RESEARCH_DATASET.PRIMARY;
  const day = bangkokResearchDayKey(getRecordDate(record));
  return day && day >= PRIMARY_STUDY_START && day < PRIMARY_STUDY_END_EXCLUSIVE
    ? RESEARCH_DATASET.PRIMARY
    : RESEARCH_DATASET.HISTORICAL;
}

export function recordMatchesResearchDataset(record, dataset = RESEARCH_DATASET.PRIMARY, now = new Date()) {
  const normalized = normalizeResearchDataset(dataset);
  if (normalized === RESEARCH_DATASET.ALL) return true;
  const day = bangkokResearchDayKey(getRecordDate(record));
  const today = bangkokResearchDayKey(now);
  if (!day || !today || day > today) return false;
  if (normalized === RESEARCH_DATASET.HISTORICAL) {
    return classifyFishingRecordDataset(record) === RESEARCH_DATASET.HISTORICAL;
  }
  return classifyFishingRecordDataset(record) === RESEARCH_DATASET.PRIMARY
    && day >= PRIMARY_STUDY_START
    && day < PRIMARY_STUDY_END_EXCLUSIVE;
}

export function primaryStudyDateRange() {
  return { minDate: PRIMARY_STUDY_START, maxDate: PRIMARY_STUDY_END_EXCLUSIVE };
}

export function intersectWithPrimaryStudyRange(minDate, maxDate) {
  return {
    minDate: !minDate || minDate < PRIMARY_STUDY_START ? PRIMARY_STUDY_START : minDate,
    maxDate: !maxDate || maxDate > PRIMARY_STUDY_END_EXCLUSIVE ? PRIMARY_STUDY_END_EXCLUSIVE : maxDate,
  };
}
