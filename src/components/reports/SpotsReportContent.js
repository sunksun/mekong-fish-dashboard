'use client';

import { useState, useEffect, useMemo } from 'react';
import {
  Box, Container, Typography, Card, CardContent, Grid, CircularProgress,
  Alert, Select, MenuItem, FormControl, InputLabel, Chip, Collapse,
  Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Paper,
  IconButton
} from '@mui/material';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid,
  Tooltip as ReTooltip, ResponsiveContainer
} from 'recharts';
import { LocationOn, ExpandMore, ExpandLess } from '@mui/icons-material';
import { getFishName, isExcludedOrPlaceholder } from '@/lib/firestore-helpers';
import { authFetch } from '@/lib/api-client';
import { bangkokMonthKey, numberOrNull } from '@/lib/research-report-helpers';
import { toThaiYear } from '@/lib/date-format';
import { PRIMARY_STUDY_YEAR } from '@/lib/research-period';

const CURRENT_YEAR = PRIMARY_STUDY_YEAR;

const MONTH_LABELS = [
  'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
  'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'
];

const METRICS = {
  totalCount: { label: 'จำนวนปลา', unit: 'ตัว', decimals: 0 },
  totalWeight: { label: 'น้ำหนักปลา', unit: 'กก.', decimals: 2 },
  recordCount: { label: 'จำนวนบันทึก', unit: 'ครั้ง', decimals: 0 },
  countPer100mDay: { label: 'ดัชนีจำนวนต่อมอง 100 ม./วันบันทึก', unit: 'ตัว/100 ม./วันบันทึก', decimals: 2, nominal: true },
  kgPer100mDay: { label: 'ดัชนีน้ำหนักต่อมอง 100 ม./วันบันทึก', unit: 'กก./100 ม./วันบันทึก', decimals: 2, nominal: true },
  averageWeightKg: { label: 'น้ำหนักเฉลี่ยต่อตัว', unit: 'กก./ตัว', decimals: 3 },
};

const formatMetric = (value, metric) => value == null
  ? '—'
  : Number(value).toLocaleString('th-TH', { maximumFractionDigits: METRICS[metric].decimals });

function SpotRow({ spot, rank }) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <TableRow
        hover
        sx={{ cursor: 'pointer', '& > td': { borderBottom: open ? 'none' : undefined } }}
        onClick={() => setOpen(o => !o)}
      >
        <TableCell>
          <Box display="flex" alignItems="center" gap={1}>
            <IconButton size="small">{open ? <ExpandLess /> : <ExpandMore />}</IconButton>
            <Chip label={rank} size="small" sx={{ bgcolor: '#e3f2fd', fontWeight: 'bold', minWidth: 32 }} />
          </Box>
        </TableCell>
        <TableCell>
          <Box display="flex" alignItems="center" gap={1}>
            <LocationOn fontSize="small" color="primary" />
            <Typography fontWeight="bold">{spot.spotName}</Typography>
          </Box>
        </TableCell>
        <TableCell align="right">{spot.speciesCount} ชนิด</TableCell>
        <TableCell align="right">{spot.totalCount} ตัว</TableCell>
        <TableCell align="right">{spot.totalWeight.toLocaleString('th-TH', { maximumFractionDigits: 2 })} กก.</TableCell>
        <TableCell align="right">{spot.recordCount} ครั้ง</TableCell>
        <TableCell align="right">{formatMetric(spot.countPer100mDay, 'countPer100mDay')}</TableCell>
        <TableCell align="right">{formatMetric(spot.kgPer100mDay, 'kgPer100mDay')}</TableCell>
        <TableCell align="right">{spot.minLength == null ? '—' : `${spot.minLength}–${spot.maxLength} ซม.`}</TableCell>
      </TableRow>

      {/* Expanded species breakdown */}
      <TableRow>
        <TableCell colSpan={9} sx={{ py: 0, px: 0 }}>
          <Collapse in={open} timeout="auto" unmountOnExit>
            <Box sx={{ px: 4, py: 2, bgcolor: '#fafafa', borderBottom: '1px solid #e0e0e0' }}>
              <Typography variant="subtitle2" fontWeight="bold" mb={1} color="text.secondary">
                ชนิดปลาที่จับได้ในจุดนี้
              </Typography>
              <TableContainer component={Paper} variant="outlined" sx={{ maxHeight: 280 }}>
                <Table size="small" stickyHeader>
                  <TableHead>
                    <TableRow sx={{ '& th': { bgcolor: '#f5f5f5' } }}>
                      <TableCell>อันดับ</TableCell>
                      <TableCell>ชนิดปลา</TableCell>
                      <TableCell align="right">จำนวน (ตัว)</TableCell>
                      <TableCell align="right">น้ำหนัก (กก.)</TableCell>
                      <TableCell align="right">สัดส่วน</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {spot.species.map((fish, i) => (
                      <TableRow key={fish.name} hover>
                        <TableCell>{i + 1}</TableCell>
                        <TableCell>{fish.name}</TableCell>
                        <TableCell align="right">{fish.count}</TableCell>
                        <TableCell align="right">{fish.weight > 0 ? fish.weight.toFixed(2) : '-'}</TableCell>
                        <TableCell align="right">
                          {spot.totalCount > 0
                            ? ((fish.count / spot.totalCount) * 100).toFixed(1) + '%'
                            : '-'}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            </Box>
          </Collapse>
        </TableCell>
      </TableRow>
    </>
  );
}

export default function SpotsReportContent() {
  const [allRecords, setAllRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [selectedYear, setSelectedYear] = useState(String(CURRENT_YEAR));
  const [selectedMonth, setSelectedMonth] = useState('all');
  const [selectedMetric, setSelectedMetric] = useState('totalCount');
  const [quality, setQuality] = useState(null);

  const yearOptions = [PRIMARY_STUDY_YEAR];

  useEffect(() => {
    setLoading(true);
    authFetch('/api/fishing-records/summary')
      .then(async response => {
        const body = await response.json();
        if (!response.ok || !body.success) throw new Error(body.error || 'โหลดข้อมูลไม่สำเร็จ');
        return body;
      })
      .then(body => {
        const records = (body.data || []).map(d => ({
          spotId: d.spotId,
          spotName: d.spotName || 'ไม่ระบุจุด',
          year: Number(d.month?.slice(0, 4)),
          month: Number(d.month?.slice(5, 7)),
          fishList: d.fishList || [],
          gear: d.gear || null,
          nominalEffort: d.nominalEffort || null,
        }));
        setAllRecords(records);
        setQuality(body.quality || null);
      })
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  // Filter records by year and month
  const filtered = useMemo(() => {
    return allRecords.filter(r => {
      if (String(r.year) !== selectedYear) return false;
      if (selectedMonth !== 'all' && r.month !== parseInt(selectedMonth)) return false;
      return true;
    });
  }, [allRecords, selectedYear, selectedMonth]);

  const locatedRecords = useMemo(() => filtered.filter(record => Boolean(record.spotId)), [filtered]);

  // Aggregate only records linked to one of the registered study spots.
  const spotsData = useMemo(() => {
    const spotMap = {};
    locatedRecords.forEach(r => {
      const spotKey = r.spotId;
      if (!spotMap[spotKey]) {
        spotMap[spotKey] = {
          spotId: r.spotId, spotName: r.spotName, speciesMap: {}, recordCount: 0,
          eligibleRecords: 0, missingNetLengthRecords: 0, nonGillnetRecords: 0,
          effortUnits100m: 0, effortCatchCount: 0, effortCatchWeight: 0,
          minLength: null, maxLength: null, sizeRangeEntries: 0,
        };
      }
      const entry = spotMap[spotKey];
      entry.recordCount += 1;
      let recordCount = 0;
      let recordWeight = 0;
      let hasAnalyzedFish = false;
      r.fishList.forEach(f => {
        const name = getFishName(f);
        if (isExcludedOrPlaceholder(name)) return; // ตัดกุ้งและปลาไม่ทราบชื่อ/placeholder ออกจากรายงาน
        hasAnalyzedFish = true;
        const speciesKey = f.speciesId || `name:${name}`;
        const count = numberOrNull(f.count) ?? 0;
        const weight = numberOrNull(f.weight) ?? 0;
        recordCount += count;
        recordWeight += weight;
        const minLength = numberOrNull(f.minLength);
        const maxLength = numberOrNull(f.maxLength);
        if (minLength !== null && minLength > 0 && maxLength !== null && maxLength >= minLength) {
          entry.minLength = entry.minLength === null ? minLength : Math.min(entry.minLength, minLength);
          entry.maxLength = entry.maxLength === null ? maxLength : Math.max(entry.maxLength, maxLength);
          entry.sizeRangeEntries += 1;
        }
        if (!entry.speciesMap[speciesKey]) entry.speciesMap[speciesKey] = { name, count: 0, weight: 0 };
        entry.speciesMap[speciesKey].count += count;
        entry.speciesMap[speciesKey].weight += weight;
      });
      if (hasAnalyzedFish && r.nominalEffort?.eligible && Number(r.nominalEffort.lengthUnits100m) > 0) {
        entry.eligibleRecords += 1;
        entry.effortUnits100m += Number(r.nominalEffort.lengthUnits100m);
        entry.effortCatchCount += recordCount;
        entry.effortCatchWeight += recordWeight;
      } else if (hasAnalyzedFish && r.gear?.family === 'gillnet') {
        entry.missingNetLengthRecords += 1;
      } else if (hasAnalyzedFish) {
        entry.nonGillnetRecords += 1;
      }
    });

    return Object.values(spotMap)
      .map(s => {
        const species = Object.values(s.speciesMap)
          .sort((a, b) => b.count - a.count)
          .map(v => ({ name: v.name, count: v.count, weight: Math.round(v.weight * 100) / 100 }));
        const totalCount = species.reduce((a, b) => a + b.count, 0);
        const totalWeight = species.reduce((a, b) => a + b.weight, 0);
        return {
          spotId: s.spotId,
          spotName: s.spotName,
          speciesCount: species.length,
          totalCount,
          totalWeight,
          recordCount: s.recordCount,
          averageWeightKg: totalCount > 0 ? totalWeight / totalCount : null,
          countPer100mDay: s.effortUnits100m > 0 ? s.effortCatchCount / s.effortUnits100m : null,
          kgPer100mDay: s.effortUnits100m > 0 ? s.effortCatchWeight / s.effortUnits100m : null,
          eligibleRecords: s.eligibleRecords,
          effortUnits100m: s.effortUnits100m,
          effortCatchCount: s.effortCatchCount,
          effortCatchWeight: s.effortCatchWeight,
          missingNetLengthRecords: s.missingNetLengthRecords,
          nonGillnetRecords: s.nonGillnetRecords,
          minLength: s.minLength,
          maxLength: s.maxLength,
          sizeRangeEntries: s.sizeRangeEntries,
          species,
        };
      })
      .sort((a, b) => (b[selectedMetric] ?? -1) - (a[selectedMetric] ?? -1));
  }, [locatedRecords, selectedMetric]);

  // Chart data — top 10 spots, species richness + total
  const chartData = useMemo(() => {
    return spotsData.slice(0, 10).map(s => ({
      spot: s.spotName.length > 12 ? s.spotName.slice(0, 12) + '…' : s.spotName,
      value: s[selectedMetric],
    }));
  }, [spotsData, selectedMetric]);

  const effortQuality = useMemo(() => spotsData.reduce((totals, spot) => ({
    eligible: totals.eligible + spot.eligibleRecords,
    missingLength: totals.missingLength + spot.missingNetLengthRecords,
    nonGillnet: totals.nonGillnet + spot.nonGillnetRecords,
    sizeRanges: totals.sizeRanges + spot.sizeRangeEntries,
  }), { eligible: 0, missingLength: 0, nonGillnet: 0, sizeRanges: 0 }), [spotsData]);

  const overallSelectedMetric = useMemo(() => {
    const totalCount = spotsData.reduce((sum, spot) => sum + spot.totalCount, 0);
    const totalWeight = spotsData.reduce((sum, spot) => sum + spot.totalWeight, 0);
    const effortUnits = spotsData.reduce((sum, spot) => sum + spot.effortUnits100m, 0);
    if (selectedMetric === 'countPer100mDay') {
      return effortUnits > 0 ? spotsData.reduce((sum, spot) => sum + spot.effortCatchCount, 0) / effortUnits : null;
    }
    if (selectedMetric === 'kgPer100mDay') {
      return effortUnits > 0 ? spotsData.reduce((sum, spot) => sum + spot.effortCatchWeight, 0) / effortUnits : null;
    }
    if (selectedMetric === 'averageWeightKg') return totalCount > 0 ? totalWeight / totalCount : null;
    if (selectedMetric === 'totalCount') return totalCount;
    if (selectedMetric === 'totalWeight') return totalWeight;
    return locatedRecords.length;
  }, [locatedRecords.length, selectedMetric, spotsData]);

  const periodLabel = selectedMonth === 'all'
    ? `ปี ${toThaiYear(selectedYear)} (ทุกเดือน)`
    : `${MONTH_LABELS[parseInt(selectedMonth) - 1]} ${toThaiYear(selectedYear)}`;
  const selectedIncludesPartialMonth = quality?.coverage?.currentMonthPartial
    && Number(selectedYear) === CURRENT_YEAR
    && (selectedMonth === 'all' || Number(selectedMonth) === Number(bangkokMonthKey(new Date()).slice(5, 7)));

  return (
    <Container maxWidth="xl" sx={{ py: 3 }}>
      {/* Header */}
      <Box display="flex" alignItems="center" gap={2} mb={3}>
        <LocationOn sx={{ fontSize: 36, color: 'primary.main' }} />
        <Box>
          <Typography variant="h5" fontWeight="bold">สรุปปลาตามจุดจับ</Typography>
          <Typography variant="body2" color="text.secondary">
            จำนวนชนิดและจำนวนปลาที่จับได้ในแต่ละจุด แยกตามเดือน
          </Typography>
        </Box>
      </Box>

      {/* Controls */}
      <Box display="flex" gap={2} mb={3} flexWrap="wrap" alignItems="center">
        <FormControl size="small" sx={{ minWidth: 110 }}>
          <InputLabel>ปี</InputLabel>
          <Select value={selectedYear} label="ปี" onChange={e => setSelectedYear(e.target.value)}>
            {yearOptions.map(y => (
              <MenuItem key={y} value={String(y)}>{toThaiYear(y)}</MenuItem>
            ))}
          </Select>
        </FormControl>

        <FormControl size="small" sx={{ minWidth: 160 }}>
          <InputLabel>เดือน</InputLabel>
          <Select value={selectedMonth} label="เดือน" onChange={e => setSelectedMonth(e.target.value)}>
            <MenuItem value="all">ทุกเดือน</MenuItem>
            {MONTH_LABELS.map((label, i) => (
              <MenuItem key={i + 1} value={String(i + 1)}>{label}</MenuItem>
            ))}
          </Select>
        </FormControl>

        <FormControl size="small" sx={{ minWidth: 280 }}>
          <InputLabel>ตัวชี้วัด</InputLabel>
          <Select value={selectedMetric} label="ตัวชี้วัด" onChange={e => setSelectedMetric(e.target.value)}>
            {Object.entries(METRICS).map(([key, item]) => (
              <MenuItem key={key} value={key}>{item.label}</MenuItem>
            ))}
          </Select>
        </FormControl>

        {spotsData.length > 0 && (
          <Chip
            label={`${periodLabel} — ${spotsData.length} จุดจับ | ${locatedRecords.length} บันทึกที่ผูกจุดแล้ว`}
            color="primary"
            variant="outlined"
            size="small"
          />
        )}
      </Box>

      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
      {quality && (quality.missingSpot > 0 || quality.unmatchedSpecies > 0 || quality.fractionalCounts > 0 || selectedIncludesPartialMonth) && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          ใช้เฉพาะรายการยืนยันแล้ว · ไม่พบจุดจับ {quality.missingSpot} รายการ · รายการปลาที่จับคู่ catalog ไม่ได้ {quality.unmatchedSpecies}
          {quality.fractionalCounts ? ` · จำนวนปลาเป็นทศนิยม ${quality.fractionalCounts} รายการ` : ''}
          {selectedIncludesPartialMonth ? ' · เดือนปัจจุบันยังเก็บข้อมูลไม่ครบ' : ''}
        </Alert>
      )}
      {METRICS[selectedMetric].nominal && (
        <Alert severity="info" sx={{ mb: 2 }}>
          ดัชนีนี้คำนวณเฉพาะบันทึกเครื่องมือมองที่มีความยาวรวมซึ่งวางจริง โดยใช้ผลรวมปลา ÷ ผลรวมหน่วยความยาวมอง 100 เมตร
          ({effortQuality.eligible} บันทึกคำนวณได้ · มองที่ขาดความยาว {effortQuality.missingLength} บันทึก · เครื่องมือชนิดอื่น {effortQuality.nonGillnet} บันทึก)
          จำนวนเที่ยวต่อวันไม่ได้เก็บ จึงเป็นดัชนีต่อวันบันทึกและไม่ใช่ CPUE ต่อเที่ยว
        </Alert>
      )}

      {loading ? (
        <Box display="flex" justifyContent="center" py={8}><CircularProgress /></Box>
      ) : spotsData.length === 0 ? (
        <Alert severity="info">ไม่พบข้อมูลในช่วงที่เลือก</Alert>
      ) : (
        <>
          {/* Summary cards */}
          <Grid container spacing={2} mb={3}>
            {[
              { label: 'จุดจับปลา', value: spotsData.length, unit: 'จุด', color: '#1976d2' },
              { label: 'รวมชนิดพันธุ์ (ไม่ซ้ำ)', value: [...new Set(spotsData.flatMap(s => s.species.map(f => f.name)))].length, unit: 'ชนิด', color: '#388e3c' },
              { label: METRICS[selectedMetric].label, value: formatMetric(overallSelectedMetric, selectedMetric), unit: METRICS[selectedMetric].unit, color: '#f57c00' },
              { label: 'ช่วงขนาดที่มีข้อมูล', value: effortQuality.sizeRanges, unit: 'รายการปลา', color: '#7b1fa2' },
            ].map(c => (
              <Grid size={{ xs: 6, sm: 3 }} key={c.label}>
                <Card sx={{ borderTop: `4px solid ${c.color}` }}>
                  <CardContent sx={{ py: 1.5, '&:last-child': { pb: 1.5 } }}>
                    <Typography variant="caption" color="text.secondary">{c.label}</Typography>
                    <Typography variant="h5" fontWeight="bold" sx={{ color: c.color }}>{c.value}</Typography>
                    <Typography variant="caption" color="text.secondary">{c.unit}</Typography>
                  </CardContent>
                </Card>
              </Grid>
            ))}
          </Grid>

          {/* Bar chart */}
          <Card sx={{ mb: 3 }}>
            <CardContent>
              <Typography variant="subtitle1" fontWeight="bold" mb={2}>
                เปรียบเทียบจุดจับ (Top 10) ตาม{METRICS[selectedMetric].label} — {periodLabel}
              </Typography>
              <ResponsiveContainer width="100%" height={300}>
                <BarChart data={chartData} margin={{ top: 5, right: 20, left: 0, bottom: 40 }}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="spot" tick={{ fontSize: 11 }} angle={-20} textAnchor="end" interval={0} />
                  <YAxis tick={{ fontSize: 12 }} />
                  <ReTooltip />
                  <Bar dataKey="value" name={`${METRICS[selectedMetric].label} (${METRICS[selectedMetric].unit})`} fill="#1976d2" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>

              {/* คำบรรยายใต้กราฟ */}
              <Box sx={{ mt: 2, p: 2, bgcolor: '#e3f2fd', borderRadius: 1, borderLeft: '4px solid #1976d2' }}>
                <Typography variant="body2" color="text.secondary" sx={{ lineHeight: 1.8 }}>
                  <strong>การอ่านกราฟ:</strong> เปรียบเทียบ 10 จุดตาม{METRICS[selectedMetric].label}ในช่วงที่เลือก
                  {METRICS[selectedMetric].nominal
                    ? ' ค่านี้ปรับด้วยความยาวรวมของมองที่วางจริง แต่ยังไม่ปรับด้วยจำนวนเที่ยวต่อวัน'
                    : ' ค่านี้เป็นผลรวมจากบันทึกและควรพิจารณาจำนวนบันทึก เครื่องมือ และฤดูกาลร่วมด้วย'}
                  ห้ามตีความขนาดแท่งเป็นความหนาแน่นประชากรปลาโดยตรง
                </Typography>
              </Box>
            </CardContent>
          </Card>

          {/* Detail table */}
          <Card>
            <CardContent>
              <Typography variant="subtitle1" fontWeight="bold" mb={2}>
                รายละเอียดแต่ละจุดจับ — คลิกแถวเพื่อดูชนิดปลา
              </Typography>
              <TableContainer component={Paper} variant="outlined">
                <Table>
                  <TableHead>
                    <TableRow sx={{ bgcolor: 'grey.100' }}>
                      <TableCell width={80}></TableCell>
                      <TableCell>จุดจับปลา</TableCell>
                      <TableCell align="right">จำนวนชนิด</TableCell>
                      <TableCell align="right">จำนวนตัว</TableCell>
                      <TableCell align="right">น้ำหนัก</TableCell>
                      <TableCell align="right">จำนวนบันทึก</TableCell>
                      <TableCell align="right">ตัว/100 ม./วันบันทึก</TableCell>
                      <TableCell align="right">กก./100 ม./วันบันทึก</TableCell>
                      <TableCell align="right">ช่วงขนาด</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {spotsData.map((spot, i) => (
                      <SpotRow key={spot.spotName} spot={spot} rank={i + 1} />
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>

              {/* คำบรรยายใต้ตาราง */}
              <Box sx={{ mt: 2, p: 2, bgcolor: '#fff3e0', borderRadius: 1, borderLeft: '4px solid #f57c00' }}>
                <Typography variant="body2" color="text.secondary" sx={{ lineHeight: 1.8 }}>
                  <strong>การอ่านตาราง:</strong> รายการจุดจับเรียงตาม{METRICS[selectedMetric].label} (มาก → น้อย)
                  <br />
                  <strong>คลิกที่แถว</strong> เพื่อขยายดูรายชนิดปลาที่จับได้ในจุดนั้น พร้อมจำนวน น้ำหนัก และสัดส่วน
                  <br />
                  <strong>ประโยชน์:</strong> ใช้คัดเลือกจุดที่ควรศึกษาต่อจากความถี่และความหลากหลายในบันทึก
                  ช่วงขนาดเป็นค่าต่ำสุด–สูงสุดของกลุ่มตัวอย่างที่มีข้อมูล ไม่ใช่การแจกแจงความยาวรายตัว
                  โดยต้องพิจารณาความพยายามจับ ฤดูกาล และความครบถ้วนของข้อมูลร่วมด้วย
                </Typography>
              </Box>
            </CardContent>
          </Card>
        </>
      )}
    </Container>
  );
}
