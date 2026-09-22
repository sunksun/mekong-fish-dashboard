'use client';

import { useState, useEffect, useMemo } from 'react';
import {
  Typography,
  Card,
  CardContent,
  Alert,
  Box,
  Grid,
  Chip,
  Avatar,
  Button,
  TextField,
  TablePagination,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Paper
} from '@mui/material';
import {
  PeopleAlt,
  TrendingUp,
  Assessment,
  Agriculture,
  TrendingDown,
} from '@mui/icons-material';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import DashboardLayout from '@/components/Layout/DashboardLayout';
import { USER_ROLES } from '@/types';
import { useAuth } from '@/contexts/AuthContext';
import { db } from '@/lib/firebase';
import { collection, getDocsFromServer } from 'firebase/firestore';
import { monthKey, summarizeUsers, summarizeCatches } from '@/lib/user-statistics';
import { PRIMARY_STUDY_YEAR, recordMatchesResearchDataset } from '@/lib/research-period';

const FisherTooltip = ({ active, payload, periodLabel }) => {
  if (!active || !payload || !payload.length) return null;
  const fisher = payload[0].payload;
  return (
    <Box sx={{
      bgcolor: 'white',
      border: '1px solid #e0e0e0',
      borderRadius: 2,
      p: 1.5,
      boxShadow: 3,
      display: 'flex',
      alignItems: 'center',
      gap: 1.5,
      minWidth: 180,
    }}>
      <Avatar
        src={fisher.profilePhoto || ''}
        alt={fisher.name}
        sx={{ width: 40, height: 40, border: '2px solid #1976d2' }}
      >
        {!fisher.profilePhoto && fisher.name?.[0]}
      </Avatar>
      <Box>
        <Typography variant="body2" fontWeight="bold" sx={{ lineHeight: 1.3 }}>
          {fisher.name}
        </Typography>
        <Typography variant="caption" color="primary.main">
          {periodLabel}: {fisher.recordCountMonth} ครั้ง
        </Typography>
        <br />
        <Typography variant="caption" color="text.secondary">
          ปี {PRIMARY_STUDY_YEAR + 543}: {fisher.recordCountTotal} ครั้ง
        </Typography>
      </Box>
    </Box>
  );
};

const StatCard = ({ title, value, subtitle, icon: Icon, color = 'primary', trend }) => (
  <Card>
    <CardContent>
      <Box display="flex" alignItems="center" gap={2}>
        <Avatar sx={{ bgcolor: `${color}.main`, width: 56, height: 56 }}>
          <Icon sx={{ fontSize: 28 }} />
        </Avatar>
        <Box flex={1}>
          <Typography variant="h4" fontWeight="bold" color={`${color}.main`}>
            {value.toLocaleString()}
          </Typography>
          <Typography variant="body1" fontWeight="medium">
            {title}
          </Typography>
          {subtitle && (
            <Typography variant="body2" color="text.secondary">
              {subtitle}
            </Typography>
          )}
          {Number.isFinite(trend) && (
            <Box display="flex" alignItems="center" gap={0.5} mt={0.5}>
              {trend !== 0 && (trend < 0 ? <TrendingDown fontSize="small" color="error" /> : <TrendingUp fontSize="small" color="success" />)}
              <Typography variant="caption" color={trend === 0 ? 'text.secondary' : trend > 0 ? 'success.main' : 'error.main'}>
                {trend > 0 ? '+' : ''}{trend}% จากเดือนที่แล้ว
              </Typography>
            </Box>
          )}
        </Box>
      </Box>
    </CardContent>
  </Card>
);

export default function UserStatisticsPage() {
  const { hasAnyRole } = useAuth();
  const canViewStatistics = hasAnyRole([USER_ROLES.ADMIN]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [snapshot, setSnapshot] = useState(null);
  const [reload, setReload] = useState(0);
  const [period, setPeriod] = useState(monthKey(new Date()));
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(10);
  useEffect(() => {
    const saved = new URLSearchParams(window.location.search).get('period');
    if (saved?.startsWith(`${PRIMARY_STUDY_YEAR}-`)) setPeriod(saved);
  }, []);
  const changePeriod = (value) => {
    setPeriod(value);
    setPage(0);
    const url = new URL(window.location.href);
    url.searchParams.set('period', value);
    window.history.replaceState(null, '', url);
  };
  useEffect(() => {
    if (!canViewStatistics) return;
    let cancelled = false;
    setLoading(true);
    setError('');
    Promise.all([getDocsFromServer(collection(db, 'users')), getDocsFromServer(collection(db, 'fishingRecords'))])
      .then(([users, records]) => {
        if (!cancelled) {
          setSnapshot({
            users: users.docs.map(d => ({ ...d.data(), id: d.id })),
            records: records.docs.filter(d => recordMatchesResearchDataset(d.data())).map(d => ({ ...d.data(), id: d.id })),
            loadedAt: new Date(),
          });
          setPage(0);
        }
      })
      .catch(() => { if (!cancelled) setError('โหลดข้อมูลไม่สำเร็จ กรุณาตรวจสอบการเชื่อมต่อและลองใหม่'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [canViewStatistics, reload]);
  const stats = useMemo(() => snapshot ? summarizeUsers(snapshot.users, snapshot.loadedAt) : null, [snapshot]);
  const { fishersData: fisherCatchData, audit } = useMemo(() => summarizeCatches(snapshot?.users || [], snapshot?.records || [], period), [snapshot, period]);
  const chartData = fisherCatchData.filter(f => f.recordCountMonth > 0);
  const filtered = fisherCatchData.filter(f => f.name.toLocaleLowerCase('th').includes(search.trim().toLocaleLowerCase('th')));
  const visibleFishers = filtered.slice(page * rowsPerPage, (page + 1) * rowsPerPage);
  const selectedYear = Number(period.slice(0, 4));
  const selectedMonth = Number(period.slice(5));
  const periodLabel = new Date(`${period}-01T00:00:00+07:00`).toLocaleDateString('th-TH', { month: 'long', year: 'numeric', timeZone: 'Asia/Bangkok' });
  const years = [PRIMARY_STUDY_YEAR];

  if (!canViewStatistics) {
    return (
      <DashboardLayout>
        <Box sx={{ p: 1, pl: 1.5 }}>
          <Alert severity="error">
            คุณไม่มีสิทธิ์เข้าถึงสถิติผู้ใช้งาน (เฉพาะผู้ดูแลระบบ)
          </Alert>
        </Box>
      </DashboardLayout>
    );
  }

  if (loading) {
    return (
      <DashboardLayout>
        <Box sx={{ p: 1, pl: 1.5 }}>
          <Box display="flex" alignItems="center" gap={2}>
            <Typography>กำลังโหลดสถิติผู้ใช้งาน...</Typography>
          </Box>
        </Box>
      </DashboardLayout>
    );
  }

  if (error || !stats) {
    return (
      <DashboardLayout>
        <Box sx={{ p: 1, pl: 1.5 }}>
          <Alert severity="error" action={<Button color="inherit" onClick={() => setReload(v => v + 1)}>ลองใหม่</Button>}>{error || 'ไม่มีข้อมูลสถิติผู้ใช้งาน'}</Alert>
        </Box>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout>
      <Box sx={{ p: 1, pl: 1.5 }}>
        {/* Header */}
        <Box mb={3}>
          <Typography variant="h4" gutterBottom>
            สถิติผู้ใช้งาน
          </Typography>
          <Typography variant="body1" color="text.secondary">
            วิเคราะห์และติดตามสถิติการใช้งานระบบของผู้ใช้งานทั้งหมด
          </Typography>
          <Button onClick={() => setReload(v => v + 1)}>โหลดข้อมูลล่าสุด</Button>
        </Box>

        {/* Overview Stats */}
        <Grid container spacing={2} mb={3}>
          <Grid size={{ xs: 12, sm: 6, md: 3 }}>
            <StatCard
              title="ผู้ใช้งานทั้งหมด"
              value={stats.totalUsers}
              subtitle="รวมทุกประเภท"
              icon={PeopleAlt}
              color="primary"
            />
          </Grid>
          <Grid size={{ xs: 12, sm: 6, md: 3 }}>
            <StatCard
              title="ใช้งานใน 30 วันล่าสุด"
              value={stats.activeUsers}
              subtitle={`${stats.totalUsers > 0 ? ((stats.activeUsers / stats.totalUsers) * 100).toFixed(1) : 0}% ของทั้งหมด`}
              icon={Assessment}
              color="success"
            />
          </Grid>
          <Grid size={{ xs: 12, sm: 6, md: 3 }}>
            <StatCard
              title="ผู้ใช้ใหม่เดือนนี้"
              value={stats.newUsersThisMonth}
              subtitle={stats.growthRate === null ? "เดือนที่แล้วไม่มีผู้ใช้ใหม่ จึงไม่คำนวณเปอร์เซ็นต์" : "เทียบกับเดือนที่แล้ว"}
              icon={TrendingUp}
              color="info"
              trend={stats.growthRate}
            />
          </Grid>
          <Grid size={{ xs: 12, sm: 6, md: 3 }}>
            <StatCard
              title="ชาวประมง"
              value={stats.usersByRole[USER_ROLES.FISHER] || 0}
              subtitle={`${stats.totalUsers > 0 ? (((stats.usersByRole[USER_ROLES.FISHER] || 0) / stats.totalUsers) * 100).toFixed(1) : 0}% ของทั้งหมด`}
              icon={Agriculture}
              color="warning"
            />
          </Grid>
        </Grid>

        {/* Fisher Catch Statistics Chart */}
        <Card sx={{ mb: 3 }}>
          <CardContent>
            <Box display="flex" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={2} mb={3}>
              <Box>
                <Typography variant="h6" gutterBottom>
                  จำนวนครั้งที่ชาวประมงบันทึกข้อมูล
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  นับเฉพาะรายการที่ยืนยันแล้วของบัญชีชาวประมง รวมกรณีนักวิจัยบันทึกให้
                </Typography>
              </Box>
              <FormControl size="small" sx={{ minWidth: 150 }}>
                <InputLabel id="statistics-month">เดือน</InputLabel>
                <Select
                  labelId="statistics-month"
                  value={selectedMonth}
                  label="เดือน"
                  onChange={(e) => changePeriod(`${selectedYear}-${String(e.target.value).padStart(2, '0')}`)}
                >
                  <MenuItem value={1}>มกราคม</MenuItem>
                  <MenuItem value={2}>กุมภาพันธ์</MenuItem>
                  <MenuItem value={3}>มีนาคม</MenuItem>
                  <MenuItem value={4}>เมษายน</MenuItem>
                  <MenuItem value={5}>พฤษภาคม</MenuItem>
                  <MenuItem value={6}>มิถุนายน</MenuItem>
                  <MenuItem value={7}>กรกฎาคม</MenuItem>
                  <MenuItem value={8}>สิงหาคม</MenuItem>
                  <MenuItem value={9}>กันยายน</MenuItem>
                  <MenuItem value={10}>ตุลาคม</MenuItem>
                  <MenuItem value={11}>พฤศจิกายน</MenuItem>
                  <MenuItem value={12}>ธันวาคม</MenuItem>
                </Select>
              </FormControl>
              <FormControl size="small" sx={{ minWidth: 120 }}>
                <InputLabel id="statistics-year">ปี</InputLabel>
                <Select labelId="statistics-year" label="ปี" value={selectedYear} onChange={e => changePeriod(`${e.target.value}-${String(selectedMonth).padStart(2, '0')}`)}>
                  {years.map(year => <MenuItem key={year} value={year}>{year + 543}</MenuItem>)}
                </Select>
              </FormControl>
            </Box>
            <Typography variant="body2" sx={{ mb: 2 }}>
              {periodLabel}: {fisherCatchData.reduce((sum, fisher) => sum + fisher.recordCountMonth, 0).toLocaleString()} ครั้ง จากชาวประมง {chartData.length} คน
            </Typography>
            {chartData.length > 0 ? (
              <ResponsiveContainer width="100%" height={Math.max(260, chartData.length * 40)}>
                <BarChart
                  data={chartData}
                  layout="vertical"
                  margin={{ top: 5, right: 30, left: 20, bottom: 5 }}
                >
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis type="number" allowDecimals={false} />
                  <YAxis
                    dataKey="name"
                    type="category"
                    width={150}
                    tick={{ fontSize: 12 }}
                  />
                  <Tooltip content={<FisherTooltip periodLabel={periodLabel} />} />
                  <Legend />
                  <Bar dataKey="recordCountMonth" name={`จำนวนครั้งที่บันทึก (${periodLabel})`} fill="#1976d2" />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <Alert severity="info">
                ไม่มีรายการที่ยืนยันแล้วของชาวประมงใน{periodLabel}
              </Alert>
            )}
          </CardContent>
        </Card>

        {/* Fisher List Table */}
        <Card sx={{ mb: 3 }}>
          <CardContent>
            <Box mb={2}>
              <Typography variant="h6" gutterBottom>
                รายชื่อชาวประมงทั้งหมด ({fisherCatchData.length} คน)
              </Typography>
              <Typography variant="body2" color="text.secondary">
                นับจำนวนครั้งที่บันทึกข้อมูล (เฉพาะรายการที่ยืนยันแล้ว)
              </Typography>
            </Box>
            <TextField label="ค้นหาชื่อชาวประมง" value={search} onChange={e => { setSearch(e.target.value); setPage(0); }} size="small" fullWidth sx={{ mb: 2 }} />
            <TableContainer component={Paper} variant="outlined">
              <Table size="small">
                <TableHead>
                  <TableRow sx={{ bgcolor: 'primary.main' }}>
                    <TableCell width={50} align="center"><Typography variant="caption" fontWeight="bold" color="white">#</Typography></TableCell>
                    <TableCell><Typography variant="caption" fontWeight="bold" color="white">ชื่อ-นามสกุล</Typography></TableCell>
                    <TableCell align="center"><Typography variant="caption" fontWeight="bold" color="white">{periodLabel}</Typography></TableCell>
                    <TableCell align="center"><Typography variant="caption" fontWeight="bold" color="white">ครั้งทั้งหมด (ปี {PRIMARY_STUDY_YEAR + 543})</Typography></TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {visibleFishers.map((fisher, index) => (
                    <TableRow
                      key={fisher.userId}
                      sx={{ '&:nth-of-type(odd)': { bgcolor: 'grey.50' }, '&:hover': { bgcolor: 'action.hover' } }}
                    >
                      <TableCell align="center">
                        <Typography variant="body2" color="text.secondary">{page * rowsPerPage + index + 1}</Typography>
                      </TableCell>
                      <TableCell>
                        <Typography variant="body2" fontWeight={fisher.recordCountMonth > 0 ? 'medium' : 'regular'}>
                          {fisher.name}
                        </Typography>
                      </TableCell>
                      <TableCell align="center">
                        {fisher.recordCountMonth > 0 ? (
                          <Chip
                            label={`${fisher.recordCountMonth} ครั้ง`}
                            size="small"
                            color="primary"
                            variant="filled"
                          />
                        ) : (
                          <Typography variant="body2" color="text.disabled">-</Typography>
                        )}
                      </TableCell>
                      <TableCell align="center">
                        {fisher.recordCountTotal > 0 ? (
                          <Chip
                            label={`${fisher.recordCountTotal} ครั้ง`}
                            size="small"
                            color="success"
                            variant="outlined"
                          />
                        ) : (
                          <Typography variant="body2" color="text.disabled">-</Typography>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                  {filtered.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={4} align="center">
                        <Typography variant="body2" color="text.secondary" sx={{ py: 2 }}>
                          ไม่พบชาวประมงที่ตรงกับการค้นหา
                        </Typography>
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </TableContainer>
            <TablePagination component="div" count={filtered.length} page={page} onPageChange={(_, value) => setPage(value)} rowsPerPage={rowsPerPage} rowsPerPageOptions={[10, 25, 50]} onRowsPerPageChange={e => { setRowsPerPage(Number(e.target.value)); setPage(0); }} labelRowsPerPage="แถวต่อหน้า" labelDisplayedRows={({ from, to, count }) => `${from}–${to} จาก ${count}`} />
          </CardContent>
        </Card>

        <Alert severity={audit.missingUser || audit.otherRole || audit.invalidDate ? 'warning' : 'info'} sx={{ mt: 3 }}>
          รายการทั้งหมด {audit.all.toLocaleString()} ครั้ง: อยู่ในสถิติชาวประมง {audit.included.toLocaleString()} ครั้ง,
          ยังไม่ยืนยัน {audit.unverified} ครั้ง, ไม่พบบัญชีเจ้าของรายการ {audit.missingUser} ครั้ง,
          เจ้าของรายการมีบทบาทอื่น {audit.otherRole} ครั้ง
          {audit.invalidDate > 0 && ` — มี ${audit.invalidDate} ครั้งในยอดชาวประมงที่ระบุเดือนไม่ได้`}
        </Alert>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
          โหลดข้อมูลล่าสุด: {snapshot.loadedAt.toLocaleString('th-TH', { timeZone: 'Asia/Bangkok' })} (เวลาไทย)
          ข้อมูลอัปเดตเมื่อเปิดหน้าหรือกดโหลดข้อมูลล่าสุด
        </Typography>
      </Box>
    </DashboardLayout>
  );
}
