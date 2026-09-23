/**
 * Validation helpers for fishingSpots coordinates.
 *
 * The /maps/fishing CRUD page writes fishingSpots directly (client SDK); the
 * map view (/maps/fishing/view) then plots active spots and SILENTLY drops any
 * whose latitude/longitude are falsy or NaN (0 counts as falsy). So a spot saved
 * at 0,0 — which passes a naive -90..90 / -180..180 range check — would vanish
 * from the map with no feedback. These helpers catch that at input time.
 *
 * The study area is the Thai–Lao Mekong stretch (map centers on อ.เชียงคาน,
 * ~17.9°N, 101.65°E). We bound-check against a generous box around it so an
 * obviously-wrong coordinate (0,0, swapped lat/lng, a typo dropping a digit) is
 * flagged, while still allowing the whole Thai Mekong from the north down to the
 * Cambodian border.
 */

// Generous bounding box for the Thai Mekong region. Intentionally loose — this
// is a "did you fat-finger it" guard, not a precise geofence.
export const MEKONG_BOUNDS = Object.freeze({
  minLat: 14,
  maxLat: 21,
  minLng: 100,
  maxLng: 106,
});

/**
 * Parse a latitude/longitude form value (string or number) to a finite number,
 * or null when blank/non-numeric. Empty string → null (treated as "missing"),
 * NOT 0, so a required-field check can distinguish "not entered" from "0".
 *
 * @param {*} value
 * @returns {number|null}
 */
export function parseCoordinate(value) {
  if (value === '' || value === null || value === undefined) return null;
  const n = typeof value === 'number' ? value : parseFloat(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * Validate a single fishing-spot coordinate pair. Returns a map of
 * field → error message (Thai), empty when valid.
 *
 * Rules, in order of specificity:
 *  - missing (blank) → "กรุณากรอก…"
 *  - non-numeric / out of geographic range (-90..90 / -180..180) → range error
 *  - 0 exactly (a value the map view drops) → explicit "ต้องไม่เป็น 0"
 *  - outside the Mekong bounding box → "อยู่นอกพื้นที่แม่น้ำโขง" (helps catch
 *    swapped lat/lng or a dropped digit)
 *
 * @param {*} latRaw
 * @param {*} lngRaw
 * @returns {{ latitude?: string, longitude?: string }}
 */
export function validateSpotCoordinates(latRaw, lngRaw) {
  const errors = {};
  const lat = parseCoordinate(latRaw);
  const lng = parseCoordinate(lngRaw);

  // Latitude
  if (latRaw === '' || latRaw === null || latRaw === undefined) {
    errors.latitude = 'กรุณากรอกค่าละติจูด';
  } else if (lat === null || lat < -90 || lat > 90) {
    errors.latitude = 'ค่าละติจูดต้องอยู่ระหว่าง -90 ถึง 90';
  } else if (lat === 0) {
    errors.latitude = 'ค่าละติจูดต้องไม่เป็น 0 (จุดจะไม่แสดงบนแผนที่)';
  } else if (lat < MEKONG_BOUNDS.minLat || lat > MEKONG_BOUNDS.maxLat) {
    errors.latitude = `ค่าละติจูดอยู่นอกพื้นที่แม่น้ำโขง (${MEKONG_BOUNDS.minLat}–${MEKONG_BOUNDS.maxLat}) — ตรวจสอบว่าไม่สลับกับลองติจูด`;
  }

  // Longitude
  if (lngRaw === '' || lngRaw === null || lngRaw === undefined) {
    errors.longitude = 'กรุณากรอกค่าลองติจูด';
  } else if (lng === null || lng < -180 || lng > 180) {
    errors.longitude = 'ค่าลองติจูดต้องอยู่ระหว่าง -180 ถึง 180';
  } else if (lng === 0) {
    errors.longitude = 'ค่าลองติจูดต้องไม่เป็น 0 (จุดจะไม่แสดงบนแผนที่)';
  } else if (lng < MEKONG_BOUNDS.minLng || lng > MEKONG_BOUNDS.maxLng) {
    errors.longitude = `ค่าลองติจูดอยู่นอกพื้นที่แม่น้ำโขง (${MEKONG_BOUNDS.minLng}–${MEKONG_BOUNDS.maxLng}) — ตรวจสอบว่าไม่สลับกับละติจูด`;
  }

  return errors;
}
