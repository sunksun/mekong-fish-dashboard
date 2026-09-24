/**
 * Shared "commonName (localName)" display format for fish species names,
 * used across every dashboard page that shows a fish name (records list,
 * verification, species catalog, prices, analytics/reports, maps, payments).
 *
 * commonName priority: thai_name → common_name_thai → name/species/commonName
 * (matches the fish_species catalog's primary display field elsewhere in the
 * codebase, e.g. /fish-species and /fish-verification's Autocomplete).
 *
 * localName is only appended when present AND different from the resolved
 * commonName — otherwise the parenthetical would just repeat the same text
 * (e.g. local_name === thai_name for many catalog entries).
 */

/**
 * Reads the best available "common name" off a loosely-shaped fish record.
 * Accepts fish_species catalog docs (thai_name/common_name_thai) as well as
 * fishingRecords fishList/fishData items (name/species/commonName).
 *
 * @param {object} fish
 * @returns {string} trimmed common name, or '' if none present
 */
export function getFishCommonName(fish) {
  if (!fish) return '';
  const candidate =
    fish.thai_name ?? fish.common_name_thai ?? fish.name ?? fish.species ?? fish.commonName ?? '';
  return String(candidate).trim();
}

/**
 * Reads the local/regional name off a loosely-shaped fish record. Accepts
 * both the catalog's local_name and the record-level localName variants.
 *
 * @param {object} fish
 * @returns {string} trimmed local name, or '' if none present
 */
export function getFishLocalName(fish) {
  if (!fish) return '';
  const candidate = fish.local_name ?? fish.localName ?? '';
  return String(candidate).trim();
}

/**
 * Formats a fish name as "commonName (localName)" — the single canonical
 * display format for this dashboard. Falls back to whichever of the two
 * names is present when the other is missing; returns '' if neither exists.
 * Omits the parenthetical when localName is empty or identical to commonName.
 *
 * Accepts either a fish-like object (reads commonName/localName itself via
 * getFishCommonName/getFishLocalName) or explicit (commonName, localName)
 * strings for call sites that already resolved the fields themselves.
 *
 * @param {object|string} fishOrCommonName
 * @param {string} [localNameArg]
 * @returns {string}
 */
export function formatFishName(fishOrCommonName, localNameArg) {
  let commonName;
  let localName;

  if (typeof fishOrCommonName === 'string' || fishOrCommonName == null) {
    commonName = (fishOrCommonName || '').toString().trim();
    localName = (localNameArg || '').toString().trim();
  } else {
    commonName = getFishCommonName(fishOrCommonName);
    localName = getFishLocalName(fishOrCommonName);
  }

  if (!commonName) return localName;
  if (!localName || localName === commonName) return commonName;
  return `${commonName} (${localName})`;
}
