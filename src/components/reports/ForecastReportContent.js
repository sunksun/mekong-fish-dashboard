'use client';

import { useState, useEffect, useMemo } from 'react';
import {
  Box, Container, Typography, Card, CardContent, Grid, CircularProgress,
  Alert, Select, MenuItem, FormControl, InputLabel, Chip, Slider,
  Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Paper,
  Tooltip, Divider
} from '@mui/material';
import {
  ComposedChart, Line, Area, Bar, XAxis, YAxis, CartesianGrid,
  Tooltip as ReTooltip, Legend, ResponsiveContainer, ReferenceLine
} from 'recharts';
import { QueryStats, InfoOutlined, WarningAmber } from '@mui/icons-material';
import { authFetch } from '@/lib/api-client';
import { getFishCount, getFishName, isExcludedOrPlaceholder } from '@/lib/firestore-helpers';
import { thaiFormatYearMonth, toThaiYear } from '@/lib/date-format';
import { bangkokMonthKey } from '@/lib/research-report-helpers';
import {
  forecastHorizonCap,
  centeredMovingAverage,
  predictionInterval,
  slopeSignificance,
  tCritical95,
  trendLabel as trendLabelFor,
} from '@/lib/forecast-stats';

// ---- Math helpers ----

function linearRegression(points) {
  // points: [{x: number, y: number}]
  const n = points.length;
  if (n < 2) return null;
  const sumX = points.reduce((s, p) => s + p.x, 0);
  const sumY = points.reduce((s, p) => s + p.y, 0);
  const sumXY = points.reduce((s, p) => s + p.x * p.y, 0);
  const sumX2 = points.reduce((s, p) => s + p.x * p.x, 0);
  const denom = n * sumX2 - sumX * sumX;
  if (denom === 0) return null;
  const slope = (n * sumXY - sumX * sumY) / denom;
  const intercept = (sumY - slope * sumX) / n;

  // R²
  const meanY = sumY / n;
  const ssTot = points.reduce((s, p) => s + (p.y - meanY) ** 2, 0);
  const ssRes = points.reduce((s, p) => s + (p.y - (slope * p.x + intercept)) ** 2, 0);
  const r2 = ssTot === 0 ? 1 : 1 - ssRes / ssTot;

  // Residual std dev for confidence interval
  const se = Math.sqrt(ssRes / Math.max(n - 2, 1));
  const xMean = sumX / n;
  const sxx = sumX2 - n * xMean * xMean;

  return { slope, intercept, r2, se, xMean, sxx, n };
}

function predict(model, x) {
  if (!model) return null;
  return model.slope * x + model.intercept;
}

// ช่วงพยากรณ์และค่าเฉลี่ยเคลื่อนที่ย้ายไป @/lib/forecast-stats แล้ว
// (ของเดิมใช้ z = 1.96 กับข้อมูลหลักสิบเดือน และหน้าต่างเฉลี่ยเลื่อนตำแหน่งที่ขอบ)

// Convert YYYY-MM to numeric index (months since 2020-01)
function monthIndex(ym) {
  const [y, m] = ym.split('-').map(Number);
  return (y - 2020) * 12 + (m - 1);
}

function indexToYM(idx) {
  const y = 2020 + Math.floor(idx / 12);
  const m = String((idx % 12) + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function continuousSeries(rawMonthly, species = '__total__') {
  const keys = Object.keys(rawMonthly || {}).sort();
  if (!keys.length) return [];
  const start = monthIndex(keys[0]), end = monthIndex(keys.at(-1));
  const currentMonth = bangkokMonthKey(new Date());
  return Array.from({ length: end - start + 1 }, (_, offset) => {
    const x = start + offset, ym = indexToYM(x), values = rawMonthly[ym];
    const y = !values ? null : species === '__total__'
      ? Object.values(values).reduce((a, b) => a + b, 0)
      : (values[species] || 0);
    return { ym, x, y, observed: Boolean(values), partial: ym === currentMonth };
  });
}

function rollingBacktest(points) {
  if (points.length < 6) return null;
  const errors = [];
  for (let index = 4; index < points.length; index++) {
    const model = linearRegression(points.slice(0, index));
    if (!model) continue;
    errors.push(points[index].y - Math.max(0, predict(model, points[index].x)));
  }
  if (!errors.length) return null;
  return {
    n: errors.length,
    mae: errors.reduce((sum, value) => sum + Math.abs(value), 0) / errors.length,
    rmse: Math.sqrt(errors.reduce((sum, value) => sum + value ** 2, 0) / errors.length),
  };
}

const COLORS = ['#1976d2', '#388e3c', '#f57c00', '#7b1fa2', '#c62828', '#00838f', '#558b2f', '#e65100'];

export default function ForecastReportContent() {
  const [rawMonthly, setRawMonthly] = useState(null); // { 'YYYY-MM': { species: count } }
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [forecastMonths, setForecastMonths] = useState(6);
  const [selectedSpecies, setSelectedSpecies] = useState('__total__');
  // ระบบไม่คำนวณดัชนีความพยายามแล้ว เหลือเฉพาะยอดดิบ
  const [forecastMetric, setForecastMetric] = useState('raw');
  const [quality, setQuality] = useState(null);

  useEffect(() => {
    setLoading(true);
    setError(null);
    // ดึงจาก summary endpoint (Admin SDK ฝั่ง server) แทน query fishingRecords
    // ตรงด้วย client SDK — endpoint ส่งเฉพาะ { date, fishList:[{name,count,weight}] }
    // ไม่มี PII (userId, recordedBy, พิกัด GPS) หลุดลง browser
    // date เป็น ISO string → getRecordDate ยัง bucket ตามเวลาไทยใน browser เหมือนเดิม
    authFetch('/api/fishing-records/summary')
      .then(r => r.json())
      .then(res => {
        if (!res.success) throw new Error(res.error || 'โหลดข้อมูลไม่สำเร็จ');
        const byMonth = {};
        (res.data || []).forEach(d => {
          const key = d.month;
          if (!key) return;
          if (!byMonth[key]) byMonth[key] = {};
          let recordCount = 0;
          let hasAnalyzedFish = false;
          (d.fishList || []).forEach(f => {
            const name = getFishName(f);
            if (isExcludedOrPlaceholder(name)) return; // ตัดกุ้งและปลาไม่ทราบชื่อ/placeholder ออกจากรายงาน
            const count = getFishCount(f);
            hasAnalyzedFish = true;
            recordCount += count;
            byMonth[key][name] = (byMonth[key][name] || 0) + count;
          });
        });
        setRawMonthly(byMonth);
        setQuality(res.quality || null);
      })
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  // Top species list
  const topSpecies = useMemo(() => {
    if (!rawMonthly) return [];
    const totals = {};
    Object.values(rawMonthly).forEach(mo => {
      Object.entries(mo).forEach(([name, count]) => {
        totals[name] = (totals[name] || 0) + count;
      });
    });
    return Object.entries(totals)
      .sort(([nameA, a], [nameB, b]) => b - a || nameA.localeCompare(nameB, 'th'))
      .slice(0, 8)
      .map(([name]) => name);
  }, [rawMonthly]);

  // Build historical series for selected species (or total)
  const historicalSeries = useMemo(
    () => continuousSeries(rawMonthly, selectedSpecies),
    [rawMonthly, selectedSpecies],
  );

  // Build smoothed + regression + forecast
  const {
    chartData, model, r2Label, trendLabel, slopeTest, validation,
    trainingMonths, effectiveHorizon, maxHorizon, horizonCapped, clampedLowerBound,
  } = useMemo(() => {
    const modelSeries = historicalSeries.filter(point => point.observed && !point.partial && point.y !== null);
    if (modelSeries.length < 6) return { chartData: [], model: null, r2Label: '-', trendLabel: '-', slopeTest: null, validation: null,
        trainingMonths: 0, effectiveHorizon: 0, maxHorizon: 0, horizonCapped: false, clampedLowerBound: 0 };

    const smoothedVals = centeredMovingAverage(modelSeries.map(p => p.y), 3);
    const smoothByX = new Map(modelSeries.map((point, index) => [point.x, smoothedVals[index]]));
    const reg = linearRegression(modelSeries);

    // Historical chart points (period แสดงในรูปแบบ "มิ.ย. 2569")
    const hist = historicalSeries.map(p => ({
      period: thaiFormatYearMonth(p.ym),
      actual: p.y,
      smoothed: smoothByX.has(p.x) ? Math.round(smoothByX.get(p.x) * 10) / 10 : null,
      trend: reg ? Math.round(Math.max(0, predict(reg, p.x)) * 10) / 10 : null,
      missing: !p.observed,
      partial: p.partial,
    }));

    // Forecast points
    //
    // ข้อจำกัดของช่วงพยากรณ์: การประมาณค่านอกช่วงข้อมูล (extrapolation) ด้วย
    // เส้นตรงจะเชื่อถือได้เฉพาะในระยะสั้นเทียบกับความยาวของข้อมูลฝึก
    // ถ้าฝึกด้วย 6 เดือนแล้วพยากรณ์ 12 เดือน เท่ากับทำนายไกลกว่าข้อมูลที่มีถึง 2 เท่า
    // จึงจำกัดไว้ไม่เกินครึ่งหนึ่งของจำนวนเดือนที่ใช้ฝึก (ปัดลง) และอย่างน้อย 1 เดือน
    const maxHorizon = forecastHorizonCap(modelSeries.length);
    const effectiveHorizon = Math.min(forecastMonths, maxHorizon);
    const horizonCapped = effectiveHorizon < forecastMonths;

    const lastX = Math.max(modelSeries.at(-1).x, historicalSeries.at(-1).x);
    let clampedLowerBound = 0;
    const forecast = Array.from({ length: effectiveHorizon }, (_, i) => {
      const x = lastX + i + 1;
      const ym = indexToYM(x);
      const yHat = reg ? Math.round(Math.max(0, predict(reg, x)) * 10) / 10 : 0;
      const [lo, hi] = reg ? predictionInterval(reg, x) : [0, 0];
      // ขอบล่างของช่วงพยากรณ์ติดลบไม่ได้ (จับปลาติดลบไม่มีจริง) แต่การตัดที่ 0
      // ทำให้ช่วงกลายเป็นอสมมาตร ต้องนับไว้เพื่อแจ้งผู้อ่าน ไม่ปล่อยให้เข้าใจว่า
      // โมเดลแม่นกว่าความเป็นจริง
      if (lo < 0) clampedLowerBound += 1;
      return {
        period: thaiFormatYearMonth(ym),
        forecast: yHat,
        ciLow: Math.round(Math.max(0, lo) * 10) / 10,
        ciHigh: Math.round(Math.max(0, hi) * 10) / 10,
        ciLowRaw: Math.round(lo * 10) / 10,
        ciClamped: lo < 0,
        ciRange: [Math.round(Math.max(0, lo) * 10) / 10, Math.round(Math.max(0, hi) * 10) / 10],
        isforecast: true,
      };
    });

    const r2 = reg ? Math.round(reg.r2 * 1000) / 1000 : null;
    // ป้ายแนวโน้มอิง t-test ของความชัน ไม่ใช่เกณฑ์ ±0.5 ที่ขึ้นกับหน่วยของข้อมูล
    const trendLabel = reg ? trendLabelFor(reg) : '-';
    const slopeTest = reg ? slopeSignificance(reg) : null;

    return {
      chartData: [...hist, ...forecast],
      model: reg,
      r2Label: r2 !== null ? String(r2) : '-',
      trendLabel,
      slopeTest,
      validation: rollingBacktest(modelSeries),
      trainingMonths: modelSeries.length,
      effectiveHorizon,
      maxHorizon,
      horizonCapped,
      clampedLowerBound,
    };
  }, [historicalSeries, forecastMonths]);

  const completeSeries = historicalSeries.filter(point => point.observed && !point.partial);
  const hasEnoughTrainingData = completeSeries.length >= 6;
  const lastHistPeriod = completeSeries.at(-1)?.ym
    ? thaiFormatYearMonth(completeSeries.at(-1).ym)
    : null;

  const speciesOptions = [
    { value: '__total__', label: 'รวมทุกชนิด' },
    ...topSpecies.map(s => ({ value: s, label: s })),
  ];
  const valueUnit = 'ตัว';
  const valueLabel = 'จำนวนที่บันทึกว่าจับได้';

  return (
    <Container maxWidth="xl" sx={{ py: 3 }}>
      {/* Header */}
      <Box display="flex" alignItems="center" gap={2} mb={1}>
        <QueryStats sx={{ fontSize: 36, color: 'primary.main' }} />
        <Box>
          <Typography variant="h5" fontWeight="bold">พยากรณ์แนวโน้มการจับปลา</Typography>
          <Typography variant="body2" color="text.secondary">
            Linear Regression + Moving Average จากข้อมูลการจับปลาย้อนหลัง
          </Typography>
        </Box>
      </Box>

      <Alert severity="warning" icon={<WarningAmber />} sx={{ mb: 3 }}>
        ผลพยากรณ์เป็น <strong>การประมาณการเชิงสำรวจ</strong> จาก Linear Regression ของข้อมูลการจับที่ยืนยันแล้ว ไม่ใช่การพยากรณ์ประชากรปลา และไม่ควรใช้เป็นข้อสรุปเชิงนโยบายเพียงอย่างเดียว
      </Alert>
      {quality?.coverage && (
        <Alert severity="info" sx={{ mb: 2 }}>
          มีข้อมูล {quality.coverage.observedMonths} เดือน จาก {quality.coverage.studyYearMonths || quality.coverage.expectedMonths} เดือนของปี {quality.coverage.studyYear ? toThaiYear(quality.coverage.studyYear) : ''} ที่ผ่านมาแล้ว
          {quality.coverage.studyYearMissingMonths?.length > 0 && ` (ขาด ${quality.coverage.studyYearMissingMonths.length} เดือน)`}
          {' · '}ภายในช่วงที่มีข้อมูล ({quality.coverage.observedMonths}/{quality.coverage.expectedMonths} เดือน) ขาดไป {quality.coverage.missingMonths?.length ?? 0} เดือน
          {' · '}เดือนที่ไม่มีการเก็บข้อมูลแสดงเป็นช่องว่าง · เดือนปัจจุบันยังเก็บข้อมูลไม่ครบทั้งเดือน จึงไม่ถูกใช้ฝึกโมเดล (ยอดครึ่งเดือนจะดึงเส้นแนวโน้มให้ต่ำผิดจริง)
        </Alert>
      )}

      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

      <FormControl size="small" sx={{ minWidth: 280, mb: 2 }}>
        <InputLabel>ตัวแปรพยากรณ์</InputLabel>
        <Select value={forecastMetric} label="ตัวแปรพยากรณ์" onChange={e => setForecastMetric(e.target.value)}>
          <MenuItem value="raw">จำนวนตัวรวม (ค่าดิบ)</MenuItem>
        </Select>
      </FormControl>

      {loading ? (
        <Box display="flex" justifyContent="center" py={8}><CircularProgress /></Box>
      ) : !rawMonthly || !hasEnoughTrainingData ? (
        <Alert severity="info">ข้อมูลไม่เพียงพอสำหรับการพยากรณ์ (ต้องการอย่างน้อย 6 เดือนที่มีการเก็บข้อมูลครบช่วง และไม่นับเดือนปัจจุบัน)</Alert>
      ) : (
        <>
          {/* Controls */}
          <Box display="flex" gap={3} mb={3} flexWrap="wrap" alignItems="flex-end">
            {forecastMetric === 'raw' && (
            <FormControl size="small" sx={{ minWidth: 200 }}>
              <InputLabel>ชนิดปลา</InputLabel>
              <Select value={selectedSpecies} label="ชนิดปลา" onChange={e => setSelectedSpecies(e.target.value)}>
                {speciesOptions.map(o => (
                  <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>
                ))}
              </Select>
            </FormControl>
            )}

            <Box sx={{ minWidth: 260 }}>
              <Typography variant="caption" color="text.secondary">
                จำนวนเดือนที่พยากรณ์ล่วงหน้า: <strong>{effectiveHorizon} เดือน</strong>
                {horizonCapped && ` (จำกัดจาก ${forecastMonths})`}
              </Typography>
              <Slider
                value={forecastMonths}
                min={1}
                max={12}
                step={1}
                marks={[{ value: 1, label: '1' }, { value: 3, label: '3' }, { value: 6, label: '6' }, { value: 12, label: '12' }]}
                onChange={(_, v) => setForecastMonths(v)}
                size="small"
              />
              <Typography variant="caption" color={horizonCapped ? 'warning.main' : 'text.secondary'} sx={{ display: 'block' }}>
                ข้อมูลฝึก {trainingMonths} เดือน → พยากรณ์ได้สูงสุด {maxHorizon} เดือน
                (ไม่เกินครึ่งหนึ่งของข้อมูลฝึก)
              </Typography>
            </Box>

            <Box display="flex" gap={1} flexWrap="wrap">
              <Chip label={trendLabel} color={slopeTest?.significant ? 'primary' : 'default'} variant="outlined" size="small" />
              {slopeTest && (
                <Chip
                  label={`t = ${slopeTest.t.toFixed(2)} (วิกฤต ${slopeTest.tCritical.toFixed(2)}, df = ${slopeTest.df})`}
                  size="small"
                  variant="outlined"
                />
              )}
              <Tooltip title="R² คือสัดส่วนความแปรปรวนในข้อมูลฝึกที่เส้นแนวโน้มอธิบายได้ ไม่ใช่ค่าความแม่นยำของการพยากรณ์" arrow>
                <Chip
                  icon={<InfoOutlined />}
                  label={`R² = ${r2Label}`}
                  color={parseFloat(r2Label) >= 0.7 ? 'success' : parseFloat(r2Label) >= 0.4 ? 'warning' : 'default'}
                  variant="outlined"
                  size="small"
                />
              </Tooltip>
              <Chip
                label={`ข้อมูลฝึก ${completeSeries.length} เดือน`}
                variant="outlined"
                size="small"
              />
              {validation && <Chip label={`Backtest MAE ${validation.mae.toFixed(1)} · RMSE ${validation.rmse.toFixed(1)} (n=${validation.n})`} variant="outlined" size="small" />}
            </Box>
          </Box>

          {/* Main forecast chart */}
          <Card sx={{ mb: 3 }}>
            <CardContent>
              <Typography variant="subtitle1" fontWeight="bold" mb={2}>
                กราฟพยากรณ์{valueLabel}{forecastMetric === 'raw' && selectedSpecies !== '__total__' ? ` — ${selectedSpecies}` : ''}
              </Typography>
              <ResponsiveContainer width="100%" height={360}>
                <ComposedChart data={chartData} margin={{ top: 10, right: 20, left: 0, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis
                    dataKey="period"
                    tick={{ fontSize: 11 }}
                    interval={Math.floor(chartData.length / 8)}
                  />
                  <YAxis tick={{ fontSize: 12 }} />
                  <ReTooltip
                    formatter={(val, name) => {
                      const labels = {
                        actual: `ค่าจริง (${valueUnit})`,
                        smoothed: 'ค่าเฉลี่ยเคลื่อนที่',
                        trend: 'เส้นแนวโน้ม',
                        forecast: `พยากรณ์ (${valueUnit})`,
                        ciRange: 'ช่วงพยากรณ์ 95%',
                      };
                      return [val ?? '-', labels[name] || name];
                    }}
                  />
                  <Legend
                    formatter={name => ({
                      actual: 'จำนวนจริง',
                      smoothed: 'เฉลี่ยเคลื่อนที่ (3 เดือน)',
                      trend: 'แนวโน้ม (Regression)',
                      forecast: 'พยากรณ์',
                      ciRange: 'ช่วงพยากรณ์ 95%',
                    }[name] || name)}
                  />

                  {/* CI band */}
                  <Area
                    dataKey="ciRange"
                    stroke="none"
                    fill="#bbdefb"
                    fillOpacity={0.5}
                    name="ciRange"
                  />

                  {/* Historical bars */}
                  <Bar dataKey="actual" name="actual" fill="#90caf9" radius={[3, 3, 0, 0]} maxBarSize={20} />

                  {/* Smoothed line */}
                  <Line
                    type="monotone"
                    dataKey="smoothed"
                    name="smoothed"
                    stroke="#1976d2"
                    strokeWidth={2}
                    dot={false}
                    connectNulls
                  />

                  {/* Trend line */}
                  <Line
                    type="monotone"
                    dataKey="trend"
                    name="trend"
                    stroke="#388e3c"
                    strokeWidth={1.5}
                    strokeDasharray="6 3"
                    dot={false}
                    connectNulls
                  />

                  {/* Forecast line */}
                  <Line
                    type="monotone"
                    dataKey="forecast"
                    name="forecast"
                    stroke="#f57c00"
                    strokeWidth={2.5}
                    dot={{ r: 4, fill: '#f57c00' }}
                    connectNulls
                  />

                  {/* Divider between historical and forecast */}
                  {lastHistPeriod && (
                    <ReferenceLine
                      x={lastHistPeriod}
                      stroke="#e53935"
                      strokeDasharray="4 4"
                      label={{ value: 'ข้อมูลล่าสุด', position: 'top', fontSize: 11, fill: '#e53935' }}
                    />
                  )}
                </ComposedChart>
              </ResponsiveContainer>

              {/* คำบรรยายใต้กราฟ */}
              <Box sx={{ mt: 2, p: 2, bgcolor: '#fff3e0', borderRadius: 1, borderLeft: '4px solid #f57c00' }}>
                <Typography variant="body2" color="text.secondary" sx={{ lineHeight: 1.8 }}>
                  <strong>การอ่านกราฟ:</strong> กราฟแบ่งเป็น 2 ส่วน คั่นด้วยเส้นประสีแดง
                  <br />
                  <Box component="span" sx={{ color: '#1976d2', fontWeight: 'bold' }}>● ข้อมูลย้อนหลัง (ซ้ายของเส้นแดง):</Box>{' '}
                  แท่งฟ้าคือจำนวนจริง เส้นน้ำเงินคือค่าเฉลี่ยเคลื่อนที่ 3 เดือน เส้นเขียวประคือเส้นแนวโน้ม (regression)
                  <br />
                  <Box component="span" sx={{ color: '#f57c00', fontWeight: 'bold' }}>● พยากรณ์ (ขวาของเส้นแดง):</Box>{' '}
                  เส้นส้มคือค่าคาดการณ์ แถบสีฟ้าคือช่วงพยากรณ์ 95%
                  {slopeTest ? ` (คำนวณด้วยการแจกแจง t, df = ${slopeTest.df} — ไม่ใช่การแจกแจงปกติ เพราะตัวอย่างมีขนาดเล็ก)` : ''}
                  {model && (
                    <>
                      <br />
                      <strong>คุณภาพโมเดล:</strong> R² = <strong>{r2Label}</strong>{' '}
                      {parseFloat(r2Label) >= 0.7
                        ? '— เส้นแนวโน้มอธิบายความแปรปรวนของข้อมูลฝึกได้มาก แต่ต้องดูค่า backtest ร่วมด้วย'
                        : parseFloat(r2Label) >= 0.4
                        ? '— โมเดลอธิบายข้อมูลฝึกได้ปานกลาง และยังต้องประเมินจาก backtest'
                        : '— โมเดลอธิบายได้น้อย ผลพยากรณ์มีความไม่แน่นอนสูง'}
                    </>
                  )}
                  <br />
                  <strong>การตีความ:</strong>{' '}
                  {selectedSpecies === '__total__' ? (
                    <>
                      กราฟนี้คำนวณ <strong>ผลรวมของปลาทุกชนิด</strong> ในแต่ละเดือน เพื่อพยากรณ์ปริมาณการจับปลาโดยภาพรวมในอนาคต
                      ใช้เป็นฉากทัศน์เบื้องต้นสำหรับตั้งคำถามวิจัย และต้องตรวจร่วมกับข้อมูลความพยายามจับและภาคสนาม
                    </>
                  ) : (
                    <>
                      กราฟนี้คำนวณเฉพาะปลา <strong>{selectedSpecies}</strong> ในแต่ละเดือน
                      ใช้ตั้งสมมติฐานสำหรับติดตามชนิดเฉพาะ แต่ยังใช้ประเมินสถานะอนุรักษ์ไม่ได้หากไม่มีข้อมูลประชากรและความพยายามจับ
                    </>
                  )}
                  <br />
                  <strong>ข้อควรระวัง:</strong> โมเดล Linear Regression เหมาะกับแนวโน้มเชิงเส้น —
                  ไม่ครอบคลุมเหตุการณ์พิเศษ เช่น น้ำท่วม ภัยแล้ง หรือการเปลี่ยนแปลงนโยบาย
                  ควรใช้คู่กับข้อมูลภาคสนามเพื่อการตัดสินใจ
                  <br />
                  <strong>ขอบเขตการพยากรณ์:</strong> ทำนายไกลจากข้อมูลจริงได้สูงสุด {maxHorizon} เดือน
                  เพราะใช้ข้อมูลฝึกเพียง {trainingMonths} เดือน — การทำนายไกลกว่าข้อมูลที่มีคือการคาดเดาที่ไม่มีข้อมูลรองรับ
                  {clampedLowerBound > 0 && (
                    <>
                      {' '}<Box component="span" sx={{ color: 'warning.main', fontWeight: 'bold' }}>
                        ⚠ ขอบล่างของช่วงพยากรณ์ {clampedLowerBound} เดือนติดลบตามการคำนวณ จึงถูกตัดให้เป็น 0
                        (เพราะจำนวนปลาติดลบไม่มีจริง) ช่วงที่แสดงจึง<strong>ไม่สมมาตร</strong> และแคบกว่าความไม่แน่นอนจริงของโมเดล
                        ในทางปฏิบัติหมายความว่าโมเดลยังแยกไม่ออกระหว่าง &quot;จับได้น้อยมาก&quot; กับ &quot;ไม่มีการจับเลย&quot;
                      </Box>
                    </>
                  )}
                </Typography>
              </Box>
            </CardContent>
          </Card>

          {/* Forecast table */}
          <Card sx={{ mb: 3 }}>
            <CardContent>
              <Typography variant="subtitle1" fontWeight="bold" mb={2}>
                ตารางพยากรณ์ {effectiveHorizon} เดือนข้างหน้า
              </Typography>
              <TableContainer component={Paper} variant="outlined">
                <Table size="small">
                  <TableHead>
                    <TableRow sx={{ bgcolor: 'orange.50', '& th': { bgcolor: '#fff3e0' } }}>
                      <TableCell>เดือน</TableCell>
                      <TableCell align="right">พยากรณ์ ({valueUnit})</TableCell>
                      <TableCell align="right">ขอบล่าง 95%</TableCell>
                      <TableCell align="right">ขอบบน 95%</TableCell>
                      <TableCell>หมายเหตุ</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {chartData.filter(d => d.isforecast).map(row => (
                      <TableRow key={row.period} hover>
                        <TableCell>{row.period}</TableCell>
                        <TableCell align="right"><strong>{row.forecast}</strong></TableCell>
                        <TableCell align="right">{row.ciLow}</TableCell>
                        <TableCell align="right">{row.ciHigh}</TableCell>
                        <TableCell>
                          {row.ciClamped
                            ? <Typography variant="caption" color="warning.main">ขอบล่างตามสูตรคือ {row.ciLowRaw} จึงถูกตัดเป็น 0</Typography>
                            : ''}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            </CardContent>
          </Card>

          {/* Multi-species overview */}
          {forecastMetric === 'raw' && topSpecies.length > 1 && (
            <Card>
              <CardContent>
                <Typography variant="subtitle1" fontWeight="bold" mb={1}>
                  สรุปแนวโน้มรายชนิดพันธุ์ (8 ชนิดหลัก)
                </Typography>
                <Typography variant="caption" color="text.secondary" mb={2} display="block">
                  slope = การเปลี่ยนแปลงของจำนวนที่บันทึกเฉลี่ยต่อเดือน, R² = สัดส่วนความแปรปรวนของข้อมูลฝึกที่เส้นแนวโน้มอธิบายได้
                </Typography>
                <TableContainer component={Paper} variant="outlined">
                  <Table size="small">
                    <TableHead>
                      <TableRow sx={{ bgcolor: 'grey.100' }}>
                        <TableCell>ชนิดปลา</TableCell>
                        <TableCell align="right">เดือนที่มีข้อมูล (n)</TableCell>
                        <TableCell align="right">เฉลี่ย/เดือน (ตัว)</TableCell>
                        <TableCell align="right">แนวโน้ม (slope)</TableCell>
                        <TableCell align="right">t (df)</TableCell>
                        <TableCell align="right">R²</TableCell>
                        <TableCell>ทิศทาง</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {topSpecies.map(sp => {
                        const series = continuousSeries(rawMonthly, sp)
                          .filter(point => point.observed && !point.partial && point.y !== null)
                          .map(point => ({ x: point.x, y: point.y }));
                        const reg = linearRegression(series);
                        const avg = series.length > 0
                          ? Math.round(series.reduce((s, p) => s + p.y, 0) / series.length * 10) / 10
                          : 0;
                        const slope = reg ? Math.round(reg.slope * 100) / 100 : 0;
                        const r2 = reg ? Math.round(reg.r2 * 1000) / 1000 : 0;
                        // ใช้การทดสอบนัยสำคัญของความชันแบบเดียวกับกราฟหลัก
                        // เกณฑ์ slope ±0.3 แบบเดิมขึ้นกับหน่วยของข้อมูล ปลาที่จับได้
                        // หลักร้อยตัวจะติดป้าย "เพิ่มขึ้น" เสมอ ส่วนปลาหายากจะไม่ติดเลย
                        const speciesTest = reg ? slopeSignificance(reg) : null;
                        // ต้องมีอย่างน้อย 4 เดือนจึงจะประเมินแนวโน้มได้อย่างมีความหมาย
                        // (n = 2 ให้ R² = 1 เสมอโดยไม่มีข้อมูลใดรองรับ)
                        const tooFewPoints = series.length < 4;
                        const dir = tooFewPoints
                          ? '·'
                          : !speciesTest?.significant
                          ? '➡️'
                          : reg.slope > 0 ? '📈' : '📉';
                        return (
                          <TableRow key={sp} hover>
                            <TableCell>{sp}</TableCell>
                            <TableCell align="right">{series.length}</TableCell>
                            <TableCell align="right">{avg}</TableCell>
                            <TableCell align="right" sx={{ color: !tooFewPoints && speciesTest?.significant ? (slope > 0 ? 'success.main' : 'error.main') : 'text.disabled' }}>
                              {slope > 0 ? '+' : ''}{slope}
                            </TableCell>
                            <TableCell align="right">
                              {tooFewPoints || !speciesTest
                                ? '-'
                                : `${speciesTest.t.toFixed(2)} (${speciesTest.df})`}
                            </TableCell>
                            <TableCell align="right" sx={{ color: tooFewPoints ? 'text.disabled' : 'inherit' }}>
                              {tooFewPoints ? '-' : r2}
                            </TableCell>
                            <TableCell>
                              {dir}
                              {tooFewPoints && (
                                <Typography variant="caption" color="text.secondary" sx={{ ml: 0.5 }}>
                                  ข้อมูลน้อยเกินไป
                                </Typography>
                              )}
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </TableContainer>

                {/* คำบรรยายใต้ตาราง */}
                <Box sx={{ mt: 2, p: 2, bgcolor: '#f5f7fa', borderRadius: 1, borderLeft: '4px solid #1976d2' }}>
                  <Typography variant="body2" color="text.secondary" sx={{ lineHeight: 1.8 }}>
                    <strong>การอ่านตาราง:</strong> สรุปแนวโน้มของปลา 8 ชนิดที่จับได้บ่อยที่สุด
                    <br />
                    <strong>slope</strong> = อัตราการเปลี่ยนแปลงเฉลี่ยต่อเดือน (ตัว) — บวกหมายถึงเพิ่มขึ้น, ลบหมายถึงลดลง
                    <br />
                    <strong>R²</strong> = ความสอดคล้องของเส้นแนวโน้มกับข้อมูลฝึก (0–1) และต้องดู MAE/RMSE จาก backtest ก่อนประเมินการใช้งาน
                    <br />
                    <strong>t (df)</strong> = ค่าสถิติทดสอบความชันและองศาอิสระ (df = n − 2) —
                    ลูกศร 📈/📉 จะขึ้นก็ต่อเมื่อความชันผ่านการทดสอบนัยสำคัญที่ α = 0.05 เท่านั้น
                    ➡️ หมายถึงยังไม่พบแนวโน้มที่มีนัยสำคัญ ไม่ใช่ว่า &quot;คงที่&quot;
                    <br />
                    ชนิดที่มีข้อมูลน้อยกว่า 4 เดือนจะไม่ประเมินแนวโน้ม เพราะเส้นตรงลากผ่านจุด 2 จุดได้พอดีเสมอ
                    ทำให้ R² = 1 โดยไม่ได้แปลว่าโมเดลดี
                    <br />
                    <strong>ทิศทาง</strong>: 📈 = เพิ่มขึ้น, 📉 = ลดลง, ➡️ = ค่อนข้างคงที่ —
                    ใช้ติดตามว่าชนิดใดอาจเสี่ยงต่อการลดลงและควรเฝ้าระวัง
                  </Typography>
                </Box>
              </CardContent>
            </Card>
          )}
        </>
      )}
    </Container>
  );
}
