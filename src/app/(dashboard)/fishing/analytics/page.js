'use client';

import { useState, useEffect } from 'react';
import {
  Typography,
  Card,
  CardContent,
  Alert,
  Box,
  Grid,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Avatar,
  Paper
} from '@mui/material';
import {
  Agriculture,
  TrendingUp,
  TrendingDown,
  TrendingFlat,
  Scale,
  AttachMoney,
  LocationOn,
  Assessment,
  BarChart as BarChartIcon
} from '@mui/icons-material';
import {
  LineChart,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer
} from 'recharts';
import DashboardLayout from '@/components/Layout/DashboardLayout';
import { USER_ROLES } from '@/types';
import { useAuth } from '@/contexts/AuthContext';
import {
  ANALYTICS_START_BE_YEAR,
  describeCatchByMethod,
  describeCatchByWaterSource,
  describeMonthlyTrends,
  describeRareFish,
  describeSpeciesDistribution,
  getAnalyticsDateRange,
  getPreviousAnalyticsDateRange,
} from '@/lib/fishing-analytics';

// Chart colors
const CHART_COLORS = {
  primary: '#1976d2',
  secondary: '#dc004e',
  success: '#2e7d32',
  warning: '#ed6c02',
  info: '#0288d1',
  error: '#d32f2f',
  purple: '#7b1fa2',
  indigo: '#303f9f',
  teal: '#00796b',
  orange: '#f57c00',
  pink: '#c2185b',
  lime: '#689f38'
};

const PIE_COLORS = [
  CHART_COLORS.primary,
  CHART_COLORS.secondary,
  CHART_COLORS.success,
  CHART_COLORS.warning,
  CHART_COLORS.info,
  CHART_COLORS.purple,
  CHART_COLORS.teal,
  CHART_COLORS.orange
];

const EMPTY_ANALYTICS = {
  totalCatches: 0,
  totalWeight: 0,
  totalValue: 0,
  averagePerCatch: 0,
};

const EMPTY_CHARTS = {
  monthlyTrends: [],
  speciesDistribution: [],
  catchByMethod: [],
  catchByWaterSource: [],
  rareFishByYear: [],
};

const StatCard = ({ title, value, subtitle, icon: Icon, color = 'primary', trend, trendLabel }) => {
  const hasTrend = trend !== null && trend !== undefined;
  const TrendIcon = trend > 0 ? TrendingUp : trend < 0 ? TrendingDown : TrendingFlat;
  const trendColor = trend > 0 ? 'success.main' : trend < 0 ? 'error.main' : 'text.secondary';

  return (
  <Card>
    <CardContent>
      <Box display="flex" alignItems="center" gap={2}>
        <Avatar sx={{ bgcolor: `${color}.main`, width: 48, height: 48 }}>
          <Icon sx={{ fontSize: 24 }} />
        </Avatar>
        <Box flex={1}>
          <Typography variant="h5" fontWeight="bold" color={`${color}.main`}>
            {typeof value === 'number' ? value.toLocaleString() : value}
          </Typography>
          <Typography variant="body2" fontWeight="medium">
            {title}
          </Typography>
          {subtitle && (
            <Typography variant="caption" color="text.secondary">
              {subtitle}
            </Typography>
          )}
          {hasTrend && (
            <Box display="flex" alignItems="center" gap={0.5} mt={0.5}>
              <TrendIcon sx={{ fontSize: 16, color: trendColor }} />
              <Typography variant="caption" color={trendColor}>
                {trend > 0 ? '+' : ''}{trend}% {trendLabel}
              </Typography>
            </Box>
          )}
        </Box>
      </Box>
    </CardContent>
  </Card>
  );
};

const THAI_MONTHS = [
  'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน',
  'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม',
  'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'
];

const ChartDescription = ({ children }) => (
  <Paper variant="outlined" sx={{ mt: 2, px: 2, py: 1.5, bgcolor: 'action.hover' }}>
    <Typography variant="caption" fontWeight="bold" color="text.secondary" display="block" mb={0.5}>
      คำอธิบายจากข้อมูลที่แสดง
    </Typography>
    <Typography variant="body2">{children}</Typography>
  </Paper>
);

export default function FishingAnalyticsPage() {
  const { hasAnyRole } = useAuth();
  const [loading, setLoading] = useState(true);
  const [chartLoading, setChartLoading] = useState(true);
  const [statsError, setStatsError] = useState(null);
  const [chartsError, setChartsError] = useState(null);
  const [analytics, setAnalytics] = useState(EMPTY_ANALYTICS);

  // รายงานหลักใช้เฉพาะปีการศึกษา พ.ศ. 2569
  const [selectedMonth, setSelectedMonth] = useState(0);
  const [selectedYear, setSelectedYear] = useState(ANALYTICS_START_BE_YEAR);

  const yearOptions = [{ value: ANALYTICS_START_BE_YEAR, label: String(ANALYTICS_START_BE_YEAR) }];

  const periodLabel = selectedMonth === 0
      ? `ปี พ.ศ. ${selectedYear}`
      : `${THAI_MONTHS[selectedMonth - 1]} พ.ศ. ${selectedYear}`;
  const trendLabel = selectedMonth === 0 ? 'จากปีที่แล้ว' : 'จากเดือนที่แล้ว';

  const [trends, setTrends] = useState(null); // null = ไม่มีข้อมูลเปรียบเทียบ
  const [charts, setCharts] = useState(EMPTY_CHARTS);

  // Check permissions
  const canViewAnalytics = hasAnyRole([USER_ROLES.ADMIN, USER_ROLES.RESEARCHER]);

  function calcTrend(current, previous) {
    if (!previous || previous === 0) return null;
    return parseFloat(((current - previous) / previous * 100).toFixed(1));
  }

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setStatsError(null);
    setTrends(null);
    setAnalytics(EMPTY_ANALYTICS);

    const { minDate, maxDate } = getAnalyticsDateRange(selectedMonth, selectedYear);
    const params = new URLSearchParams();
    if (minDate) params.set('minDate', minDate);
    if (maxDate) params.set('maxDate', maxDate);
    const query = params.toString() ? `?${params.toString()}` : '';

    const prevRange = getPreviousAnalyticsDateRange(selectedMonth, selectedYear);
    const prevQuery = prevRange
      ? `?minDate=${prevRange.minDate}&maxDate=${prevRange.maxDate}`
      : null;

    const parseResponse = async (response) => {
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.message || 'เกิดข้อผิดพลาด');
      return data;
    };
    const fetchCurrent = fetch(`/api/fishing-records/stats${query}`, { signal: controller.signal })
      .then(parseResponse);
    const fetchPrev = prevQuery
      ? fetch(`/api/fishing-records/stats${prevQuery}`, { signal: controller.signal }).then(parseResponse)
      : Promise.resolve(null);

    Promise.all([fetchCurrent, fetchPrev])
      .then(([curr, prev]) => {
        const { totalRecords = 0, totalWeight = 0, totalValue = 0 } = curr.stats;
        const avgPerCatch = totalRecords > 0 ? totalWeight / totalRecords : 0;

        setAnalytics((a) => ({
          ...a,
          totalCatches: totalRecords,
          totalWeight: totalWeight,
          totalValue: totalValue,
          averagePerCatch: avgPerCatch,
        }));

        if (prev && prev.success) {
          const p = prev.stats;
          const prevAvg = p.totalRecords > 0 ? p.totalWeight / p.totalRecords : 0;
          setTrends({
            totalCatches: calcTrend(totalRecords, p.totalRecords),
            totalWeight: calcTrend(totalWeight, p.totalWeight),
            totalValue: calcTrend(totalValue, p.totalValue),
            averagePerCatch: calcTrend(avgPerCatch, prevAvg),
          });
        }
      })
      .catch((err) => {
        if (err.name !== 'AbortError') setStatsError(err.message || 'ไม่สามารถโหลดข้อมูลได้');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [selectedMonth, selectedYear]);

  // Fetch chart data whenever filter changes
  useEffect(() => {
    const controller = new AbortController();
    setChartLoading(true);
    setChartsError(null);
    setCharts(EMPTY_CHARTS);
    const { minDate, maxDate } = getAnalyticsDateRange(selectedMonth, selectedYear);
    const params = new URLSearchParams();
    if (minDate) params.set('minDate', minDate);
    if (maxDate) params.set('maxDate', maxDate);
    const q = params.toString() ? `?${params.toString()}` : '';
    fetch(`/api/fishing-records/charts${q}`, { signal: controller.signal })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok || !data.success) throw new Error(data.message || 'ไม่สามารถโหลดข้อมูลกราฟได้');
        return data;
      })
      .then(data => {
        setCharts(data.charts);
      })
      .catch((err) => {
        if (err.name !== 'AbortError') setChartsError(err.message || 'ไม่สามารถโหลดข้อมูลกราฟได้');
      })
      .finally(() => {
        if (!controller.signal.aborted) setChartLoading(false);
      });
    return () => controller.abort();
  }, [selectedMonth, selectedYear]);

  if (!canViewAnalytics) {
    return (
      <DashboardLayout>
        <Box sx={{ p: 1, pl: 1.5 }}>
          <Alert severity="error">
            คุณไม่มีสิทธิ์เข้าถึงการวิเคราะห์ข้อมูลการจับปลา (เฉพาะผู้ดูแลระบบและนักวิจัย)
          </Alert>
        </Box>
      </DashboardLayout>
    );
  }

  if (loading) {
    return (
      <DashboardLayout>
        <Box sx={{ p: 1, pl: 1.5 }}>
          <Typography>กำลังโหลดการวิเคราะห์ข้อมูล...</Typography>
        </Box>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout>
      <Box sx={{ p: 1, pl: 1.5 }}>
        {/* Header */}
        <Box mb={3}>
          <Box display="flex" justifyContent="space-between" alignItems="center">
            <Box>
              <Typography variant="h4" gutterBottom>
                วิเคราะห์ข้อมูลการจับปลา
              </Typography>
              <Typography variant="body1" color="text.secondary">
                การวิเคราะห์และสถิติเชิงลึกของข้อมูลการจับปลาแม่น้ำโขง
              </Typography>
            </Box>
            <Box display="flex" gap={1}>
              <FormControl size="small" sx={{ minWidth: 140 }} disabled={selectedYear === 0}>
                <InputLabel>เดือน</InputLabel>
                <Select
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(e.target.value)}
                  label="เดือน"
                >
                  <MenuItem value={0}>แสดงทั้งหมด</MenuItem>
                  {THAI_MONTHS.map((name, idx) => (
                    <MenuItem key={idx + 1} value={idx + 1}>{name}</MenuItem>
                  ))}
                </Select>
              </FormControl>
              <FormControl size="small" sx={{ minWidth: 100 }}>
                <InputLabel>ปี พ.ศ.</InputLabel>
                <Select
                  value={selectedYear}
                  onChange={(e) => {
                    const nextYear = e.target.value;
                    setSelectedYear(nextYear);
                  }}
                  label="ปี พ.ศ."
                >
                  {yearOptions.map((opt) => (
                    <MenuItem key={opt.value} value={opt.value}>{opt.label}</MenuItem>
                  ))}
                </Select>
              </FormControl>
            </Box>
          </Box>
        </Box>

        {/* Error Alert */}
        {statsError && (
          <Alert severity="error" sx={{ mb: 2 }}>
            ไม่สามารถโหลดข้อมูลสรุป: {statsError}
          </Alert>
        )}
        {chartsError && (
          <Alert severity="error" sx={{ mb: 2 }}>
            ไม่สามารถโหลดข้อมูลกราฟ: {chartsError}
          </Alert>
        )}

        {/* Overview Stats */}
        <Grid container spacing={2} mb={3}>
          <Grid item xs={12} sm={6} md={3}>
            <StatCard
              title="การจับปลาทั้งหมด"
              value={analytics.totalCatches}
              subtitle="ครั้ง"
              icon={Agriculture}
              color="primary"
              trend={trends?.totalCatches ?? undefined}
              trendLabel={trendLabel}
            />
          </Grid>
          <Grid item xs={12} sm={6} md={3}>
            <StatCard
              title="น้ำหนักรวม"
              value={(analytics.totalWeight ?? 0).toFixed(1)}
              subtitle="กิโลกรัม (รวมทุกชนิด รวมกุ้ง)"
              icon={Scale}
              color="success"
              trend={trends?.totalWeight ?? undefined}
              trendLabel={trendLabel}
            />
          </Grid>
          <Grid item xs={12} sm={6} md={3}>
            <StatCard
              title="มูลค่ารวม"
              value={`฿${(analytics.totalValue ?? 0).toLocaleString()}`}
              subtitle="บาท"
              icon={AttachMoney}
              color="warning"
              trend={trends?.totalValue ?? undefined}
              trendLabel={trendLabel}
            />
          </Grid>
          <Grid item xs={12} sm={6} md={3}>
            <StatCard
              title="เฉลี่ยต่อครั้ง"
              value={(analytics.averagePerCatch ?? 0).toFixed(1)}
              subtitle="กิโลกรัม/ครั้ง"
              icon={Assessment}
              color="info"
              trend={trends?.averagePerCatch ?? undefined}
              trendLabel={trendLabel}
            />
          </Grid>
        </Grid>

        {/* ข้อ 3: อธิบายว่าทำไมการ์ดไม่มีป้าย % เทรนด์ในบางช่วง (ไม่มีข้อมูลช่วงก่อนหน้าให้เทียบ) */}
        {!statsError && trends === null && (
          <Alert severity="info" sx={{ mb: 3 }}>
            ยังไม่แสดงการเปลี่ยนแปลงเป็นเปอร์เซ็นต์ เพราะ{selectedMonth === 0
              ? `ยังไม่มีข้อมูลของปีก่อนหน้า (พ.ศ. ${selectedYear - 1}) ให้เปรียบเทียบ`
              : 'ยังไม่มีข้อมูลของเดือนก่อนหน้าให้เปรียบเทียบ'}
          </Alert>
        )}

        {chartLoading ? (
          <Box display="flex" justifyContent="center" p={4}>
            <Typography color="text.secondary">กำลังโหลดข้อมูลกราฟ...</Typography>
          </Box>
        ) : (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          {/* Monthly Trends Chart */}
          <Card>
              <CardContent>
                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 3 }}>
                  <Typography variant="h6" fontWeight="bold">
                    แนวโน้มรายเดือน <Box component="span" sx={{ fontWeight: 'normal', color: 'text.secondary', fontSize: '0.85em' }}>{periodLabel}</Box>
                  </Typography>
                </Box>
                {charts.monthlyTrends.length === 0 ? (
                  <Box display="flex" justifyContent="center" p={4}>
                    <Typography color="text.secondary">ไม่มีข้อมูลในช่วงเวลานี้</Typography>
                  </Box>
                ) : (
                  <ResponsiveContainer width="100%" height={400}>
                    <LineChart data={charts.monthlyTrends}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis
                        dataKey="month"
                        tick={{ fontSize: 12 }}
                        label={{ value: 'เดือน', position: 'insideBottom', offset: -5 }}
                        height={50}
                      />
                      <YAxis
                        yAxisId="left"
                        label={{ value: 'จำนวน (ครั้ง) / น้ำหนัก (กก.)', angle: -90, position: 'insideLeft', offset: 10 }}
                        domain={['auto', 'auto']}
                      />
                      <YAxis
                        yAxisId="right"
                        orientation="right"
                        label={{ value: 'มูลค่า (บาท)', angle: 90, position: 'insideRight', offset: 10 }}
                        domain={['auto', 'auto']}
                      />
                      <Tooltip
                        content={({ active, payload, label }) => {
                          if (active && payload && payload.length) {
                            return (
                              <Box sx={{ bgcolor: 'background.paper', p: 2, border: 1, borderColor: 'divider', borderRadius: 1 }}>
                                <Typography variant="body2" fontWeight="bold" mb={0.5}>{label}</Typography>
                                {payload.map((p) => (
                                  <Typography key={p.dataKey} variant="body2" sx={{ color: p.stroke }}>
                                    {p.name}: {p.dataKey === 'value' ? `฿${Number(p.value).toLocaleString()}` : p.value}
                                  </Typography>
                                ))}
                              </Box>
                            );
                          }
                          return null;
                        }}
                      />
                      <Legend verticalAlign="top" height={36} />
                      <Line yAxisId="left" type="monotone" dataKey="catches" stroke={CHART_COLORS.primary} strokeWidth={2} dot={{ fill: CHART_COLORS.primary, r: 4 }} activeDot={{ r: 6 }} name="การจับปลา (ครั้ง)" />
                      <Line yAxisId="left" type="monotone" dataKey="weight" stroke={CHART_COLORS.success} strokeWidth={2} dot={{ fill: CHART_COLORS.success, r: 4 }} activeDot={{ r: 6 }} name="น้ำหนัก (กก.)" />
                      <Line yAxisId="right" type="monotone" dataKey="value" stroke={CHART_COLORS.warning} strokeWidth={2} dot={{ fill: CHART_COLORS.warning, r: 4 }} activeDot={{ r: 6 }} name="มูลค่า (บาท)" />
                    </LineChart>
                  </ResponsiveContainer>
                )}
                <ChartDescription>
                  {describeMonthlyTrends(charts.monthlyTrends, periodLabel)}
                </ChartDescription>
              </CardContent>
          </Card>

          {/* Species Distribution */}
          <Card>
              <CardContent>
                <Box display="flex" alignItems="center" gap={1} mb={2}>
                  <BarChartIcon color="primary" />
                  <Typography variant="h6">
                    การกระจายตัวของชนิดปลา <Box component="span" sx={{ fontWeight: 'normal', color: 'text.secondary', fontSize: '0.85em' }}>{periodLabel}</Box>
                  </Typography>
                </Box>
                <ResponsiveContainer width="100%" height={480}>
                  <BarChart layout="vertical" data={charts.speciesDistribution} margin={{ left: 16, right: 24 }}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis type="number" />
                    <YAxis type="category" dataKey="species" width={110} tick={{ fontSize: 13 }} />
                    <Tooltip formatter={(value) => [value, 'จำนวน (ตัว)']} />
                    <Bar dataKey="count" fill={CHART_COLORS.primary} name="จำนวน" />
                  </BarChart>
                </ResponsiveContainer>
                <ChartDescription>
                  {describeSpeciesDistribution(charts.speciesDistribution, periodLabel)}
                </ChartDescription>
              </CardContent>
          </Card>

          {/* Catch by Method */}
          <Card>
              <CardContent>
                <Box display="flex" alignItems="center" gap={1} mb={2}>
                  <BarChartIcon color="primary" />
                  <Typography variant="h6">
                    วิธีการจับปลา <Box component="span" sx={{ fontWeight: 'normal', color: 'text.secondary', fontSize: '0.85em' }}>{periodLabel}</Box>
                  </Typography>
                </Box>
                <ResponsiveContainer width="100%" height={320}>
                  <BarChart data={charts.catchByMethod}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="method" tick={{ fontSize: 13 }} />
                    <YAxis />
                    <Tooltip formatter={(value) => [value, 'จำนวน (ครั้ง)']} />
                    <Bar dataKey="count" fill={CHART_COLORS.secondary} name="จำนวนครั้ง" />
                  </BarChart>
                </ResponsiveContainer>
                <ChartDescription>
                  {describeCatchByMethod(charts.catchByMethod, periodLabel)}
                </ChartDescription>
              </CardContent>
          </Card>

          {/* Water Source Analysis */}
          <Card>
              <CardContent>
                <Box display="flex" alignItems="center" gap={1} mb={2}>
                  <LocationOn color="primary" />
                  <Typography variant="h6">
                    แหล่งน้ำที่จับปลา <Box component="span" sx={{ fontWeight: 'normal', color: 'text.secondary', fontSize: '0.85em' }}>{periodLabel}</Box>
                  </Typography>
                </Box>
                <ResponsiveContainer width="100%" height={360}>
                  <BarChart layout="vertical" data={charts.catchByWaterSource} margin={{ left: 16, right: 24 }}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis type="number" />
                    <YAxis type="category" dataKey="source" width={110} tick={{ fontSize: 13 }} />
                    <Tooltip formatter={(value) => [value, 'จำนวน (ครั้ง)']} />
                    <Bar dataKey="count" fill={CHART_COLORS.teal} name="จำนวนครั้ง" />
                  </BarChart>
                </ResponsiveContainer>
                <ChartDescription>
                  {describeCatchByWaterSource(charts.catchByWaterSource, periodLabel)}
                </ChartDescription>
              </CardContent>
          </Card>

          {/* Rare Fish by Year */}
          <Card>
              <CardContent>
                <Box display="flex" alignItems="center" gap={1} mb={2}>
                  <Assessment color="primary" />
                  <Typography variant="h6">
                    ปลาหายาก (IUCN: CR/EN/VU/NT) ที่จับได้น้อยที่สุด <Box component="span" sx={{ fontWeight: 'normal', color: 'text.secondary', fontSize: '0.85em' }}>{periodLabel}</Box>
                  </Typography>
                </Box>
                {charts.rareFishByYear.length === 0 ? (
                  <Box display="flex" justifyContent="center" p={4}>
                    <Typography color="text.secondary">ไม่มีข้อมูลในช่วงเวลานี้</Typography>
                  </Box>
                ) : (
                  <ResponsiveContainer width="100%" height={400}>
                    <BarChart data={(() => {
                      // Transform data: collect all years, then create data points
                      const allYears = new Set();
                      charts.rareFishByYear.forEach(item => {
                        Object.keys(item.yearData).forEach(year => allYears.add(parseInt(year)));
                      });
                      const sortedYears = Array.from(allYears).sort((a, b) => a - b);

                      return sortedYears.map(year => {
                        const dataPoint = { year: year.toString() };
                        charts.rareFishByYear.forEach(item => {
                          dataPoint[item.species] = item.yearData[year] || 0;
                        });
                        return dataPoint;
                      });
                    })()}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis
                        dataKey="year"
                        tick={{ fontSize: 12 }}
                        label={{ value: 'ปี พ.ศ.', position: 'insideBottom', offset: -5 }}
                        height={50}
                      />
                      <YAxis
                        label={{ value: 'จำนวน (ตัว)', angle: -90, position: 'insideLeft' }}
                      />
                      <Tooltip
                        content={({ active, payload, label }) => {
                          if (active && payload && payload.length) {
                            return (
                              <Box sx={{ bgcolor: 'background.paper', p: 2, border: 1, borderColor: 'divider', borderRadius: 1 }}>
                                <Typography variant="body2" fontWeight="bold" mb={0.5}>ปี พ.ศ. {label}</Typography>
                                {payload
                                  .filter(p => p.value > 0)
                                  .map((p, idx) => {
                                    const fishItem = charts.rareFishByYear.find(f => f.species === p.dataKey);
                                    const displayName = fishItem?.displayName || p.name;
                                    const iucnStatus = fishItem?.iucnStatus || '';
                                    return (
                                      <Typography key={idx} variant="body2" sx={{ color: p.fill }}>
                                        {iucnStatus && <Box component="span" sx={{ fontWeight: 'bold', mr: 0.5 }}>[{iucnStatus}]</Box>}
                                        {displayName}: {p.value} ตัว
                                      </Typography>
                                    );
                                  })}
                              </Box>
                            );
                          }
                          return null;
                        }}
                      />
                      <Legend wrapperStyle={{ paddingTop: '20px' }} />
                      {charts.rareFishByYear.map((item, idx) => (
                        <Bar
                          key={item.species}
                          dataKey={item.species}
                          fill={PIE_COLORS[idx % PIE_COLORS.length]}
                          name={item.iucnStatus ? `[${item.iucnStatus}] ${item.displayName}` : item.displayName}
                        />
                      ))}
                    </BarChart>
                  </ResponsiveContainer>
                )}
                <ChartDescription>
                  {describeRareFish(charts.rareFishByYear, periodLabel)}
                </ChartDescription>
              </CardContent>
          </Card>
        </Box>
        )}


      </Box>
    </DashboardLayout>
  );
}
