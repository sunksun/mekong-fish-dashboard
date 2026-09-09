const GILLNET_NAME_PATTERN = /มอง|อวนลอย|gill\s*net/i;

export function positiveNumberOrNull(value) {
  if (value === '' || value == null) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export function parseMeshSizes(value) {
  const values = Array.isArray(value) ? value : String(value ?? '').split(/[,;/|]+/);
  return [...new Set(values.map(item => positiveNumberOrNull(item && typeof item === 'object' ? item.value : item)).filter(value => value !== null))];
}

export function getFishingGearEffort(record) {
  const fishingGear = record?.fishingGear || {};
  const rawName = String(fishingGear.name || record?.method || '').trim();
  const details = fishingGear.details && typeof fishingGear.details === 'object'
    ? fishingGear.details
    : {};
  const meshSizesCm = parseMeshSizes(details.meshSizes ?? details.meshSize);
  const totalDeployedLengthMeters = positiveNumberOrNull(details.length);
  const isGillnet = GILLNET_NAME_PATTERN.test(rawName);
  const gearName = isGillnet && meshSizesCm.length > 1 ? 'มองซิ่ง' : (rawName || 'ไม่ระบุ');
  const eligible = isGillnet && totalDeployedLengthMeters !== null;

  return {
    eligible,
    gearFamily: isGillnet ? 'gillnet' : 'other',
    gearName,
    totalDeployedLengthMeters,
    meshSizesCm,
    lengthUnits100m: eligible ? totalDeployedLengthMeters / 100 : null,
    effortUnit: '100m-net-reporting-day',
    effortQuality: eligible ? 'nominal_daily' : 'not_calculable',
    tripCount: null,
  };
}

export function calculateNominalCatchIndex({ count, weight, effort }) {
  if (!effort?.eligible || !Number.isFinite(effort.lengthUnits100m) || effort.lengthUnits100m <= 0) {
    return { countPer100mDay: null, kgPer100mDay: null };
  }
  const validCount = Number.isFinite(Number(count)) && Number(count) >= 0 ? Number(count) : null;
  const validWeight = Number.isFinite(Number(weight)) && Number(weight) >= 0 ? Number(weight) : null;
  return {
    countPer100mDay: validCount === null ? null : validCount / effort.lengthUnits100m,
    kgPer100mDay: validWeight === null ? null : validWeight / effort.lengthUnits100m,
  };
}

export function aggregateNominalCatchIndex({ count = 0, weight = 0, lengthUnits100m = 0 }) {
  if (!Number.isFinite(lengthUnits100m) || lengthUnits100m <= 0) {
    return { countPer100mDay: null, kgPer100mDay: null };
  }
  return {
    countPer100mDay: Number.isFinite(count) && count >= 0 ? count / lengthUnits100m : null,
    kgPer100mDay: Number.isFinite(weight) && weight >= 0 ? weight / lengthUnits100m : null,
  };
}
