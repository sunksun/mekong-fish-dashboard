import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFishingRecordsParams,
  createRequestSequencer,
  isStaleResponse,
  isPreviewingSearch,
  nextPageAfterFilterChange,
} from './fishing-records-search-controller.js';

test('buildFishingRecordsParams omits search when empty', () => {
  const params = buildFishingRecordsParams({
    page: 0,
    rowsPerPage: 50,
    search: '',
    dateFilter: 'all',
    verifiedFilter: 'all',
  });
  assert.equal(params.has('search'), false);
  assert.equal(params.get('page'), '0');
  assert.equal(params.get('limit'), '50');
  assert.equal(params.has('dateFilter'), false);
  assert.equal(params.has('verifiedStatus'), false);
  assert.equal(params.get('dataset'), 'primary');
});

test('buildFishingRecordsParams includes search/dateFilter/verifiedStatus when set', () => {
  const params = buildFishingRecordsParams({
    page: 2,
    rowsPerPage: 25,
    search: 'ปลาสวาย',
    dateFilter: 'week',
    verifiedFilter: 'verified',
  });
  assert.equal(params.get('search'), 'ปลาสวาย');
  assert.equal(params.get('dateFilter'), 'week');
  assert.equal(params.get('verifiedStatus'), 'verified');
  assert.equal(params.get('page'), '2');
});

test('request sequencer: only the latest issued id is non-stale', () => {
  const seq = createRequestSequencer();
  const first = seq.next(); // simulates typing "ปลา" firing a request
  const second = seq.next(); // user kept typing -> "ปลากด" fires a newer request

  // The older ("ปลา") response arrives after the newer one was issued.
  assert.equal(isStaleResponse(first, seq.current()), true);
  // The newer ("ปลากด") response is the latest and must be applied.
  assert.equal(isStaleResponse(second, seq.current()), false);
});

test('request sequencer: a single in-flight request is never stale', () => {
  const seq = createRequestSequencer();
  const id = seq.next();
  assert.equal(isStaleResponse(id, seq.current()), false);
});

test('isPreviewingSearch is true while typed text has not been confirmed by debounce', () => {
  assert.equal(isPreviewingSearch('ปลา', ''), true);
  assert.equal(isPreviewingSearch('ปลากด', 'ปลา'), true);
});

test('isPreviewingSearch is false once debounce has caught up (trimmed)', () => {
  assert.equal(isPreviewingSearch('ปลา', 'ปลา'), false);
  assert.equal(isPreviewingSearch('  ปลา  ', 'ปลา'), false);
});

test('isPreviewingSearch is false when both are empty (cleared search)', () => {
  assert.equal(isPreviewingSearch('', ''), false);
});

test('nextPageAfterFilterChange resets a non-zero page to 0', () => {
  assert.equal(nextPageAfterFilterChange(3), 0);
});

test('nextPageAfterFilterChange is a no-op (returns same value) when already on page 0', () => {
  assert.equal(nextPageAfterFilterChange(0), 0);
});
