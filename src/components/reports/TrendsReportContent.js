'use client';

import { useState, useEffect, useMemo } from 'react';
import {
  Box, Container, Typography, Card, CardContent, CircularProgress,
  Alert, ToggleButtonGroup, ToggleButton, Chip, Select, MenuItem, FormControl,
  InputLabel, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Paper
} from '@mui/material';
import {
  LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid,
  Tooltip as ReTooltip, Legend, ResponsiveContainer, AreaChart, Area, ComposedChart
} from 'recharts';
import { TrendingUp } from '@mui/icons-material';
import { authFetch } from '@/lib/api-client';
import { getFishCount, getFishName, isExcludedOrPlaceholder } from '@/lib/firestore-helpers';
import { toThaiYear } from '@/lib/date-format';
import { bangkokMonthKey } from '@/lib/research-report-helpers';
import { PRIMARY_STUDY_YEAR } from '@/lib/research-period';

const CURRENT_YEAR = PRIMARY_STUDY_YEAR;
const YEAR_OPTIONS = [PRIMARY_STUDY_YEAR];

const MONTH_LABELS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];

const COLORS = ['#1976d2', '#388e3c', '#f57c00', '#7b1fa2', '#c62828', '#00838f', '#558b2f', '#e65100', '#283593', '#4e342e'];

// สีและป้ายสถานะ IUCN (ไล่ความเสี่ยงจากมากไปน้อย) ใช้ใน heatmap
const IUCN_COLORS = { CR: '#b71c1c', EN: '#e65100', VU: '#f9a825', NT: '#7cb342' };
const IUCN_LABELS = { CR: 'ใกล้สูญพันธุ์อย่างยิ่ง', EN: 'ใกล้สูญพันธุ์', VU: 'เสี่ยงสูญพันธุ์', NT: 'เกือบถูกคุกคาม' };
// เกณฑ์คัดปลาเข้า heatmap: สถานะอนุรักษ์ และน้ำหนักเฉลี่ยต่อตัว (กก.)
const THREATENED = ['CR', 'EN', 'VU', 'NT'];
const HEAVY_FISH_KG = 3;

// ความกว้างคอลัมน์คงที่ของ heatmap (px) — ใช้จัดกราฟระดับน้ำด้านบนให้ตรงกับคอลัมน์เดือน
const HM_NAME_COL = 200; // คอลัมน์ชื่อปลา (sticky ซ้าย)
const HM_MONTH_COL = 48; // แต่ละเดือน
const HM_TOTAL_COL = 56; // คอลัมน์รวม
const HM_MIN_WIDTH = HM_NAME_COL + HM_MONTH_COL * 12 + HM_TOTAL_COL;
const WATER_YAXIS_W = 34; // ความกว้างแกน Y ของกราฟระดับน้ำ (กินพื้นที่ใน plot จึงต้องหักจาก margin ซ้าย)

export default function TrendsReportContent() {
  const [mode, setMode] = useState('species');
  const [year, setYear] = useState(String(CURRENT_YEAR));
  const [rawData, setRawData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [quality, setQuality] = useState(null);
  // ระดับน้ำโขงเฉลี่ยรายเดือน (สถานีเชียงคาน) สำหรับซ้อนเหนือ heatmap
  // โหลดแยกและไม่บังคับ — ถ้าพลาดก็ยังแสดงตารางปลาได้ตามปกติ
  const [waterByMonth, setWaterByMonth] = useState(null); // Array(12) ของระดับน้ำ (ม.) หรือ null

  useEffect(() => {
    setLoading(true);
    setError(null);
    // ดึงจาก summary endpoint (Admin SDK ฝั่ง server) แทน query fishingRecords
    // ตรงด้วย client SDK — endpoint ส่งเฉพาะ { date, fishList:[{name,count,weight}] }
    // ไม่มี PII (userId, recordedBy, พิกัด GPS) หลุดลง browser
    // date เป็น ISO string → getRecordDate/getFullYear ยัง bucket ตามเวลาไทยใน browser เหมือนเดิม
    authFetch('/api/fishing-records/summary')
      .then(r => r.json())
      .then(res => {
        if (!res.success) throw new Error(res.error || 'โหลดข้อมูลไม่สำเร็จ');
        // Build: { year-month: { speciesName: count } }
        const byMonth = {};
        const byYear = {};
        const speciesMonthly = {}; // species -> { month -> count } for seasonal
        const monthlyEffort = {};
        // ข้อมูลระดับชนิด: สถานะ IUCN + น้ำหนักต่อตัว (น้ำหนักรวม ÷ จำนวนตัวที่ชั่งแล้ว)
        // ใช้คัดปลาเชิงอนุรักษ์/ปลาตัวใหญ่เข้า heatmap แม้จับไม่บ่อย
        const speciesMeta = {}; // name -> { iucn, totalWeight, weighedCount }

        (res.data || []).forEach(d => {
          const monthKey = d.month;
          if (!monthKey) return;
          const y = Number(monthKey.slice(0, 4));
          const mo = Number(monthKey.slice(5, 7)) - 1;
          const yearKey = String(y);

          if (!byMonth[monthKey]) byMonth[monthKey] = {};
          if (!byYear[yearKey]) byYear[yearKey] = {};
          if (!monthlyEffort[monthKey]) monthlyEffort[monthKey] = {
            totalCount: 0, totalWeight: 0, weighedCount: 0, gillnetRecords: 0, gillnetMissingLengthRecords: 0,
            minLength: null, maxLength: null, sizeRangeEntries: 0,
          };
          let recordCount = 0;
          let recordWeight = 0;
          let recordWeighedCount = 0;
          let hasAnalyzedFish = false;

          (d.fishList || []).forEach(f => {
            const name = getFishName(f);
            if (isExcludedOrPlaceholder(name)) return; // ตัดกุ้งและปลาไม่ทราบชื่อ/placeholder ออกจากรายงาน
            const count = getFishCount(f);
            // ปลาที่ยังไม่ได้ชั่งต้องไม่เข้าตัวหารของน้ำหนักเฉลี่ยต่อตัว
            const rawWeight = f.weight;
            const parsedWeight = rawWeight === '' || rawWeight == null ? NaN : Number(rawWeight);
            const weighed = Number.isFinite(parsedWeight) && parsedWeight >= 0;
            const weight = weighed ? parsedWeight : 0;
            hasAnalyzedFish = true;
            recordCount += count;
            recordWeight += weight;
            if (weighed) recordWeighedCount += count;
            byMonth[monthKey][name] = (byMonth[monthKey][name] || 0) + count;
            byYear[yearKey][name] = (byYear[yearKey][name] || 0) + count;
            if (!speciesMonthly[name]) speciesMonthly[name] = Array(12).fill(0);
            speciesMonthly[name][mo] += count;
            if (!speciesMeta[name]) speciesMeta[name] = { iucn: '', totalWeight: 0, weighedCount: 0 };
            // เก็บสถานะ IUCN ครั้งแรกที่พบ (ชนิดเดียวกันมีสถานะเดียว)
            if (!speciesMeta[name].iucn && f.iucn) speciesMeta[name].iucn = f.iucn;
            // น้ำหนักเฉลี่ยต่อตัว = น้ำหนักรวม ÷ จำนวนตัวที่ชั่งแล้วเท่านั้น
            if (weighed) {
              speciesMeta[name].totalWeight += parsedWeight;
              speciesMeta[name].weighedCount += count;
            }
            const minLength = Number(f.minLength);
            const maxLength = Number(f.maxLength);
            if (Number.isFinite(minLength) && minLength > 0 && Number.isFinite(maxLength) && maxLength >= minLength) {
              const stats = monthlyEffort[monthKey];
              stats.minLength = stats.minLength === null ? minLength : Math.min(stats.minLength, minLength);
              stats.maxLength = stats.maxLength === null ? maxLength : Math.max(stats.maxLength, maxLength);
              stats.sizeRangeEntries += 1;
            }
          });
          const stats = monthlyEffort[monthKey];
          stats.totalCount += recordCount;
          stats.totalWeight += recordWeight;
          stats.weighedCount += recordWeighedCount;
          if (hasAnalyzedFish && d.gear?.family === 'gillnet') {
            stats.gillnetRecords += 1;
            if (d.gear?.totalDeployedLengthMeters == null) stats.gillnetMissingLengthRecords += 1;
          }
        });

        setRawData({ byMonth, byYear, speciesMonthly, monthlyEffort, speciesMeta });
        setQuality(res.quality || null);
      })
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  // ระดับน้ำโขงรายเดือน (เชียงคาน) — โหลดแยก ไม่กระทบตารางปลาหากพลาด
  // endpoint คืน monthlyStats: [{ period: "YYYY-MM", avgLevel, ... }] (เมตร)
  useEffect(() => {
    authFetch('/api/reports/water-level-analysis')
      .then(r => r.json())
      .then(res => {
        if (!res.success) return; // เงียบ ๆ — ตารางปลายังใช้ได้
        const byPeriod = new Map((res.monthlyStats || []).map(m => [m.period, m]));
        const series = Array.from({ length: 12 }, (_, i) => {
          const key = `${CURRENT_YEAR}-${String(i + 1).padStart(2, '0')}`;
          const m = byPeriod.get(key);
          return m && Number.isFinite(m.avgLevel) ? Math.round(m.avgLevel * 100) / 100 : null;
        });
        setWaterByMonth(series);
      })
      .catch(() => {}); // ไม่ขัดจังหวะหน้าหลัก
  }, []);

  // Top 8 species overall
  const topSpecies = useMemo(() => {
    if (!rawData) return [];
    const totals = {};
    Object.values(rawData.byYear).forEach(yearData => {
      Object.entries(yearData).forEach(([name, count]) => {
        totals[name] = (totals[name] || 0) + count;
      });
    });
    return Object.entries(totals)
      .sort(([nameA, a], [nameB, b]) => b - a || nameA.localeCompare(nameB, 'th'))
      .slice(0, 8)
      .map(([name]) => name);
  }, [rawData]);

  // Species composition over time (yearly stacked)
  const yearlyComposition = useMemo(() => {
    if (!rawData) return [];
    return Object.entries(rawData.byYear)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([yr, speciesMap]) => {
        const total = Object.values(speciesMap).reduce((a, b) => a + b, 0);
        const row = { year: String(toThaiYear(yr)), total };
        topSpecies.forEach(sp => {
          row[sp] = speciesMap[sp] || 0;
          row[`${sp}_pct`] = total > 0 ? Math.round(((speciesMap[sp] || 0) / total) * 1000) / 10 : 0;
        });
        return row;
      });
  }, [rawData, topSpecies]);

  // Seasonal pattern — selected year monthly
  const monthlyForYear = useMemo(() => {
    if (!rawData) return [];
    return MONTH_LABELS.map((label, i) => {
      const mo = String(i + 1).padStart(2, '0');
      const key = `${year}-${mo}`;
      const speciesMap = rawData.byMonth[key];
      const total = speciesMap ? Object.values(speciesMap).reduce((a, b) => a + b, 0) : null;
      const row = { month: label, total };
      topSpecies.forEach(sp => {
        row[sp] = speciesMap ? (speciesMap[sp] || 0) : null;
      });
      return row;
    });
  }, [rawData, year, topSpecies]);

  // Seasonal pattern across all years
  const seasonalPattern = useMemo(() => {
    if (!rawData) return [];
    const currentMonth = bangkokMonthKey(new Date());
    return MONTH_LABELS.map((label, i) => {
      const suffix = `-${String(i + 1).padStart(2, '0')}`;
      // แสดงทุกเดือนตามข้อมูลจริง รวมเดือนปัจจุบันที่ยังเก็บไม่ครบทั้งเดือน
      // (ทำเครื่องหมาย partial ไว้เพื่อกำกับว่าค่าอาจต่ำเพราะยังไม่จบเดือน)
      const observed = Object.entries(rawData.byMonth)
        .filter(([key]) => key.endsWith(suffix))
        .map(([, speciesMap]) => Object.values(speciesMap).reduce((a, b) => a + b, 0));
      // เดิมโค้ดคืน observed[0] แต่คำบรรยายใต้กราฟเขียนว่าเป็น "ค่าเฉลี่ย"
      // ตอนนี้มีข้อมูลปีเดียวจึงเท่ากันโดยบังเอิญ แต่พอเพิ่มปีที่ 2 จะผิดทันที
      // (จะแสดงเฉพาะปีแรกแล้วทิ้งปีที่เหลือ) จึงคำนวณค่าเฉลี่ยจริงและส่ง n ออกไปด้วย
      const totalAcrossYears = observed.reduce((a, b) => a + b, 0);
      return {
        month: label,
        catchCount: observed.length ? Math.round((totalAcrossYears / observed.length) * 10) / 10 : null,
        n: observed.length,
        partial: currentMonth.endsWith(suffix),
      };
    });
  }, [rawData]);

  const effortTrend = useMemo(() => {
    if (!rawData) return [];
    return MONTH_LABELS.map((month, index) => {
      const key = `${year}-${String(index + 1).padStart(2, '0')}`;
      const stats = rawData.monthlyEffort[key];
      if (!stats) return { month, averageWeight: null, minLength: null, maxLength: null, gillnetRecords: 0, missingLength: 0, sizeRangeEntries: 0, weighedCount: 0, hasData: false };
      return {
        month,
        hasData: true,
        sizeRangeEntries: stats.sizeRangeEntries || 0,
        weighedCount: stats.weighedCount || 0,
        // หารด้วยจำนวนตัวที่ชั่งแล้วเท่านั้น ไม่ใช่จำนวนตัวทั้งหมด
        averageWeight: stats.weighedCount > 0 ? stats.totalWeight / stats.weighedCount : null,
        minLength: stats.minLength,
        maxLength: stats.maxLength,
        gillnetRecords: stats.gillnetRecords,
        missingLength: stats.gillnetMissingLengthRecords,
      };
    });
  }, [rawData, year]);

  // Heatmap: month × species matrix สำหรับวิเคราะห์การอพยพ
  // ใช้ speciesMonthly (รวมทุกปี) — แต่ละแถว = ชนิด, แต่ละคอลัมน์ = เดือนปฏิทิน
  // ไฮไลต์เดือนพีค (peak month) ของแต่ละชนิด เพื่อดูช่วงที่ปลาแต่ละชนิดชุกชุมในบันทึก
  //
  // การคัดชนิดเข้าตาราง (ไม่ใช่แค่ top-N ตามจำนวน ซึ่งเป็นปลาเล็กที่จับบ่อย):
  //   A) TOP  — 15 ชนิดที่จับได้มากที่สุดตามจำนวน
  //   B) IUCN — ปลาที่อยู่ในเกณฑ์อนุรักษ์ CR/EN/VU/NT (แม้จับไม่บ่อย)
  //   C) ตัวใหญ่ — ปลาที่น้ำหนักเฉลี่ยต่อตัว ≥ เกณฑ์ (ค่าเริ่มต้น 3 กก.)
  // รวม 3 กลุ่มแล้วตัดซ้ำ เพื่อให้เห็นทั้งปลาหลักและปลาสำคัญเชิงนิเวศ/เศรษฐกิจ
  const heatmap = useMemo(() => {
    if (!rawData) return { rows: [], partialMonthIndex: -1, counts: { top: 0, iucn: 0, heavy: 0 } };
    const currentMonth = bangkokMonthKey(new Date());
    const partialMonthIndex = MONTH_LABELS.findIndex(
      (_, i) => currentMonth.endsWith(`-${String(i + 1).padStart(2, '0')}`)
    );
    const meta = rawData.speciesMeta || {};
    // สร้างแถวของทุกชนิดที่มีข้อมูลก่อน แล้วค่อยคัดเลือก
    const all = Object.entries(rawData.speciesMonthly)
      .map(([name, months]) => {
        const total = months.reduce((a, b) => a + b, 0);
        let peakIndex = -1;
        let peakValue = 0;
        months.forEach((v, i) => {
          if (v > peakValue) { peakValue = v; peakIndex = i; }
        });
        const m = meta[name] || {};
        const avgWeight = m.weighedCount > 0 ? m.totalWeight / m.weighedCount : null;
        const iucn = m.iucn || '';
        return {
          name, months, total, peakIndex, peakValue,
          iucn,
          isThreatened: THREATENED.includes(iucn),
          avgWeight,
          isHeavy: avgWeight != null && avgWeight >= HEAVY_FISH_KG,
        };
      })
      .filter(r => r.total > 0);

    const byCountDesc = (a, b) => b.total - a.total || a.name.localeCompare(b.name, 'th');
    const topNames = new Set([...all].sort(byCountDesc).slice(0, 15).map(r => r.name));
    const selected = all.filter(r => topNames.has(r.name) || r.isThreatened || r.isHeavy);
    // กำกับว่าถูกเลือกเพราะเหตุใด (สำหรับแสดง badge และนับสรุป)
    selected.forEach(r => {
      r.inTop = topNames.has(r.name);
    });
    // เรียง: ปลาอนุรักษ์ก่อน แล้วปลาตัวใหญ่ แล้วจำนวนมากไปน้อย
    selected.sort((a, b) => {
      if (a.isThreatened !== b.isThreatened) return a.isThreatened ? -1 : 1;
      if (a.isHeavy !== b.isHeavy) return a.isHeavy ? -1 : 1;
      return byCountDesc(a, b);
    });
    const counts = {
      top: selected.filter(r => r.inTop).length,
      iucn: selected.filter(r => r.isThreatened).length,
      heavy: selected.filter(r => r.isHeavy).length,
    };
    return { rows: selected, partialMonthIndex, counts };
  }, [rawData]);

  // ข้อมูลกราฟระดับน้ำรายเดือน (เชียงคาน) สำหรับซ้อนเหนือ heatmap
  const waterChartData = useMemo(
    () => MONTH_LABELS.map((month, i) => ({ month, level: waterByMonth ? waterByMonth[i] : null })),
    [waterByMonth]
  );
  const hasWaterData = waterChartData.some(d => d.level != null);

  // ความเข้มของสีเซลล์ (0–1) เทียบกับค่าพีคของชนิดนั้นเอง
  const cellColor = (value, peakValue) => {
    if (!value || value <= 0) return 'transparent';
    const intensity = peakValue > 0 ? value / peakValue : 0;
    // ไล่จากฟ้าอ่อนไปน้ำเงินเข้ม (ตาม COLORS[0] = #1976d2)
    const alpha = 0.12 + intensity * 0.78;
    return `rgba(25, 118, 210, ${alpha.toFixed(3)})`;
  };

  return (
    <Container maxWidth="xl" sx={{ py: 3 }}>
      {/* Header */}
      <Box display="flex" alignItems="center" gap={2} mb={3}>
        <TrendingUp sx={{ fontSize: 36, color: 'primary.main' }} />
        <Box>
          <Typography variant="h5" fontWeight="bold">แนวโน้มข้อมูลการจับปลา</Typography>
          <Typography variant="body2" color="text.secondary">
            การเปลี่ยนแปลงองค์ประกอบชนิดพันธุ์และรูปแบบฤดูกาล
          </Typography>
        </Box>
      </Box>

      {/* Mode tabs */}
      <Box display="flex" gap={2} mb={3} flexWrap="wrap" alignItems="center">
        <ToggleButtonGroup value={mode} exclusive onChange={(_, v) => v && setMode(v)} size="small">
          <ToggleButton value="species">องค์ประกอบชนิดพันธุ์</ToggleButton>
          <ToggleButton value="seasonal">รูปแบบฤดูกาล</ToggleButton>
          <ToggleButton value="heatmap">ตารางเดือน × ชนิด (อพยพ)</ToggleButton>
          <ToggleButton value="effort">ขนาดปลาและคุณภาพข้อมูลเครื่องมือ</ToggleButton>
        </ToggleButtonGroup>
        {(mode === 'seasonal' || mode === 'effort') && (
          <FormControl size="small" sx={{ minWidth: 120 }}>
            <InputLabel>ปี</InputLabel>
            <Select value={year} label="ปี" onChange={e => setYear(e.target.value)}>
              {YEAR_OPTIONS.map(y => (
                <MenuItem key={y} value={String(y)}>{toThaiYear(y)}</MenuItem>
              ))}
            </Select>
          </FormControl>
        )}
      </Box>

      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
      <Alert severity="info" sx={{ mb: 2 }}>
        {'กราฟแสดงจำนวนที่บันทึกว่าจับได้ ไม่ใช่ขนาดประชากรปลา และไม่ได้ปรับด้วยความพยายามในการจับ '
          + 'จึงต้องพิจารณาจำนวนบันทึก เครื่องมือที่ใช้ และฤดูกาลประกอบเสมอ'}
        {quality?.coverage?.currentMonthPartial ? ' เดือนปัจจุบันเป็นข้อมูลบางส่วน (ยังเก็บไม่ครบทั้งเดือน) แสดงไว้ในกราฟฤดูกาลด้วยจุดขอบส้ม ค่าจึงอาจต่ำกว่าความเป็นจริง' : ''}
      </Alert>

      {loading ? (
        <Box display="flex" justifyContent="center" py={8}><CircularProgress /></Box>
      ) : (
        <>
          {mode === 'species' ? (
            <>
              {/* Stacked bar — absolute count */}
              <Card sx={{ mb: 3 }}>
                <CardContent>
                  <Typography variant="subtitle1" fontWeight="bold" mb={2}>
                    จำนวนปลาที่จับได้ตามชนิดพันธุ์ รายปี (8 ชนิดหลัก)
                  </Typography>
                  {yearlyComposition.length === 0 ? (
                    <Alert severity="info">ไม่พบข้อมูล</Alert>
                  ) : (
                    <ResponsiveContainer width="100%" height={320}>
                      <BarChart data={yearlyComposition} margin={{ top: 5, right: 20, left: 0, bottom: 5 }}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="year" tick={{ fontSize: 12 }} />
                        <YAxis tick={{ fontSize: 12 }} />
                        <ReTooltip />
                        <Legend />
                        {topSpecies.map((sp, i) => (
                          <Bar key={sp} dataKey={sp} name={sp} stackId="a" fill={COLORS[i % COLORS.length]} />
                        ))}
                      </BarChart>
                    </ResponsiveContainer>
                  )}

                  {/* คำบรรยายใต้กราฟ */}
                  <Box sx={{ mt: 2, p: 2, bgcolor: '#e3f2fd', borderRadius: 1, borderLeft: '4px solid #1976d2' }}>
                    <Typography variant="body2" color="text.secondary" sx={{ lineHeight: 1.8 }}>
                      <strong>การอ่านกราฟ:</strong> กราฟแท่งซ้อน (Stacked Bar) แสดงสัดส่วนของปลา 8 ชนิดหลัก
                      ในการจับแต่ละปี — ความสูงรวมของแท่ง = จำนวนตัวที่จับทั้งหมด, สีแต่ละชั้น = ชนิดที่แตกต่างกัน
                      <br />
                      <strong>การตีความ:</strong> หากชั้นสีใดสีหนึ่งหนาขึ้นเรื่อยๆ = ชนิดนั้นถูกจับมากขึ้น
                      หากบางชั้นหายไป = ไม่มีการบันทึกชนิดนั้นในช่วงดังกล่าว —
                      เป็นข้อมูลสำคัญในการตามดูการเปลี่ยนแปลงองค์ประกอบของชนิดพันธุ์
                    </Typography>
                  </Box>
                </CardContent>
              </Card>

              {/* Line chart — species count trend */}
              <Card sx={{ mb: 3 }}>
                <CardContent>
                  <Typography variant="subtitle1" fontWeight="bold" mb={2}>
                    แนวโน้มจำนวนชนิดปลาหลัก รายปี
                  </Typography>
                  <ResponsiveContainer width="100%" height={300}>
                    <LineChart data={yearlyComposition} margin={{ top: 5, right: 20, left: 0, bottom: 5 }}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="year" tick={{ fontSize: 12 }} />
                      <YAxis tick={{ fontSize: 12 }} />
                      <ReTooltip />
                      <Legend />
                      {topSpecies.map((sp, i) => (
                        <Line key={sp} type="monotone" dataKey={sp} name={sp}
                          stroke={COLORS[i % COLORS.length]} strokeWidth={2} dot={{ r: 4 }} />
                      ))}
                    </LineChart>
                  </ResponsiveContainer>

                  {/* คำบรรยายใต้กราฟ */}
                  <Box sx={{ mt: 2, p: 2, bgcolor: '#e8f5e9', borderRadius: 1, borderLeft: '4px solid #388e3c' }}>
                    <Typography variant="body2" color="text.secondary" sx={{ lineHeight: 1.8 }}>
                      <strong>การอ่านกราฟ:</strong> เส้นแต่ละสีแสดงแนวโน้มของปลาแต่ละชนิดตามปี
                      ทำให้เห็นได้ว่าชนิดใดเพิ่มขึ้น/ลดลง/คงที่ตามเวลา
                      <br />
                      <strong>การตีความ:</strong> เส้นที่เพิ่มหรือลดสะท้อนทั้งการจับ การบันทึก จำนวนเที่ยว เครื่องมือ และสภาพแวดล้อม
                      จึงควรใช้ตั้งสมมติฐานและตรวจร่วมกับดัชนีต่อความยาวมองในแท็บที่เกี่ยวข้องก่อนสรุปการเปลี่ยนแปลงของประชากร
                    </Typography>
                  </Box>
                </CardContent>
              </Card>

              {/* Summary table */}
              <Card>
                <CardContent>
                  <Typography variant="subtitle1" fontWeight="bold" mb={2}>
                    สรุปการเปลี่ยนแปลงชนิดพันธุ์ รายปี
                  </Typography>
                  <TableContainer component={Paper} variant="outlined">
                    <Table size="small">
                      <TableHead>
                        <TableRow sx={{ bgcolor: 'grey.100' }}>
                          <TableCell>ปี</TableCell>
                          <TableCell align="right">รวม (ตัว)</TableCell>
                          {topSpecies.slice(0, 5).map(sp => (
                            <TableCell key={sp} align="right">{sp}</TableCell>
                          ))}
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {yearlyComposition.map(row => (
                          <TableRow key={row.year} hover>
                            <TableCell>{row.year}</TableCell>
                            <TableCell align="right">{row.total}</TableCell>
                            {topSpecies.slice(0, 5).map(sp => (
                              <TableCell key={sp} align="right">
                                {row[sp] || 0}
                                {row.total > 0 && <Typography component="span" variant="caption" color="text.secondary"> ({((row[sp] || 0) / row.total * 100).toFixed(0)}%)</Typography>}
                              </TableCell>
                            ))}
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </TableContainer>
                </CardContent>
              </Card>
            </>
          ) : mode === 'seasonal' ? (
            <>
              {/* Monthly stacked for selected year */}
              <Card sx={{ mb: 3 }}>
                <CardContent>
                  <Typography variant="subtitle1" fontWeight="bold" mb={2}>
                    จำนวนปลาที่จับได้รายเดือน ปี {toThaiYear(year)} แยกตามชนิดพันธุ์
                  </Typography>
                  {monthlyForYear.every(d => d.total === null || d.total === 0) ? (
                    <Alert severity="info">ไม่พบข้อมูลการจับปลาในปี {toThaiYear(year)}</Alert>
                  ) : (
                    <ResponsiveContainer width="100%" height={320}>
                      <BarChart data={monthlyForYear} margin={{ top: 5, right: 20, left: 0, bottom: 5 }}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="month" tick={{ fontSize: 12 }} />
                        <YAxis tick={{ fontSize: 12 }} />
                        <ReTooltip />
                        <Legend />
                        {topSpecies.map((sp, i) => (
                          <Bar key={sp} dataKey={sp} name={sp} stackId="a" fill={COLORS[i % COLORS.length]} />
                        ))}
                      </BarChart>
                    </ResponsiveContainer>
                  )}

                  {/* คำบรรยายใต้กราฟ */}
                  <Box sx={{ mt: 2, p: 2, bgcolor: '#fff3e0', borderRadius: 1, borderLeft: '4px solid #f57c00' }}>
                    <Typography variant="body2" color="text.secondary" sx={{ lineHeight: 1.8 }}>
                      <strong>การอ่านกราฟ:</strong> แต่ละแท่งคือ 1 เดือน — สูงเท่ากับจำนวนรวม สีแต่ละชั้น = ชนิดที่ต่างกัน
                      <br />
                      <strong>การตีความ:</strong> เดือนที่แท่งสูงหมายถึงมีจำนวนปลาที่บันทึกสูงในข้อมูลชุดนี้
                      เดือนที่ไม่มีแท่งคือไม่มีข้อมูลบันทึก ส่วนแท่งเตี้ยหมายถึงจำนวนที่บันทึกต่ำและยังบอกสาเหตุไม่ได้
                    </Typography>
                  </Box>
                </CardContent>
              </Card>

              {/* Monthly pattern for the primary study year */}
              <Card sx={{ mb: 3 }}>
                <CardContent>
                  <Typography variant="subtitle1" fontWeight="bold" mb={2}>
                    รูปแบบฤดูกาล — ค่าเฉลี่ยจำนวนจับรายเดือน ปี {toThaiYear(year)}
                  </Typography>
                  <ResponsiveContainer width="100%" height={280}>
                    <AreaChart data={seasonalPattern} margin={{ top: 5, right: 20, left: 0, bottom: 5 }}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="month" tick={{ fontSize: 12 }} />
                      <YAxis tick={{ fontSize: 12 }} />
                      <ReTooltip />
                      <Area type="monotone" dataKey="catchCount" name="ค่าเฉลี่ยจำนวนที่บันทึก (ตัว/เดือน)" stroke="#1976d2" fill="#bbdefb" strokeWidth={2} connectNulls={false}
                        dot={({ cx, cy, payload, key }) => (
                          payload.catchCount == null ? <g key={key} />
                            : payload.partial
                              ? <circle key={key} cx={cx} cy={cy} r={5} fill="#fff" stroke="#f57c00" strokeWidth={2} />
                              : <circle key={key} cx={cx} cy={cy} r={3} fill="#1976d2" />
                        )}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                  {/* คำบรรยายใต้กราฟ */}
                  <Box sx={{ mt: 2, p: 2, bgcolor: '#e3f2fd', borderRadius: 1, borderLeft: '4px solid #1976d2' }}>
                    <Typography variant="body2" color="text.secondary" sx={{ lineHeight: 1.8 }}>
                      <strong>การอ่านกราฟ:</strong> Area chart นี้แสดงข้อมูลหลักของ<strong>ปี {toThaiYear(year)}</strong>
                      ทุกเดือนตามข้อมูลจริง จุดวงกลมขอบส้ม (○) คือเดือนปัจจุบันที่ยังเก็บข้อมูลไม่ครบทั้งเดือน
                      ค่าจึงอาจต่ำกว่าความเป็นจริง
                      <br />
                      <strong>ฐานการคำนวณ:</strong> แต่ละจุดคือค่าเฉลี่ยของเดือนปฏิทินนั้นจากทุกปีที่มีข้อมูล
                      (รวมเดือนที่ยังเก็บไม่ครบ) · จำนวนปีที่นำมาเฉลี่ยของแต่ละเดือน (n):{' '}
                      {seasonalPattern.filter(row => row.n > 0).map(row => `${row.month} n=${row.n}`).join(' · ') || 'ไม่มีข้อมูล'}
                      <br />
                      ขณะนี้มีข้อมูลปีเดียว ค่าจึงเท่ากับยอดรวมของเดือนนั้น เมื่อเก็บครบหลายปีแล้วจึงจะเป็นค่าเฉลี่ยฤดูกาลที่แท้จริง
                      <br />
                      <strong>การตีความ:</strong> ช่วงที่พื้นที่ใต้เส้นสูงคือเดือนที่ค่าเฉลี่ยจากบันทึกการจับสูง
                      แต่ยังไม่เท่ากับความชุกชุมของประชากรปลา เพราะจำนวนเที่ยวและเครื่องมือจับอาจต่างกัน
                      ช่วงที่ค่าต่ำหมายถึงจำนวนที่บันทึกได้ต่ำ และยังไม่ควรสรุปว่าเป็นฤดูที่ปลาน้อย
                      จนกว่าจะตรวจร่วมกับดัชนีต่อความยาวมองและมีข้อมูลครบทั้งปี
                    </Typography>
                  </Box>
                </CardContent>
              </Card>
            </>
          ) : mode === 'heatmap' ? (
            <Card sx={{ mb: 3 }}>
              <CardContent>
                <Typography variant="subtitle1" fontWeight="bold" mb={0.5}>
                  ตารางความถี่การจับ เดือน × ชนิดปลา (รวมทุกปีที่มีข้อมูล)
                </Typography>
                <Typography variant="body2" color="text.secondary" mb={1}>
                  รวม {heatmap.rows.length} ชนิด: จับมากสุด {heatmap.counts.top} ชนิด
                  {heatmap.counts.iucn > 0 && <> · ปลาในเกณฑ์อนุรักษ์ IUCN {heatmap.counts.iucn} ชนิด</>}
                  {heatmap.counts.heavy > 0 && <> · ปลาตัวใหญ่ (≥ {HEAVY_FISH_KG} กก./ตัว) {heatmap.counts.heavy} ชนิด</>}
                  {' '}· เซลล์เข้ม = เดือนที่จับชนิดนั้นได้มาก · ★ = เดือนพีคของชนิดนั้น
                </Typography>
                <Box display="flex" gap={1} flexWrap="wrap" mb={2}>
                  {THREATENED.map(code => (
                    <Chip key={code} size="small" label={`${code} ${IUCN_LABELS[code]}`}
                      sx={{ bgcolor: IUCN_COLORS[code], color: '#fff', fontWeight: 'bold', fontSize: 11 }} />
                  ))}
                  <Chip size="small" variant="outlined" label={`⬤ ปลาตัวใหญ่ ≥ ${HEAVY_FISH_KG} กก./ตัว`} />
                </Box>
                {heatmap.rows.length === 0 ? (
                  <Alert severity="info">ไม่พบข้อมูล</Alert>
                ) : (
                  <Box sx={{ overflowX: 'auto' }}>
                    {/* เลเยอร์กราฟระดับน้ำโขงรายเดือน (เชียงคาน) จัดแกน x ให้ตรงคอลัมน์เดือนของตาราง */}
                    {hasWaterData && (
                      <Box sx={{ minWidth: HM_MIN_WIDTH, mb: 0.5 }}>
                        <Typography variant="caption" color="text.secondary" sx={{ pl: `${HM_NAME_COL}px`, display: 'block' }}>
                          ระดับน้ำโขงเฉลี่ยรายเดือน (สถานีเชียงคาน, ม.) ปี {toThaiYear(year)}
                        </Typography>
                        <Box sx={{ height: 120 }}>
                          <ResponsiveContainer width="100%" height="100%">
                            {/* จัดพื้นที่กราฟให้ตรงกับ 12 คอลัมน์เดือนของตาราง:
                                - ขอบซ้ายของ plot = HM_NAME_COL (คอลัมน์ชื่อปลา) โดย margin.left = HM_NAME_COL − ความกว้าง YAxis
                                  (YAxis ขนาด WATER_YAXIS_W กินพื้นที่ใน plot จึงต้องหักออกจาก margin ไม่งั้นจุดเลื่อนขวา)
                                - ขอบขวา = คอลัมน์รวม
                                - XAxis padding ครึ่งคอลัมน์ หัว/ท้าย → จุดแต่ละเดือนอยู่กลางคอลัมน์ (ไม่ชิดขอบ plot) */}
                            <ComposedChart data={waterChartData} margin={{ top: 4, right: HM_TOTAL_COL, left: HM_NAME_COL - WATER_YAXIS_W, bottom: 0 }}>
                              <CartesianGrid strokeDasharray="3 3" vertical={false} />
                              <XAxis dataKey="month" tick={{ fontSize: 10 }} interval={0} axisLine={false} tickLine={false}
                                padding={{ left: HM_MONTH_COL / 2, right: HM_MONTH_COL / 2 }} />
                              <YAxis tick={{ fontSize: 10 }} width={WATER_YAXIS_W} domain={['auto', 'auto']} />
                              <ReTooltip formatter={(v) => [`${v} ม.`, 'ระดับน้ำ']} />
                              <Area type="monotone" dataKey="level" name="ระดับน้ำ (ม.)" stroke="#0277bd" fill="#b3e5fc" strokeWidth={2} connectNulls={false} dot={{ r: 3, fill: '#0277bd' }} />
                            </ComposedChart>
                          </ResponsiveContainer>
                        </Box>
                      </Box>
                    )}
                    <TableContainer component={Paper} variant="outlined">
                    <Table size="small" sx={{ tableLayout: 'fixed', minWidth: HM_MIN_WIDTH, '& td, & th': { px: 1, py: 0.5, textAlign: 'center', whiteSpace: 'nowrap' } }}>
                      <colgroup>
                        <col style={{ width: HM_NAME_COL }} />
                        {MONTH_LABELS.map((m) => <col key={m} style={{ width: HM_MONTH_COL }} />)}
                        <col style={{ width: HM_TOTAL_COL }} />
                      </colgroup>
                      <TableHead>
                        <TableRow sx={{ bgcolor: 'grey.100' }}>
                          <TableCell sx={{ textAlign: 'left !important', position: 'sticky', left: 0, bgcolor: 'grey.100', zIndex: 1 }}>ชนิดปลา</TableCell>
                          {MONTH_LABELS.map((m, i) => (
                            <TableCell key={m}>
                              {m}
                              {i === heatmap.partialMonthIndex && (
                                <Typography component="span" variant="caption" color="warning.main"> ○</Typography>
                              )}
                            </TableCell>
                          ))}
                          <TableCell sx={{ fontWeight: 'bold' }}>รวม</TableCell>
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {heatmap.rows.map(row => (
                          <TableRow key={row.name} hover>
                            <TableCell sx={{ textAlign: 'left !important', position: 'sticky', left: 0, bgcolor: 'background.paper', zIndex: 1, whiteSpace: 'normal !important' }} title={row.name}>
                              <Box display="flex" alignItems="center" gap={0.5} flexWrap="wrap">
                                <span>{row.name}</span>
                                {row.isThreatened && (
                                  <Chip size="small" label={row.iucn}
                                    sx={{ height: 18, fontSize: 10, fontWeight: 'bold', bgcolor: IUCN_COLORS[row.iucn], color: '#fff', '& .MuiChip-label': { px: 0.75 } }} />
                                )}
                                {row.isHeavy && (
                                  <Chip size="small" variant="outlined" label={`${row.avgWeight.toFixed(1)} กก.`}
                                    sx={{ height: 18, fontSize: 10, '& .MuiChip-label': { px: 0.75 } }} />
                                )}
                              </Box>
                            </TableCell>
                            {row.months.map((v, i) => {
                              const isPeak = i === row.peakIndex && row.peakValue > 0;
                              return (
                                <TableCell
                                  key={i}
                                  sx={{
                                    bgcolor: cellColor(v, row.peakValue),
                                    color: v / (row.peakValue || 1) > 0.6 ? '#fff' : 'text.primary',
                                    fontWeight: isPeak ? 'bold' : 'normal',
                                  }}
                                >
                                  {v > 0 ? v : ''}
                                  {isPeak && <Typography component="span" sx={{ color: '#f57c00', ml: 0.25 }}>★</Typography>}
                                </TableCell>
                              );
                            })}
                            <TableCell sx={{ fontWeight: 'bold' }}>{row.total}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                    </TableContainer>
                  </Box>
                )}

                {/* คำบรรยายใต้ตาราง */}
                <Box sx={{ mt: 2, p: 2, bgcolor: '#e3f2fd', borderRadius: 1, borderLeft: '4px solid #1976d2' }}>
                  <Typography variant="body2" color="text.secondary" sx={{ lineHeight: 1.8 }}>
                    <strong>การอ่านตาราง:</strong> แต่ละแถวคือปลา 1 ชนิด แต่ละคอลัมน์คือเดือนปฏิทิน (รวมทุกปี)
                    ความเข้มของสีในแต่ละแถวเทียบกับเดือนที่ชนิดนั้นจับได้มากที่สุด (★ คือเดือนพีค) —
                    จึงเห็น<strong>รูปแบบฤดูกาลเฉพาะของแต่ละชนิด</strong> ได้แม้ชนิดที่จับได้น้อย
                    <br />
                    <strong>การคัดชนิดที่แสดง:</strong> รวม 3 กลุ่ม — ปลาที่จับได้มากที่สุด 15 ชนิด,
                    ปลาที่อยู่ในเกณฑ์อนุรักษ์ IUCN (ป้ายสี <span style={{ color: IUCN_COLORS.CR, fontWeight: 'bold' }}>CR</span>/
                    <span style={{ color: IUCN_COLORS.EN, fontWeight: 'bold' }}>EN</span>/
                    <span style={{ color: IUCN_COLORS.VU, fontWeight: 'bold' }}>VU</span>/
                    <span style={{ color: IUCN_COLORS.NT, fontWeight: 'bold' }}>NT</span>),
                    และปลาตัวใหญ่ที่น้ำหนักเฉลี่ย ≥ {HEAVY_FISH_KG} กก./ตัว (ป้ายบอกน้ำหนักต่อตัว) —
                    เพื่อไม่ให้ตารางมีแต่ปลาเล็กที่จับบ่อย แต่เห็นปลาสำคัญเชิงนิเวศ/เศรษฐกิจที่จับไม่บ่อยด้วย
                    <br />
                    น้ำหนักต่อตัวคำนวณจาก น้ำหนักรวม ÷ จำนวนตัวที่ชั่งแล้ว (ไม่รวมตัวที่ไม่ได้ชั่ง)
                    ปลาที่ยังไม่มีการชั่งน้ำหนักเลยจะไม่ติดเกณฑ์ตัวใหญ่แม้จริง ๆ จะตัวใหญ่
                    และสถานะ IUCN อ้างอิงจากข้อมูลในระบบ (field <code>iucn_status</code>) ชนิดที่ยังไม่ระบุสถานะจะไม่ติดกลุ่มอนุรักษ์
                    <br />
                    {hasWaterData && (
                      <>
                        <strong>เลเยอร์ระดับน้ำ:</strong> เส้น/พื้นที่สีฟ้าด้านบนคือระดับน้ำโขงเฉลี่ยรายเดือน
                        (สถานีเชียงคาน หน่วยเมตร) จัดแกนเดือนให้ตรงกับคอลัมน์ของตาราง ใช้ดูว่าเดือนพีคของการจับปลา
                        สัมพันธ์กับช่วงน้ำขึ้น/น้ำลงหรือไม่ — ปลาหลายชนิดอพยพขึ้นเหนือช่วงน้ำหลาก (พ.ค.–ต.ค.)
                        และลงช่วงน้ำลด เดือนที่ไม่มีข้อมูลระดับน้ำจะเว้นช่องว่างไว้
                        <br />
                      </>
                    )}
                    <strong>การตีความสำหรับการอพยพ:</strong> หากเดือนพีคของหลายชนิดกระจุกในช่วงเดียวกัน
                    อาจบ่งชี้ช่วงอพยพ/วางไข่ร่วมกัน ส่วนชนิดที่พีคต่างเดือนกันสะท้อนจังหวะการเข้ามาที่ต่างกัน
                    ทั้งนี้เป็นจำนวนที่<strong>บันทึกว่าจับได้</strong> ไม่ได้ปรับด้วยความพยายามในการจับ (จำนวนเที่ยว/เครื่องมือ)
                    จึงใช้ตั้งสมมติฐานการอพยพ แล้วตรวจยืนยันร่วมกับข้อมูลระดับน้ำและความพยายามจับก่อนสรุป
                    {heatmap.partialMonthIndex >= 0 && (
                      <>
                        <br />
                        <Typography component="span" variant="caption" color="warning.main">○</Typography>
                        {' '}คือเดือนปัจจุบันที่ยังเก็บข้อมูลไม่ครบทั้งเดือน ค่าจึงอาจต่ำกว่าความเป็นจริง
                      </>
                    )}
                  </Typography>
                </Box>
              </CardContent>
            </Card>
          ) : (
            <>
              <Card>
                <CardContent>
                  <Typography variant="subtitle1" fontWeight="bold" mb={2}>
                    น้ำหนักเฉลี่ยและช่วงความยาวปลา รายเดือน
                  </Typography>
                  <ResponsiveContainer width="100%" height={300}>
                    <ComposedChart data={effortTrend} margin={{ top: 5, right: 30, left: 0, bottom: 5 }}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="month" tick={{ fontSize: 12 }} />
                      <YAxis yAxisId="weight" tick={{ fontSize: 12 }} />
                      <YAxis yAxisId="length" orientation="right" tick={{ fontSize: 12 }} />
                      <ReTooltip />
                      <Legend />
                      <Bar yAxisId="weight" dataKey="averageWeight" name="น้ำหนักเฉลี่ย (กก./ตัว, เฉพาะปลาที่ชั่งแล้ว)" fill="#80cbc4" />
                      <Line yAxisId="length" dataKey="minLength" name="ความยาวต่ำสุด (ซม.)" stroke="#f57c00" connectNulls={false} />
                      <Line yAxisId="length" dataKey="maxLength" name="ความยาวสูงสุด (ซม.)" stroke="#c62828" connectNulls={false} />
                    </ComposedChart>
                  </ResponsiveContainer>
                  <Alert severity="warning" sx={{ mt: 2 }}>
                    เส้นความยาวเป็นค่าต่ำสุด–สูงสุดของกลุ่มตัวอย่างที่บันทึกในเดือนนั้น ไม่ใช่ข้อมูลความยาวรายตัว จึงใช้ดูขอบเขตขนาดและไม่ใช้สร้าง histogram หรือสมการน้ำหนัก–ความยาว
                  </Alert>
                  <TableContainer component={Paper} variant="outlined" sx={{ mt: 2 }}>
                    <Table size="small"><TableHead><TableRow><TableCell>เดือน</TableCell><TableCell align="right">บันทึกมองที่มีความยาว</TableCell><TableCell align="right">มองที่ขาดความยาว</TableCell><TableCell align="right">ช่วงขนาด (ซม.)</TableCell><TableCell align="right">รายการปลาที่มีช่วงขนาด (n)</TableCell><TableCell align="right">ปลาที่ชั่งน้ำหนักแล้ว (ตัว)</TableCell></TableRow></TableHead><TableBody>
                      {effortTrend.map(row => <TableRow key={row.month} sx={{ opacity: row.hasData ? 1 : 0.5 }}><TableCell>{row.month}</TableCell><TableCell align="right">{row.gillnetRecords}</TableCell><TableCell align="right">{row.missingLength}</TableCell><TableCell align="right">{row.minLength == null ? '—' : `${row.minLength}–${row.maxLength}`}</TableCell><TableCell align="right">{row.sizeRangeEntries || '—'}</TableCell><TableCell align="right">{row.weighedCount || '—'}</TableCell></TableRow>)}
                    </TableBody></Table>
                  </TableContainer>
                </CardContent>
              </Card>
            </>
          )}
        </>
      )}
    </Container>
  );
}
