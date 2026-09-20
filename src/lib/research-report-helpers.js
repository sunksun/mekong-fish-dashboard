const BANGKOK_DATE = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit',
});

export const CHIANG_KHAN_THRESHOLDS = Object.freeze({
  ALARM_LEVEL: 14.5,
  FLOOD_LEVEL: 16.0,
  HEAVY_RAIN_THRESHOLD: 50.0,
});

export function numberOrNull(value) {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function reportDate(value) {
  if (!value) return null;
  const date = typeof value.toDate === 'function' ? value.toDate() : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function bangkokDayKey(value) {
  const date = value instanceof Date ? value : reportDate(value);
  return date ? BANGKOK_DATE.format(date) : null;
}

export function bangkokMonthKey(value) {
  return bangkokDayKey(value)?.slice(0, 7) || null;
}

export function bangkokYear(value) {
  return bangkokDayKey(value)?.slice(0, 4) || null;
}

function updatedMillis(row) {
  return reportDate(row.updatedAt || row.createdAt)?.getTime() || 0;
}

/**
 * Returns one observation per station/day. Exact station/date/time duplicates
 * keep the most recently updated row. Multiple times on one day are averaged
 * for level; rainfall is accepted only when its known values agree.
 */
export function normalizeDailyWaterLevels(rows) {
  const exact = new Map();
  let invalidDate = 0;
  for (const row of rows || []) {
    const date = bangkokDayKey(row.date);
    if (!date) { invalidDate++; continue; }
    const station = String(row.station || row.stationName || 'ไม่ระบุสถานี').trim();
    const time = String(row.time || '').trim();
    const key = `${station}|${date}|${time}`;
    const previous = exact.get(key);
    if (!previous || updatedMillis(row) >= updatedMillis(previous)) exact.set(key, row);
  }

  const byDay = new Map();
  for (const row of exact.values()) {
    const date = bangkokDayKey(row.date);
    const station = String(row.station || row.stationName || 'ไม่ระบุสถานี').trim();
    const key = `${station}|${date}`;
    if (!byDay.has(key)) byDay.set(key, { station, date, rows: [] });
    byDay.get(key).rows.push(row);
  }

  let ambiguousRainDays = 0;
  let missingLevelDays = 0;
  const records = [...byDay.values()].map(group => {
    const levels = group.rows.map(r => numberOrNull(r.currentLevel ?? r.waterLevel)).filter(v => v !== null);
    const rains = group.rows.map(r => numberOrNull(r.rainfall)).filter(v => v !== null);
    const distinctRain = [...new Set(rains)];
    if (distinctRain.length > 1) ambiguousRainDays++;
    if (!levels.length) missingLevelDays++;
    return {
      station: group.station,
      date: group.date,
      currentLevel: levels.length ? levels.reduce((a, b) => a + b, 0) / levels.length : null,
      rainfall: distinctRain.length === 1 ? distinctRain[0] : null,
      change: numberOrNull(group.rows.at(-1)?.change),
      observations: group.rows.length,
    };
  }).sort((a, b) => a.date.localeCompare(b.date) || a.station.localeCompare(b.station, 'th'));

  return {
    records,
    quality: {
      sourceRows: rows?.length || 0,
      exactDuplicatesRemoved: Math.max(0, (rows?.length || 0) - exact.size),
      dailyRows: records.length,
      invalidDate,
      missingLevelDays,
      ambiguousRainDays,
    },
  };
}

export function buildSpeciesResolver(speciesRows) {
  const aliases = new Map();
  const byId = new Map();
  for (const row of speciesRows || []) {
    const id = String(row.id || '').trim();
    const name = String(row.thai_name || row.common_name_thai || row.local_name || '').trim();
    if (id) byId.set(id, { id, name });
    const values = [row.thai_name, row.common_name_thai, ...(String(row.local_name || '').split(','))];
    for (const value of values) {
      const alias = String(value || '').trim();
      if (!alias) continue;
      const key = alias.normalize('NFKC').replace(/\s+/g, '').toLowerCase();
      if (!aliases.has(key)) aliases.set(key, { id, name });
      else if (aliases.get(key)?.id !== id) aliases.set(key, null);
    }
  }
  return fish => {
    const rawName = String(fish?.name || fish?.commonName || '').trim();
    const rawId = String(fish?.speciesId || '').trim();
    const byExistingId = byId.get(rawId);
    if (byExistingId) return { speciesId: rawId, name: byExistingId.name || rawName };
    const key = rawName.normalize('NFKC').replace(/\s+/g, '').toLowerCase();
    const matched = aliases.get(key);
    return { speciesId: rawId || matched?.id || null, name: matched?.name || rawName };
  };
}

/**
 * ความครบถ้วนของเดือนที่มีข้อมูล
 *
 * ระวัง: `expectedMonths` นับเฉพาะช่วงตั้งแต่เดือนแรกถึงเดือนสุดท้ายที่มีข้อมูล
 * ถ้าเก็บข้อมูลแค่ มี.ค.–พ.ค. จะได้ 3/3 ซึ่ง "ดูครบ" ทั้งที่ขาดไป 9 เดือนของปี
 * จึงเพิ่ม `studyYearMonths` (เทียบกับ 12 เดือนของปีการศึกษา จนถึงเดือนปัจจุบัน)
 * เพื่อให้หน้าเว็บรายงานตัวหารที่สื่อความหมายจริงได้
 */
export function monthCoverage(monthKeys, now = new Date()) {
  const unique = [...new Set((monthKeys || []).filter(Boolean))].sort();
  const currentMonth = bangkokMonthKey(now);
  const empty = {
    observedMonths: 0, expectedMonths: 0, missingMonths: [], currentMonthPartial: false,
    studyYearMonths: 0, studyYearMissingMonths: [], studyYear: null,
  };
  if (!unique.length) return empty;
  const missingMonths = [];
  let [year, month] = unique[0].split('-').map(Number);
  const last = unique.at(-1);
  while (`${year}-${String(month).padStart(2, '0')}` <= last) {
    const key = `${year}-${String(month).padStart(2, '0')}`;
    if (!unique.includes(key)) missingMonths.push(key);
    month++;
    if (month === 13) { month = 1; year++; }
  }

  // ตัวหารที่เทียบกับปีการศึกษาจริง: ทุกเดือนของปีนั้นที่ผ่านมาแล้วจนถึงเดือนปัจจุบัน
  const studyYear = unique[0].slice(0, 4);
  const lastMonthToExpect = currentMonth.startsWith(studyYear)
    ? Number(currentMonth.slice(5, 7))
    : 12;
  const studyYearMissingMonths = [];
  for (let m = 1; m <= lastMonthToExpect; m++) {
    const key = `${studyYear}-${String(m).padStart(2, '0')}`;
    if (!unique.includes(key)) studyYearMissingMonths.push(key);
  }

  return {
    observedMonths: unique.length,
    expectedMonths: unique.length + missingMonths.length,
    missingMonths,
    currentMonthPartial: unique.includes(currentMonth),
    studyYear,
    studyYearMonths: lastMonthToExpect,
    studyYearMissingMonths,
  };
}

function mean(values) {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
}

function sampleStdDev(values) {
  if (values.length < 2) return null;
  const avg = mean(values);
  return Math.sqrt(values.reduce((sum, value) => sum + (value - avg) ** 2, 0) / (values.length - 1));
}

function pearsonPairs(pairs) {
  if (pairs.length < 3) return null;
  const xs = pairs.map(p => p[0]);
  const ys = pairs.map(p => p[1]);
  const mx = mean(xs), my = mean(ys);
  const numerator = pairs.reduce((sum, [x, y]) => sum + (x - mx) * (y - my), 0);
  const denominator = Math.sqrt(
    xs.reduce((sum, x) => sum + (x - mx) ** 2, 0) *
    ys.reduce((sum, y) => sum + (y - my) ** 2, 0)
  );
  return denominator ? Math.round((numerator / denominator) * 1000) / 1000 : null;
}

function addDays(day, amount) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}

export function buildWaterLevelAnalysis(rows, stationName = 'เชียงคาน') {
  const stationRows = (rows || []).filter(row =>
    String(row.station || row.stationName || '').includes(stationName)
  );
  const normalized = normalizeDailyWaterLevels(stationRows);
  const records = normalized.records.filter(row => row.currentLevel !== null);
  records.forEach((row, index) => {
    const previous = records[index - 1];
    row.change = previous && previous.date === addDays(row.date, -1)
      ? row.currentLevel - previous.currentLevel
      : null;
  });
  if (!records.length) return { empty: true, quality: normalized.quality };

  const levels = records.map(r => r.currentLevel);
  const rains = records.map(r => r.rainfall).filter(v => v !== null);
  const { ALARM_LEVEL, FLOOD_LEVEL, HEAVY_RAIN_THRESHOLD } = CHIANG_KHAN_THRESHOLDS;
  const criticalEvents = records.filter(r => r.currentLevel >= FLOOD_LEVEL);
  const warningEvents = records.filter(r => r.currentLevel >= ALARM_LEVEL && r.currentLevel < FLOOD_LEVEL);
  const heavyRainEvents = records.filter(r => r.rainfall !== null && r.rainfall > HEAVY_RAIN_THRESHOLD)
    .map(r => ({ date: r.date, rainfall: r.rainfall, level: r.currentLevel }))
    .sort((a, b) => b.rainfall - a.rainfall).slice(0, 20);

  const byDate = new Map(records.map(r => [r.date, r]));
  const rainfallLagCorr = {}, rainfallLagN = {};
  for (const lag of [0, 1, 2, 3, 5, 7]) {
    const pairs = records.flatMap(row => {
      const future = byDate.get(addDays(row.date, lag));
      return row.rainfall !== null && future && future.currentLevel !== null ? [[row.rainfall, future.currentLevel]] : [];
    });
    rainfallLagCorr[`lag${lag}`] = pearsonPairs(pairs);
    rainfallLagN[`lag${lag}`] = pairs.length;
  }

  const monthly = new Map();
  for (const row of records) {
    const key = row.date.slice(0, 7);
    if (!monthly.has(key)) monthly.set(key, { levels: [], rains: [] });
    monthly.get(key).levels.push(row.currentLevel);
    if (row.rainfall !== null) monthly.get(key).rains.push(row.rainfall);
  }
  const monthlyStats = [...monthly].map(([period, values]) => ({
    period, avgLevel: mean(values.levels), maxLevel: Math.max(...values.levels), minLevel: Math.min(...values.levels),
    totalRainfall: values.rains.length ? values.rains.reduce((a, b) => a + b, 0) : null,
    maxRainfall: values.rains.length ? Math.max(...values.rains) : null,
    rainyDays: values.rains.filter(v => v > 0).length, observedRainDays: values.rains.length,
  }));

  const yearly = new Map();
  for (const row of records) {
    const key = row.date.slice(0, 4);
    if (!yearly.has(key)) yearly.set(key, { levels: [], rains: [] });
    yearly.get(key).levels.push(row.currentLevel);
    if (row.rainfall !== null) yearly.get(key).rains.push(row.rainfall);
  }
  const yearlyStats = [...yearly].map(([year, values]) => ({
    year, thaiYear: Number(year) + 543, n: values.levels.length, avgLevel: mean(values.levels),
    maxLevel: Math.max(...values.levels), minLevel: Math.min(...values.levels),
    totalRainfall: values.rains.length ? values.rains.reduce((a, b) => a + b, 0) : null,
    observedRainDays: values.rains.length, heavyRainDays: values.rains.filter(v => v > HEAVY_RAIN_THRESHOLD).length,
  }));

  const levelMean = mean(levels), levelStdDev = sampleStdDev(levels);
  const allAnomalies = levelStdDev ? records.map(row => ({
    date: row.date, level: row.currentLevel,
    zscore: Math.round(((row.currentLevel - levelMean) / levelStdDev) * 100) / 100,
    rainfall: row.rainfall,
  })).filter(row => Math.abs(row.zscore) > 2.5) : [];
  const anomalies = allAnomalies.slice(-30);
  const anomalyCount = allAnomalies.length;

  return {
    empty: false, station: stationName,
    quality: { ...normalized.quality, excludedOtherStationRows: (rows?.length || 0) - stationRows.length },
    stats: {
      n: records.length, dateRange: { start: records[0].date, end: records.at(-1).date },
      level: { mean: levelMean, stddev: levelStdDev, min: Math.min(...levels), max: Math.max(...levels) },
      rainfall: { total: rains.length ? rains.reduce((a, b) => a + b, 0) : null, max: rains.length ? Math.max(...rains) : null,
        mean: mean(rains), observedDays: rains.length, rainyDays: rains.filter(v => v > 0).length,
        heavyDays: rains.filter(v => v > HEAVY_RAIN_THRESHOLD).length },
      thresholds: CHIANG_KHAN_THRESHOLDS,
      // ความครบถ้วนของเดือน — เดิม buildWaterLevelAnalysis ไม่เคยเรียก monthCoverage
      // ทำให้กราฟรายเดือนข้ามเดือนที่ขาดไปเงียบ ๆ ราวกับข้อมูลต่อเนื่อง
      coverage: monthCoverage(records.map(r => r.date.slice(0, 7))),
    },
    floodRisk: {
      criticalCount: criticalEvents.length, warningCount: warningEvents.length,
      criticalDates: criticalEvents.slice(-20).map(r => ({ date: r.date, level: r.currentLevel, change: r.change })),
      warningDates: warningEvents.slice(-20).map(r => ({ date: r.date, level: r.currentLevel, change: r.change })),
    },
    heavyRainEvents, rainfallLagCorr, rainfallLagN, monthlyStats, yearlyStats,
    dailySeries: records.map(r => ({ date: r.date, level: r.currentLevel, rainfall: r.rainfall })),
    anomalies, anomalyCount, anomalyThreshold: 2.5,
  };
}
