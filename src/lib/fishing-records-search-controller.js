// Pure, dependency-free logic backing the /fishing/records search box.
// Extracted so the request-sequencing / stale-response / pagination-reset
// rules can be unit tested with node:test — there's no React Testing Library
// in this project, so React state effects themselves aren't exercised here,
// only the plain-JS decisions that drive them.

// Builds the query params fetchRecords sends to /api/fishing-records.
// `search` should already be the DEBOUNCED term (trimmed), never the raw
// per-keystroke searchTerm — the server searches the whole collection, so
// firing it on every keystroke would hammer the API.
export function buildFishingRecordsParams({ page, rowsPerPage, search, dateFilter, verifiedFilter, dataset = 'primary' }) {
  const params = new URLSearchParams({
    page: String(page),
    limit: String(rowsPerPage),
    ...(search && { search }),
    ...(dateFilter !== 'all' && { dateFilter }),
    ...(verifiedFilter !== 'all' && { verifiedStatus: verifiedFilter }),
    dataset,
  });
  return params;
}

// Tracks an incrementing counter so a response can be checked against the
// LATEST issued request before being applied to state. Mirrors the
// requestSeqRef pattern used in page.js: call next() when a request starts,
// keep the returned id, and pass it plus current() to isStale() when the
// response arrives.
export function createRequestSequencer() {
  let seq = 0;
  return {
    next: () => ++seq,
    current: () => seq,
  };
}

export function isStaleResponse(requestId, latestSeq) {
  return requestId !== latestSeq;
}

// Whether the local (client-only) preview filter should be applied instead
// of trusting `records` as-is. True while the user has typed ahead of the
// debounced/confirmed term — i.e. the server hasn't been asked about this
// exact text yet.
export function isPreviewingSearch(searchTerm, debouncedSearchTerm) {
  return searchTerm.trim() !== debouncedSearchTerm;
}

// Whether changing search/date/verified filters should reset pagination to
// page 0. Returns the next page value (a no-op when already 0) so callers
// can skip a redundant state update.
export function nextPageAfterFilterChange(currentPage) {
  return currentPage === 0 ? currentPage : 0;
}
