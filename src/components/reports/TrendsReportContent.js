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

export default function TrendsReportContent() {
  const [mode, setMode] = useState('species');
  const [year, setYear] = useState(String(CURRENT_YEAR));
  const [rawData, setRawData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [quality, setQuality] = useState(null);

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

        (res.data || []).forEach(d => {
          const monthKey = d.month;
          if (!monthKey) return;
          const y = Number(monthKey.slice(0, 4));
          const mo = Number(monthKey.slice(5, 7)) - 1;
          const yearKey = String(y);

          if (!byMonth[monthKey]) byMonth[monthKey] = {};
          if (!byYear[yearKey]) byYear[yearKey] = {};
          if (!monthlyEffort[monthKey]) monthlyEffort[monthKey] = {
            totalCount: 0, totalWeight: 0, effortCount: 0, effortWeight: 0,
            effortUnits100m: 0, eligibleRecords: 0, missingNetLengthRecords: 0,
            minLength: null, maxLength: null, sizeRangeEntries: 0,
          };
          let recordCount = 0;
          let recordWeight = 0;
          let hasAnalyzedFish = false;

          (d.fishList || []).forEach(f => {
            const name = getFishName(f);
            if (isExcludedOrPlaceholder(name)) return; // ตัดกุ้งและปลาไม่ทราบชื่อ/placeholder ออกจากรายงาน
            const count = getFishCount(f);
            const weight = Number(f.weight) || 0;
            hasAnalyzedFish = true;
            recordCount += count;
            recordWeight += weight;
            byMonth[monthKey][name] = (byMonth[monthKey][name] || 0) + count;
            byYear[yearKey][name] = (byYear[yearKey][name] || 0) + count;
            if (!speciesMonthly[name]) speciesMonthly[name] = Array(12).fill(0);
            speciesMonthly[name][mo] += count;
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
          if (hasAnalyzedFish && d.nominalEffort?.eligible && Number(d.nominalEffort.lengthUnits100m) > 0) {
            stats.effortCount += recordCount;
            stats.effortWeight += recordWeight;
            stats.effortUnits100m += Number(d.nominalEffort.lengthUnits100m);
            stats.eligibleRecords += 1;
          } else if (hasAnalyzedFish && d.gear?.family === 'gillnet') stats.missingNetLengthRecords += 1;
        });

        setRawData({ byMonth, byYear, speciesMonthly, monthlyEffort });
        setQuality(res.quality || null);
      })
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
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
    return MONTH_LABELS.map((label, i) => {
      const suffix = `-${String(i + 1).padStart(2, '0')}`;
      const currentMonth = bangkokMonthKey(new Date());
      const observed = Object.entries(rawData.byMonth)
        .filter(([key]) => key.endsWith(suffix) && key !== currentMonth)
        .map(([, speciesMap]) => Object.values(speciesMap).reduce((a, b) => a + b, 0));
      return { month: label, catchCount: observed.length ? observed[0] : null, n: observed.length };
    });
  }, [rawData]);

  const effortTrend = useMemo(() => {
    if (!rawData) return [];
    return MONTH_LABELS.map((month, index) => {
      const key = `${year}-${String(index + 1).padStart(2, '0')}`;
      const stats = rawData.monthlyEffort[key];
      if (!stats) return { month, countIndex: null, weightIndex: null, averageWeight: null, minLength: null, maxLength: null, eligibleRecords: 0, missingLength: 0 };
      return {
        month,
        countIndex: stats.effortUnits100m > 0 ? stats.effortCount / stats.effortUnits100m : null,
        weightIndex: stats.effortUnits100m > 0 ? stats.effortWeight / stats.effortUnits100m : null,
        averageWeight: stats.totalCount > 0 ? stats.totalWeight / stats.totalCount : null,
        minLength: stats.minLength,
        maxLength: stats.maxLength,
        eligibleRecords: stats.eligibleRecords,
        missingLength: stats.missingNetLengthRecords,
      };
    });
  }, [rawData, year]);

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
          <ToggleButton value="effort">ดัชนีมองและขนาดปลา</ToggleButton>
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
        {mode === 'effort'
          ? 'ดัชนีมองปรับด้วยความยาวรวมที่วางจริง แต่ไม่ได้เก็บจำนวนเที่ยวต่อวัน จึงเป็นค่าต่อ 100 เมตร/วันบันทึกและไม่ใช่ CPUE ต่อเที่ยว'
          : 'กราฟแสดงจำนวนที่บันทึกว่าจับได้ ไม่ใช่ขนาดประชากรปลา ตัวชี้วัดที่ปรับด้วยความยาวมองอยู่ในแท็บ “ดัชนีมองและขนาดปลา”'}
        {quality?.coverage?.currentMonthPartial ? ' เดือนปัจจุบันเป็นข้อมูลบางส่วนและถูกตัดออกจากค่าเฉลี่ยฤดูกาล' : ''}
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
                  {monthlyForYear.every(d => d.total === 0) ? (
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
                    รูปแบบฤดูกาล — จำนวนจับรายเดือน ปี พ.ศ. 2569
                  </Typography>
                  <ResponsiveContainer width="100%" height={280}>
                    <AreaChart data={seasonalPattern} margin={{ top: 5, right: 20, left: 0, bottom: 5 }}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="month" tick={{ fontSize: 12 }} />
                      <YAxis tick={{ fontSize: 12 }} />
                      <ReTooltip />
                      <Area type="monotone" dataKey="catchCount" name="จำนวนที่บันทึก (ตัว)" stroke="#1976d2" fill="#bbdefb" strokeWidth={2} />
                    </AreaChart>
                  </ResponsiveContainer>
                  {/* คำบรรยายใต้กราฟ */}
                  <Box sx={{ mt: 2, p: 2, bgcolor: '#e3f2fd', borderRadius: 1, borderLeft: '4px solid #1976d2' }}>
                    <Typography variant="body2" color="text.secondary" sx={{ lineHeight: 1.8 }}>
                      <strong>การอ่านกราฟ:</strong> Area chart นี้แสดงข้อมูลหลักของ<strong>ปี พ.ศ. 2569</strong>
                      โดยตัดเดือนปัจจุบันที่ยังเก็บข้อมูลไม่ครบออกจากเส้นสรุป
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
          ) : (
            <>
              <Card sx={{ mb: 3 }}>
                <CardContent>
                  <Typography variant="subtitle1" fontWeight="bold" mb={2}>
                    ดัชนีการจับต่อความยาวมอง รายเดือน ปี {toThaiYear(year)}
                  </Typography>
                  <ResponsiveContainer width="100%" height={320}>
                    <ComposedChart data={effortTrend} margin={{ top: 5, right: 30, left: 0, bottom: 5 }}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="month" tick={{ fontSize: 12 }} />
                      <YAxis yAxisId="count" tick={{ fontSize: 12 }} />
                      <YAxis yAxisId="weight" orientation="right" tick={{ fontSize: 12 }} />
                      <ReTooltip />
                      <Legend />
                      <Line yAxisId="count" type="monotone" dataKey="countIndex" name="ตัว/100 ม./วันบันทึก" stroke="#1976d2" strokeWidth={2} connectNulls={false} />
                      <Line yAxisId="weight" type="monotone" dataKey="weightIndex" name="กก./100 ม./วันบันทึก" stroke="#388e3c" strokeWidth={2} connectNulls={false} />
                    </ComposedChart>
                  </ResponsiveContainer>
                  <Alert severity="info" sx={{ mt: 2 }}>
                    แต่ละเดือนคำนวณด้วยผลรวมปลาจากบันทึกมองที่ใช้ได้ ÷ ผลรวมหน่วยความยาวมอง 100 เมตร
                    ช่องว่างหมายถึงไม่มีตัวหารที่ใช้ได้ ไม่ได้แทนค่าด้วยศูนย์ และไม่ได้คำนวณต่อเที่ยวเพราะงานวิจัยไม่ได้เก็บจำนวนเที่ยวจริง
                  </Alert>
                </CardContent>
              </Card>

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
                      <Bar yAxisId="weight" dataKey="averageWeight" name="น้ำหนักเฉลี่ย (กก./ตัว)" fill="#80cbc4" />
                      <Line yAxisId="length" dataKey="minLength" name="ความยาวต่ำสุด (ซม.)" stroke="#f57c00" connectNulls={false} />
                      <Line yAxisId="length" dataKey="maxLength" name="ความยาวสูงสุด (ซม.)" stroke="#c62828" connectNulls={false} />
                    </ComposedChart>
                  </ResponsiveContainer>
                  <Alert severity="warning" sx={{ mt: 2 }}>
                    เส้นความยาวเป็นค่าต่ำสุด–สูงสุดของกลุ่มตัวอย่างที่บันทึกในเดือนนั้น ไม่ใช่ข้อมูลความยาวรายตัว จึงใช้ดูขอบเขตขนาดและไม่ใช้สร้าง histogram หรือสมการน้ำหนัก–ความยาว
                  </Alert>
                  <TableContainer component={Paper} variant="outlined" sx={{ mt: 2 }}>
                    <Table size="small"><TableHead><TableRow><TableCell>เดือน</TableCell><TableCell align="right">บันทึกที่คำนวณดัชนีได้</TableCell><TableCell align="right">มองที่ขาดความยาว</TableCell><TableCell align="right">ช่วงขนาด (ซม.)</TableCell></TableRow></TableHead><TableBody>
                      {effortTrend.map(row => <TableRow key={row.month}><TableCell>{row.month}</TableCell><TableCell align="right">{row.eligibleRecords}</TableCell><TableCell align="right">{row.missingLength}</TableCell><TableCell align="right">{row.minLength == null ? '—' : `${row.minLength}–${row.maxLength}`}</TableCell></TableRow>)}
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
