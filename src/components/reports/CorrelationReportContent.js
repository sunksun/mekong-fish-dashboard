'use client';

import { useState, useEffect, useMemo } from 'react';
import {
  Box, Container, Typography, Card, CardContent, CircularProgress,
  Alert, Select, MenuItem, FormControl, InputLabel, Chip
} from '@mui/material';
import {
  ScatterChart, Scatter, XAxis, YAxis, CartesianGrid, ZAxis,
  Tooltip as ReTooltip, ResponsiveContainer, LineChart, Line, Legend,
  ComposedChart, Bar
} from 'recharts';
import { Waves, InfoOutlined } from '@mui/icons-material';
import { authFetch } from '@/lib/api-client';
import { getFishName, getFishCount, isExcludedOrPlaceholder } from '@/lib/firestore-helpers';
import { toThaiYear } from '@/lib/date-format';
import { PRIMARY_STUDY_YEAR } from '@/lib/research-period';

const CURRENT_YEAR = PRIMARY_STUDY_YEAR;
const YEAR_OPTIONS = [PRIMARY_STUDY_YEAR];
const FISH_METRICS = {
  countPer100mDay: { label: 'ดัชนีจำนวนต่อมอง 100 ม./วันบันทึก', short: 'ตัว/100 ม./วันบันทึก', nominal: true },
  kgPer100mDay: { label: 'ดัชนีน้ำหนักต่อมอง 100 ม./วันบันทึก', short: 'กก./100 ม./วันบันทึก', nominal: true },
  fishCount: { label: 'จำนวนปลารวม (ค่าดิบ)', short: 'ตัว' },
  fishWeight: { label: 'น้ำหนักปลารวม (ค่าดิบ)', short: 'กก.' },
  averageWeight: { label: 'น้ำหนักเฉลี่ยต่อตัว', short: 'กก./ตัว' },
  minLength: { label: 'ความยาวต่ำสุดของกลุ่มตัวอย่าง', short: 'ซม.', sizeRange: true },
  maxLength: { label: 'ความยาวสูงสุดของกลุ่มตัวอย่าง', short: 'ซม.', sizeRange: true },
};

function pearsonR(xs, ys) {
  const n = xs.length;
  if (n < 3) return null;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  const num = xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0);
  const den = Math.sqrt(
    xs.reduce((s, x) => s + (x - mx) ** 2, 0) *
    ys.reduce((s, y) => s + (y - my) ** 2, 0)
  );
  return den === 0 ? null : Math.round((num / den) * 1000) / 1000;
}

function rInterpretation(r) {
  const abs = Math.abs(r);
  const dir = r >= 0 ? 'บวก' : 'ลบ';
  if (abs >= 0.8) return `ความสัมพันธ์${dir}แข็งแกร่งมาก (r = ${r})`;
  if (abs >= 0.6) return `ความสัมพันธ์${dir}แข็งแกร่ง (r = ${r})`;
  if (abs >= 0.4) return `ความสัมพันธ์${dir}ปานกลาง (r = ${r})`;
  if (abs >= 0.2) return `ความสัมพันธ์${dir}อ่อน (r = ${r})`;
  return `แทบไม่มีความสัมพันธ์ (r = ${r})`;
}

export default function CorrelationReportContent() {
  const [year, setYear] = useState(String(CURRENT_YEAR));
  const [fishingData, setFishingData] = useState([]);
  const [waterData, setWaterData] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [quality, setQuality] = useState(null);
  const [fishMetric, setFishMetric] = useState('countPer100mDay');

  useEffect(() => {
    setLoading(true);
    setError(null);

    Promise.all([
      // ดึงจาก summary endpoint (Admin SDK ฝั่ง server, filter ปีให้แล้วด้วย ?year=)
      // แทน query fishingRecords ตรงด้วย client SDK — endpoint ส่งเฉพาะ
      // { date, fishList:[{name,count,weight}] } ไม่มี PII หลุดลง browser
      authFetch(`/api/fishing-records/summary?year=${encodeURIComponent(year)}`).then(r => r.json()),
      authFetch('/api/reports/water-level-analysis').then(r => r.json()),
    ])
      .then(([fishRes, waterRes]) => {
        if (!fishRes.success) throw new Error(fishRes.error || 'โหลดข้อมูลการจับปลาไม่สำเร็จ');
        if (!waterRes.success) throw new Error(waterRes.error || 'โหลดข้อมูลระดับน้ำไม่สำเร็จ');
        // Aggregate fishing by month (server already filtered to ?year=)
        const monthMap = {};
        (fishRes.data || []).forEach(d => {
          const key = d.month;
          if (!key) return;
          if (!monthMap[key]) monthMap[key] = {
            totalCount: 0, totalWeight: 0, records: 0,
            effortCount: 0, effortWeight: 0, effortUnits100m: 0,
            eligibleRecords: 0, missingNetLengthRecords: 0,
            minLength: null, maxLength: null,
          };
          let recordCount = 0;
          let recordWeight = 0;
          let hasAnalyzedFish = false;
          (d.fishList || []).forEach(f => {
            if (isExcludedOrPlaceholder(getFishName(f))) return; // ตัดกุ้งและปลาไม่ทราบชื่อ/placeholder ออกจากรายงาน
            const count = getFishCount(f);
            const weight = parseFloat(f.weight) || 0;
            hasAnalyzedFish = true;
            recordCount += count;
            recordWeight += weight;
            const minLength = Number(f.minLength);
            const maxLength = Number(f.maxLength);
            if (Number.isFinite(minLength) && minLength > 0 && Number.isFinite(maxLength) && maxLength >= minLength) {
              monthMap[key].minLength = monthMap[key].minLength === null ? minLength : Math.min(monthMap[key].minLength, minLength);
              monthMap[key].maxLength = monthMap[key].maxLength === null ? maxLength : Math.max(monthMap[key].maxLength, maxLength);
            }
          });
          monthMap[key].totalCount += recordCount;
          monthMap[key].totalWeight += recordWeight;
          if (hasAnalyzedFish && d.nominalEffort?.eligible && Number(d.nominalEffort.lengthUnits100m) > 0) {
            monthMap[key].effortCount += recordCount;
            monthMap[key].effortWeight += recordWeight;
            monthMap[key].effortUnits100m += Number(d.nominalEffort.lengthUnits100m);
            monthMap[key].eligibleRecords += 1;
          } else if (hasAnalyzedFish && d.gear?.family === 'gillnet') monthMap[key].missingNetLengthRecords += 1;
          monthMap[key].records += 1;
        });
        setFishingData(monthMap);
        setQuality(fishRes.quality || null);

        // Average water level by month
        if (waterRes.success) {
          const wMap = {};
          (waterRes.dailySeries || []).filter(r => r.date?.startsWith(`${year}-`)).forEach(r => {
            if (!r.date) return;
            // Server already filters to the requested year (?year=)
            const [y, m] = r.date.split('-');
            const key = `${y}-${m}`;
            if (!wMap[key]) wMap[key] = { sum: 0, count: 0 };
            if (r.level == null || !Number.isFinite(Number(r.level))) return;
            wMap[key].sum += Number(r.level);
            wMap[key].count += 1;
          });
          setWaterData(wMap);
        }
      })
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
  }, [year]);

  const combined = useMemo(() => {
    const months = Array.from({ length: 12 }, (_, i) => {
      const m = String(i + 1).padStart(2, '0');
      const key = `${year}-${m}`;
      const fish = fishingData[key] || {};
      const water = waterData[key] || {};
      const avgRaw = water.count > 0 ? water.sum / water.count : null;
      const avgWater = avgRaw !== null && Number.isFinite(avgRaw) ? Math.round(avgRaw * 10) / 10 : null;
      const hasFishingRecords = (fish.records || 0) > 0;
      return {
        period: `${m}/${String(toThaiYear(year)).slice(2)}`,
        waterLevel: avgWater,
        fishCount: hasFishingRecords ? (fish.totalCount || 0) : null,
        fishWeight: hasFishingRecords ? Math.round((fish.totalWeight || 0) * 10) / 10 : null,
        countPer100mDay: fish.effortUnits100m > 0 ? fish.effortCount / fish.effortUnits100m : null,
        kgPer100mDay: fish.effortUnits100m > 0 ? fish.effortWeight / fish.effortUnits100m : null,
        averageWeight: hasFishingRecords && fish.totalCount > 0 ? fish.totalWeight / fish.totalCount : null,
        minLength: fish.minLength ?? null,
        maxLength: fish.maxLength ?? null,
        eligibleRecords: fish.eligibleRecords || 0,
        missingNetLengthRecords: fish.missingNetLengthRecords || 0,
        records: fish.records || 0,
      };
    });
    return months;
  }, [fishingData, waterData, year]);

  const scatterPoints = combined.filter(d => d.waterLevel !== null && d[fishMetric] !== null);

  const r = useMemo(() => {
    if (scatterPoints.length < 3) return null;
    return pearsonR(
      scatterPoints.map(d => d.waterLevel),
      scatterPoints.map(d => d[fishMetric])
    );
  }, [fishMetric, scatterPoints]);

  const effortCounts = useMemo(() => combined.reduce((totals, row) => ({
    eligible: totals.eligible + row.eligibleRecords,
    missingLength: totals.missingLength + row.missingNetLengthRecords,
  }), { eligible: 0, missingLength: 0 }), [combined]);
  const metric = FISH_METRICS[fishMetric];

  return (
    <Container maxWidth="xl" sx={{ py: 3 }}>
      {/* Header */}
      <Box display="flex" alignItems="center" gap={2} mb={3}>
        <Waves sx={{ fontSize: 36, color: 'primary.main' }} />
        <Box>
          <Typography variant="h5" fontWeight="bold">ความสัมพันธ์สิ่งแวดล้อม</Typography>
          <Typography variant="body2" color="text.secondary">
            ระดับน้ำแม่น้ำโขง vs ตัวชี้วัดการจับปลาและขนาดปลารายเดือน
          </Typography>
        </Box>
      </Box>

      {/* Controls */}
      <Box display="flex" gap={2} mb={3} flexWrap="wrap" alignItems="center">
        <FormControl size="small" sx={{ minWidth: 120 }}>
          <InputLabel>ปี</InputLabel>
          <Select value={year} label="ปี" onChange={e => setYear(e.target.value)}>
            {YEAR_OPTIONS.map(y => (
              <MenuItem key={y} value={String(y)}>{toThaiYear(y)}</MenuItem>
            ))}
          </Select>
        </FormControl>
        <FormControl size="small" sx={{ minWidth: 320 }}>
          <InputLabel>ตัวแปรปลา</InputLabel>
          <Select value={fishMetric} label="ตัวแปรปลา" onChange={e => setFishMetric(e.target.value)}>
            {Object.entries(FISH_METRICS).map(([key, item]) => <MenuItem key={key} value={key}>{item.label}</MenuItem>)}
          </Select>
        </FormControl>
        {r !== null && (
          <Chip
            icon={<InfoOutlined />}
            label={rInterpretation(r)}
            color={Math.abs(r) >= 0.6 ? 'primary' : Math.abs(r) >= 0.4 ? 'warning' : 'default'}
            variant="outlined"
          />
        )}
      </Box>

      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
      {Number(year) === CURRENT_YEAR && quality?.coverage?.currentMonthPartial && (
        <Alert severity="warning" sx={{ mb: 2 }}>เดือนปัจจุบันยังเก็บข้อมูลไม่ครบ และไม่ควรเปรียบเทียบกับเดือนเต็มโดยตรง</Alert>
      )}
      <Alert severity="info" sx={{ mb: 2 }}>
        วิเคราะห์เฉพาะเดือนที่มีทั้งระดับน้ำและค่า {metric.label} (n = {scatterPoints.length}) ผลเป็นความสัมพันธ์เชิงสำรวจและไม่แสดงเหตุ–ผล
        {metric.nominal ? ` ดัชนีใช้บันทึกมองที่มีความยาว ${effortCounts.eligible} บันทึก และตัดมองที่ขาดความยาว ${effortCounts.missingLength} บันทึก จำนวนเที่ยวต่อวันไม่ได้เก็บ จึงไม่ใช่ CPUE ต่อเที่ยว` : ' ตัวแปรนี้ไม่ได้ปรับด้วยจำนวนเที่ยวหรือความยาวเครื่องมือ'}
        {metric.sizeRange ? ' ค่าความยาวเป็นขอบเขตของกลุ่มตัวอย่าง ไม่ใช่ค่าเฉลี่ยรายตัว' : ''}
      </Alert>

      {loading ? (
        <Box display="flex" justifyContent="center" py={8}><CircularProgress /></Box>
      ) : (
        <>
          {/* Dual-axis trend chart */}
          <Card sx={{ mb: 3 }}>
            <CardContent>
              <Typography variant="subtitle1" fontWeight="bold" mb={2}>
                แนวโน้มระดับน้ำ (ม.) และ{metric.label} รายเดือน {toThaiYear(year)}
              </Typography>
              {combined.every(d => d.records === 0) ? (
                <Alert severity="info">ไม่พบข้อมูลการจับปลาในปี {toThaiYear(year)}</Alert>
              ) : (
                <ResponsiveContainer width="100%" height={320}>
                  <ComposedChart data={combined} margin={{ top: 5, right: 30, left: 0, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="period" tick={{ fontSize: 12 }} />
                    <YAxis yAxisId="water" label={{ value: 'ระดับน้ำ (ม.)', angle: -90, position: 'insideLeft', offset: 10, style: { fontSize: 11 } }} tick={{ fontSize: 12 }} />
                    <YAxis yAxisId="fish" orientation="right" label={{ value: metric.short, angle: 90, position: 'insideRight', offset: 10, style: { fontSize: 11 } }} tick={{ fontSize: 12 }} />
                    <ReTooltip />
                    <Legend />
                    <Bar yAxisId="fish" dataKey={fishMetric} name={metric.label} fill="#90caf9" radius={[4, 4, 0, 0]} />
                    <Line yAxisId="water" type="monotone" dataKey="waterLevel" name="ระดับน้ำ (ม.)" stroke="#1976d2" strokeWidth={2} dot={{ r: 4 }} connectNulls />
                  </ComposedChart>
                </ResponsiveContainer>
              )}

              {/* คำบรรยายใต้กราฟ */}
              <Box sx={{ mt: 2, p: 2, bgcolor: '#e3f2fd', borderRadius: 1, borderLeft: '4px solid #1976d2' }}>
                <Typography variant="body2" color="text.secondary" sx={{ lineHeight: 1.8 }}>
                  <strong>การอ่านกราฟ:</strong> กราฟแสดงความสัมพันธ์ระหว่างระดับน้ำแม่น้ำโขง (เส้นน้ำเงิน, แกนซ้าย)
                  กับ{metric.label} (แท่งฟ้า, แกนขวา) ในแต่ละเดือน
                  <br />
                  <strong>การตีความ:</strong> ใช้ดูว่าระดับน้ำและจำนวนที่บันทึกว่าจับได้เปลี่ยนไปในช่วงเวลาเดียวกันหรือไม่
                  {r !== null && (
                    <>
                      <br />
                      <strong>สรุป:</strong> {rInterpretation(r)} —{' '}
                      {Math.abs(r) >= 0.6
                        ? 'พบรูปแบบร่วมกันค่อนข้างชัด แต่ยังสรุปไม่ได้ว่าระดับน้ำเป็นสาเหตุ'
                        : Math.abs(r) >= 0.4
                        ? 'พบความสัมพันธ์ระดับปานกลาง แต่ยังบอกเหตุและผลไม่ได้'
                        : 'ยังไม่พบความสัมพันธ์เชิงเส้นชัดเจนจากชุดข้อมูลนี้'}
                    </>
                  )}
                </Typography>
              </Box>
            </CardContent>
          </Card>

          {/* Scatter chart */}
          <Card sx={{ mb: 3 }}>
            <CardContent>
              <Typography variant="subtitle1" fontWeight="bold" mb={2}>
                Scatter Plot — ระดับน้ำ vs {metric.label}
              </Typography>
              {scatterPoints.length < 3 ? (
                <Alert severity="info">ข้อมูลไม่เพียงพอสำหรับคำนวณความสัมพันธ์ (ต้องการอย่างน้อย 3 เดือนที่มีทั้งระดับน้ำและการจับปลา)</Alert>
              ) : (
                <ResponsiveContainer width="100%" height={300}>
                  <ScatterChart margin={{ top: 10, right: 20, bottom: 20, left: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="waterLevel" name="ระดับน้ำ (ม.)" label={{ value: 'ระดับน้ำ (ม.)', position: 'insideBottom', offset: -10, style: { fontSize: 12 } }} tick={{ fontSize: 12 }} />
                    <YAxis dataKey={fishMetric} name={metric.label} label={{ value: metric.short, angle: -90, position: 'insideLeft', offset: 10, style: { fontSize: 11 } }} tick={{ fontSize: 12 }} />
                    <ZAxis range={[60, 60]} />
                    <ReTooltip cursor={{ strokeDasharray: '3 3' }} formatter={(v, n) => [v, n]} />
                    <Scatter name="เดือน" data={scatterPoints} fill="#1976d2" />
                  </ScatterChart>
                </ResponsiveContainer>
              )}

              {/* คำบรรยายใต้กราฟ */}
              <Box sx={{ mt: 2, p: 2, bgcolor: '#f3e5f5', borderRadius: 1, borderLeft: '4px solid #7b1fa2' }}>
                <Typography variant="body2" color="text.secondary" sx={{ lineHeight: 1.8 }}>
                  <strong>การอ่านกราฟ:</strong> แต่ละจุดคือ 1 เดือน — แกน X คือระดับน้ำเฉลี่ย (ม.)
                  แกน Y คือ{metric.label}ในเดือนนั้น
                  <br />
                  <strong>การตีความ:</strong> หากจุดเรียงตัวเฉียงขึ้น ตัวแปรทั้งสองมีแนวโน้มเพิ่มพร้อมกัน
                  หากเรียงเฉียงลง ตัวแปรหนึ่งมีแนวโน้มลดเมื่ออีกตัวเพิ่ม หากกระจัดกระจายยังไม่พบความสัมพันธ์เชิงเส้นชัดเจน
                  <br />
                  Scatter Plot ช่วยให้เห็นภาพรวมที่ตัวเลข r เพียงอย่างเดียวไม่บอก —
                  เช่น มี outlier หรือความสัมพันธ์ที่ไม่เป็นเชิงเส้นหรือไม่
                </Typography>
              </Box>
            </CardContent>
          </Card>

          {/* Weight correlation */}
          <Card>
            <CardContent>
              <Typography variant="subtitle1" fontWeight="bold" mb={2}>
                น้ำหนักปลาที่จับได้รายเดือน (กก.) {toThaiYear(year)}
              </Typography>
              <ResponsiveContainer width="100%" height={240}>
                <ComposedChart data={combined} margin={{ top: 5, right: 20, left: 0, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="period" tick={{ fontSize: 12 }} />
                  <YAxis yAxisId="weight" tick={{ fontSize: 12 }} />
                  <YAxis yAxisId="water" orientation="right" tick={{ fontSize: 12 }} />
                  <ReTooltip />
                  <Legend />
                  <Bar yAxisId="weight" dataKey="fishWeight" name="น้ำหนัก (กก.)" fill="#a5d6a7" radius={[4, 4, 0, 0]} />
                  <Line yAxisId="water" type="monotone" dataKey="waterLevel" name="ระดับน้ำ (ม.)" stroke="#1976d2" strokeWidth={2} dot={{ r: 3 }} connectNulls />
                </ComposedChart>
              </ResponsiveContainer>

              {/* คำบรรยายใต้กราฟ */}
              <Box sx={{ mt: 2, p: 2, bgcolor: '#e8f5e9', borderRadius: 1, borderLeft: '4px solid #388e3c' }}>
                <Typography variant="body2" color="text.secondary" sx={{ lineHeight: 1.8 }}>
                  <strong>การอ่านกราฟ:</strong> เปรียบเทียบน้ำหนักรวมของปลาที่จับได้ (แท่งเขียว, กก.)
                  กับระดับน้ำ (เส้นน้ำเงิน, ม.) รายเดือน
                  <br />
                  <strong>การตีความ:</strong> น้ำหนักรวมสะท้อนคุณภาพของการจับ — บางครั้งจับได้จำนวนน้อย
                  แต่ขนาดใหญ่ (น้ำหนักสูง) อาจเหมาะกับช่วงระดับน้ำเฉพาะ
                  ใช้คู่กับกราฟแรก (จำนวนตัว) จะเห็นภาพรวมการประมงในแต่ละฤดู
                </Typography>
              </Box>
            </CardContent>
          </Card>
        </>
      )}
    </Container>
  );
}
