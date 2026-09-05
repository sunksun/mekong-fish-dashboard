// Pure predicate for the fishing-records search box. Shared by the server
// query (src/lib/fishing-records-query.js) AND the client's instant local
// preview (src/app/(dashboard)/fishing/records/page.js) so both agree on
// which fields match — otherwise the local preview flashes results the
// server-authoritative page then contradicts once the debounced request
// resolves.
//
// Field coverage: fisherName, fishList[].name/commonName/localName,
// fishData[].species/name, location province/district/subDistrict/spotName/
// waterSource. Matches case-insensitively; trims the search term.
// No dependencies (kept import-free so it can run under plain `node --test`).
export function matchesFishingRecordSearch(record, searchTerm) {
  const term = (searchTerm || '').trim().toLowerCase();
  if (!term) return true;

  const includesTerm = (value) =>
    typeof value === 'string' && value.toLowerCase().includes(term);

  if (includesTerm(record.fisherName)) return true;

  const location = record.location || {};
  if (
    includesTerm(location.province) ||
    includesTerm(location.district) ||
    includesTerm(location.subDistrict) ||
    includesTerm(location.spotName) ||
    includesTerm(location.waterSource)
  ) {
    return true;
  }

  if (
    Array.isArray(record.fishList) &&
    record.fishList.some(
      (fish) =>
        includesTerm(fish?.name) ||
        includesTerm(fish?.commonName) ||
        includesTerm(fish?.localName)
    )
  ) {
    return true;
  }

  if (
    Array.isArray(record.fishData) &&
    record.fishData.some(
      (fish) => includesTerm(fish?.species) || includesTerm(fish?.name)
    )
  ) {
    return true;
  }

  return false;
}
