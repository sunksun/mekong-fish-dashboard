'use client';

import { useState, useEffect, useMemo } from 'react';
import {
  Grid,
  Card,
  CardContent,
  Typography,
  Box,
  CircularProgress,
  Alert,
  Select,
  MenuItem,
  FormControl
} from '@mui/material';
import {
  TrendingUp,
  HourglassEmpty,
  AttachMoney
} from '@mui/icons-material';
import {
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Cell,
  Legend
} from 'recharts';
import { TextField, InputAdornment } from '@mui/material';
import { Search } from '@mui/icons-material';
import DashboardLayout from '@/components/Layout/DashboardLayout';
import { db } from '@/lib/firebase';
import { collection, getDocs } from 'firebase/firestore';
import { getFishCount, getRecordDate, isExcludedOrPlaceholder, isVerified } from '@/lib/firestore-helpers';
import { computeAvgIncomePerFisherForPreviousMonth, formatThaiYearMonthFull, bangkokYearMonth } from '@/lib/avg-income-per-fisher';
import { computeFishListTotals } from '@/lib/fish-value';
import { recordMatchesResearchDataset } from '@/lib/research-period';
import { formatFishName } from '@/lib/fish-name-format';

// Stat Card Component
const StatCard = ({ title, value, icon: Icon, iconType, color, loading = false, subtitle }) => (
  <Card>
    <CardContent>
      <Box display="flex" alignItems="center" gap={2}>
        <Box
          sx={{
            backgroundColor: `${color}.light`,
            borderRadius: '50%',
            p: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center'
          }}
        >
          {iconType === 'svg' ? (
            <Box
              component="img"
              src={Icon}
              alt={title}
              sx={{ width: 24, height: 24 }}
            />
          ) : (
            <Icon sx={{ color: `${color}.main`, fontSize: 24 }} />
          )}
        </Box>
        <Box flex={1}>
          <Typography variant="body2" color="text.secondary">
            {title}
          </Typography>
          {loading ? (
            <CircularProgress size={20} />
          ) : (
            <Typography variant="h4" fontWeight="bold">
              {value}
            </Typography>
          )}
          {!loading && subtitle && (
            <Typography variant="caption" color="text.secondary">
              {subtitle}
            </Typography>
          )}
        </Box>
      </Box>
    </CardContent>
  </Card>
);


const SPECIES_COLORS = ['#1976d2', '#2e7d32', '#ed6c02', '#7b1fa2', '#0288d1', '#c62828', '#558b2f', '#f57c00'];

export default function DashboardPage() {
  const [stats, setStats] = useState({
    totalUsers: 0, totalCatch: 0, totalWeight: 0,
    totalValue: 0, avgPerFisher: 0,
    avgIncomePerFisherPreviousMonth: 0
  });
  const [avgIncomePreviousMonthLabel, setAvgIncomePreviousMonthLabel] = useState('');
  const [verificationStats, setVerificationStats] = useState({ pending: 0, verified: 0 });
  const [topSpecies, setTopSpecies] = useState([]);
  const [shrimpMonthly, setShrimpMonthly] = useState([]);
  const [fishPrices, setFishPrices] = useState([]);
  const [priceLoadingMonth, setPriceLoadingMonth] = useState(false);
  // ใช้ useMemo เพื่อไม่ให้เปลี่ยนทุก render และไม่ stale ถ้าหน้าเปิดข้ามวัน
  const now = useMemo(() => new Date(), []);
  const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const [selectedPriceMonth, setSelectedPriceMonth] = useState(currentMonth);
  const [fishSearchTerm, setFishSearchTerm] = useState('');
  const [selectedFish, setSelectedFish] = useState('ตะกาก');
  const [fishTrendData, setFishTrendData] = useState([]);
  const [fishTrendLoading, setFishTrendLoading] = useState(true);
  const [allFishNames, setAllFishNames] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    const fetchAll = async () => {
      try {
        setLoading(true);
        setError(null);

        const recordsRef = collection(db, 'fishingRecords');

        // Run all fetches in parallel — ให้ error propagate ขึ้น setError ด้านล่าง
        // (เดิมใช้ .catch(() => ({ size: 0 })) กลืน error ทำให้ KPI = 0 โดยไม่แจ้งผู้ใช้)
        // หมายเหตุ: หน้านี้อ่าน fishingRecords ทั้ง collection ครั้งเดียวเท่านั้น —
        // รายชื่อปลาสำหรับช่องค้นหาก็ดึงจาก snapshot นี้ (เดิมอ่านซ้ำอีกรอบเต็ม ๆ)
        // และเลิก query "บันทึกวันนี้" ที่ไม่ได้แสดงผลบนหน้า
        const [usersSnap, recordsSnap, speciesSnap] = await Promise.all([
          getDocs(collection(db, 'users')),
          getDocs(recordsRef),
          getDocs(collection(db, 'fish_species')),
        ]);

        // ชื่อ → local_name จากแคตตาล็อก ใช้ใส่ tooltip ของกราฟ "ชนิดปลาที่จับได้มากที่สุด"
        // (แกน Y เก็บชื่อสั้นไว้เหมือนเดิม กันข้อความล้น)
        const localNameByFishName = new Map();
        speciesSnap.forEach(doc => {
          const d = doc.data();
          const key = (d.thai_name || d.common_name_thai || '').trim();
          if (key && d.local_name) localNameByFishName.set(key, d.local_name);
        });

        // ── Basic stats ──────────────────────────────────────────────────
        const totalUsers = usersSnap.size;
        let totalWeight = 0, totalValue = 0, verifiedCount = 0, unverifiedCount = 0;
        const speciesAgg = {};
        const shrimpByMonth = {}; // YYYY-MM → { count, weight }

        const activeFisherIds = new Set();
        const fishNameSet = new Set();
        const primaryRecordDocs = recordsSnap.docs.filter(doc => recordMatchesResearchDataset(doc.data(), 'primary', now));
        primaryRecordDocs.forEach(doc => {
          const d = doc.data();
          // totalWeight/totalValue ที่เก็บระดับ record อาจเป็นข้อมูลเก่าหรือคลาดเคลื่อน
          // Dashboard จึงยึด fishList เป็น source of truth และคำนวณใหม่ทุกครั้ง
          const recordTotals = computeFishListTotals(d.fishList);
          totalWeight += recordTotals.totalWeight;
          totalValue += recordTotals.totalValue;
          const fisherId = d.fisherInfo?.id || d.userId;
          if (fisherId) activeFisherIds.add(fisherId);
          if (isVerified(d)) verifiedCount++; else unverifiedCount++;

          // หา record date (รองรับ catchDate/date/timestamp)
          const recDate = getRecordDate(d);

          // Aggregate species + shrimp
          (d.fishList || []).forEach(fish => {
            const name = (fish.name || fish.commonName || '').trim();
            // Firestore เก็บเป็น string — parse เป็นตัวเลข
            const hasRecordedCount = fish.count != null || fish.quantity != null;
            const cnt = getFishCount(fish);
            const wt = parseFloat(fish.weight) || 0;

            // กุ้งจุ่ม — แยกออกมาแสดง card ของกุ้งโดยเฉพาะ
            if (name === 'กุ้งจ่ม' && recDate) {
              const key = bangkokYearMonth(recDate);
              if (!shrimpByMonth[key]) shrimpByMonth[key] = { count: 0, weight: 0, countIncomplete: false };
              shrimpByMonth[key].count += cnt;
              shrimpByMonth[key].weight += wt;
              if (!hasRecordedCount) shrimpByMonth[key].countIncomplete = true;
            }

            if (isExcludedOrPlaceholder(name)) return;
            fishNameSet.add(name);
            speciesAgg[name] = (speciesAgg[name] || 0) + cnt;
          });
        });
        setAllFishNames(Array.from(fishNameSet).sort());

        // จัด shrimp เป็น series 12 เดือนล่าสุด (ก่อนปัจจุบัน-11 → ปัจจุบัน)
        // key ของแกนต้องสร้างด้วย bangkokYearMonth เช่นเดียวกับตอนจัดกลุ่มข้อมูล
        // มิฉะนั้นผู้ใช้ที่เบราว์เซอร์อยู่คนละ timezone จะเห็นเดือนเลื่อน
        const thMonths = ['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.'];
        const [nowY, nowM] = bangkokYearMonth(now).split('-').map(Number);
        const shrimpSeries = [];
        for (let i = 11; i >= 0; i--) {
          const dt = new Date(Date.UTC(nowY, nowM - 1 - i, 1));
          const key = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
          const v = shrimpByMonth[key] || { count: 0, weight: 0, countIncomplete: false };
          shrimpSeries.push({
            month: `${thMonths[dt.getUTCMonth()]} ${dt.getUTCFullYear() + 543}`,
            count: v.count,
            countIncomplete: v.countIncomplete,
            weight: Math.round(v.weight * 10) / 10,
          });
        }
        setShrimpMonthly(shrimpSeries);

        const totalCatch = primaryRecordDocs.length;
        // เดิมหารด้วย totalUsers (ผู้ใช้ทุกบทบาท รวม admin/researcher ที่ไม่เคยบันทึก)
        // และป้ายกำกับเขียนว่า 'ต่อวัน' ทั้งที่ไม่ได้หารด้วยจำนวนวัน — แก้ให้ตรงกับที่คำนวณจริง
        const activeFisherCount = activeFisherIds.size;
        const avgPerFisher = activeFisherCount > 0 ? totalWeight / activeFisherCount : 0;

        // รายได้เฉลี่ยต่อชาวประมง เฉพาะเดือนก่อนหน้าเดือนปัจจุบัน (Asia/Bangkok)
        // verifiedOnly: false — ให้นับชุดเดียวกับการ์ดอื่นทุกใบบนหน้านี้ (ทุก record
        // ในชุดข้อมูลหลัก) เดิมการ์ดนี้ใบเดียวกรอง verified ทำให้ตัวเลขบนหน้าเดียวกัน
        // มาจากสองเกณฑ์โดยไม่มีอะไรบอกผู้ใช้ — การ์ด "คิวตรวจสอบ" คือตัวบอกว่ามีของรอตรวจ
        const allRecordsData = primaryRecordDocs.map(doc => doc.data());
        const { avgIncomePerFisher, previousMonthKey } = computeAvgIncomePerFisherForPreviousMonth(
          allRecordsData, now, { verifiedOnly: false }
        );
        setAvgIncomePreviousMonthLabel(formatThaiYearMonthFull(previousMonthKey));

        setStats({
          totalUsers,
          totalCatch,
          totalWeight: parseFloat(totalWeight.toFixed(1)),
          totalValue: Math.round(totalValue),
          avgPerFisher: parseFloat(avgPerFisher.toFixed(1)),
          avgIncomePerFisherPreviousMonth: avgIncomePerFisher
        });

        // ── Verification stats ───────────────────────────────────────────
        setVerificationStats({ pending: unverifiedCount, verified: verifiedCount });

        // ── Top 10 species by count ───────────────────────────────────────
        const top10 = Object.entries(speciesAgg)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 10)
          .map(([name, count]) => ({ name, count, localName: localNameByFishName.get(name) || '' }));
        setTopSpecies(top10);

      } catch (err) {
        console.error('Dashboard fetch error:', err);
        if (err.code === 'permission-denied') setError('ไม่มีสิทธิ์เข้าถึงข้อมูล กรุณาตรวจสอบ Firestore Security Rules');
        else if (err.code === 'unavailable') setError('ไม่สามารถเชื่อมต่อกับ Firebase กรุณาตรวจสอบการเชื่อมต่ออินเทอร์เน็ต');
        else setError(`ไม่สามารถโหลดข้อมูลได้: ${err.message || 'Unknown error'}`);
      } finally {
        setLoading(false);
      }
    };

    fetchAll();
  }, [now]);

  // ดึงราคาปลารายเดือนเมื่อเลือกชนิดปลา
  useEffect(() => {
    if (!selectedFish) return;
    const fetchTrend = async () => {
      setFishTrendLoading(true);
      try {
        const thMonths = ['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.'];
        // request เดียวได้ทั้ง 6 เดือน (เดิมยิง 6 request ต่อการเลือกปลาหนึ่งชนิด
        // เลือกเร็ว ๆ 10 ชนิดก็ชน rate limit 60/นาที)
        const res = await fetch(`/api/fish-prices?series=6&name=${encodeURIComponent(selectedFish)}`);
        const data = await res.json();
        const series = data.success ? data.series : [];
        setFishTrendData(series.map(({ month, avgPrice, sampleCount }) => {
          const [y, m] = month.split('-').map(Number);
          return {
            month: `${thMonths[m - 1]} ${String(y + 543).slice(-2)}`,
            avgPrice,
            sampleCount,
          };
        }));
      } catch {
        setFishTrendData([]);
      } finally {
        setFishTrendLoading(false);
      }
    };
    fetchTrend();
  }, [selectedFish]);

  useEffect(() => {
    const fetchPrices = async () => {
      setPriceLoadingMonth(true);
      try {
        const res = await fetch(`/api/fish-prices?month=${selectedPriceMonth}&fishOnly=1`);
        const data = await res.json();
        if (data.success) setFishPrices(data.data.slice(0, 10));
        else setFishPrices([]);
      } catch {
        setFishPrices([]);
      } finally {
        setPriceLoadingMonth(false);
      }
    };
    fetchPrices();
  }, [selectedPriceMonth]);

  if (error) {
    return (
      <DashboardLayout>
        <Alert severity="error">{error}</Alert>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout>
      <Box sx={{ 
        height: '100%', 
        display: 'flex', 
        flexDirection: 'column',
        p: 1, // Add minimal padding to the dashboard content
        pl: 1.5 // เพิ่มระยะห่างจาก sidebar นิดหน่อย (12px)
      }}>
        {/* Header */}
        <Box mb={1}>
          <Box display="flex" alignItems="center" gap={1.5} mb={0.25}>
            <Box
              component="img"
              src="/icons/fishing-spot-marker.svg"
              alt="Mekong Fish Dashboard"
              sx={{ width: 40, height: 40 }}
            />
            <Typography variant="h4" fontWeight="600">
              แดชบอร์ดการประมงแม่น้ำโขง
            </Typography>
          </Box>
          <Typography variant="body1" color="text.secondary">
            ภาพรวมข้อมูลการจับปลาและการใช้งานระบบ
          </Typography>
        </Box>
        
        {/* ภาพรวมข้อมูลการจับปลาและการใช้งานระบบ */}
        <Grid container spacing={2} mb={2}>
          <Grid item xs={12} md={3}>
            <StatCard
              title="การจับปลาทั้งหมด (ครั้ง)"
              value={loading ? '-' : stats.totalCatch.toLocaleString()}
              icon="/icons/fish-marker.svg"
              iconType="svg"
              color="primary"
              loading={loading}
            />
          </Grid>
          <Grid item xs={12} md={3}>
            <StatCard
              title="น้ำหนักรวม (กก.)"
              value={loading ? '-' : stats.totalWeight.toLocaleString()}
              icon={TrendingUp}
              color="success"
              loading={loading}
            />
          </Grid>
          <Grid item xs={12} md={3}>
            <StatCard
              title="คิวตรวจสอบข้อมูล"
              value={loading ? '-' : verificationStats.pending.toLocaleString()}
              icon={HourglassEmpty}
              color="warning"
              loading={loading}
            />
          </Grid>
          <Grid item xs={12} md={3}>
            <StatCard
              title="เฉลี่ยต่อชาวประมงที่มีบันทึก (กก.)"
              value={loading ? '-' : stats.avgPerFisher.toFixed(1)}
              icon={TrendingUp}
              color="success"
              loading={loading}
            />
          </Grid>
        </Grid>

        {/* GIS Quick Access */}
        <Box mb={2}>
          <Typography variant="h6" gutterBottom sx={{ mb: 1.5 }}>
            มูลค่าการจับปลา
          </Typography>
          <Grid container spacing={2}>
            <Grid item xs={12} sm={6} md={4}>
              <StatCard
                title="มูลค่ารวมทั้งหมด"
                value={loading ? '-' : `${stats.totalValue.toLocaleString()} บาท`}
                icon={AttachMoney}
                color="success"
                loading={loading}
                subtitle="ราคาขาย × น้ำหนัก รวมทุกรายการปลาในชุดข้อมูลหลัก"
              />
            </Grid>
            <Grid item xs={12} sm={6} md={4}>
              <StatCard
                title="รายได้เฉลี่ยต่อชาวประมง"
                value={loading ? '-' : `${stats.avgIncomePerFisherPreviousMonth.toLocaleString('th-TH', { maximumFractionDigits: 0 })} บาท`}
                icon={AttachMoney}
                color="primary"
                loading={loading}
                subtitle={avgIncomePreviousMonthLabel ? `ข้อมูลเดือน${avgIncomePreviousMonthLabel} · ราคาขาย × น้ำหนัก ÷ จำนวนชาวประมงที่มีบันทึกในเดือนนั้น` : ''}
              />
            </Grid>
          </Grid>
        </Box>

        {/* ── Analytics Row ── */}
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, mt: 0.5 }}>

          {/* Top Fish Species Chart */}
          <Box>
            <Card sx={{ height: '100%' }}>
              <CardContent>
                <Typography variant="h6" fontWeight={600} gutterBottom>
                  ชนิดปลาที่จับได้มากที่สุด
                </Typography>
                {loading ? (
                  <Box display="flex" justifyContent="center" alignItems="center" height={260}>
                    <CircularProgress />
                  </Box>
                ) : topSpecies.length === 0 ? (
                  <Alert severity="info">ไม่พบข้อมูลชนิดปลา</Alert>
                ) : (
                  <ResponsiveContainer width="100%" height={Math.max(320, topSpecies.length * 44)}>
                    <BarChart data={topSpecies} layout="vertical" margin={{ left: 8, right: 40, top: 4, bottom: 4 }}>
                      <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                      <XAxis type="number" tick={{ fontSize: 12 }} allowDecimals={false} />
                      <YAxis
                        dataKey="name" type="category" width={120}
                        tick={{ fontSize: 12 }} tickLine={false}
                      />
                      <Tooltip
                        // Y-axis labels stay short (fixed 120px width, no wrapping in Recharts) —
                        // the full "commonName (localName)" only shows here on hover, where there's room.
                        labelFormatter={(label, item) => formatFishName(item?.[0]?.payload) || label}
                        formatter={(v) => [`${v.toLocaleString()} ตัว`, 'จำนวน']}
                        contentStyle={{ fontSize: 12 }}
                      />
                      <Bar dataKey="count" radius={[0, 4, 4, 0]}>
                        {topSpecies.map((entry, i) => (
                          <Cell key={entry.name || `species-${i}`} fill={SPECIES_COLORS[i % SPECIES_COLORS.length]} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>
          </Box>

          {/* Fish Price Chart */}
          <Box>
            <Card sx={{ height: '100%' }}>
              <CardContent>
                <Box display="flex" alignItems="center" justifyContent="space-between" mb={1}>
                  <Box>
                    <Typography variant="h6" fontWeight={600}>
                      ราคาปลาเฉลี่ย — 10 ชนิดราคาสูงสุด
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      ค่าเฉลี่ยของราคา (บาท/กก.) ที่บันทึกในเดือนที่เลือก ไม่ถ่วงน้ำหนักด้วยปริมาณ — เรียงตามราคา ไม่ใช่ปริมาณที่จับได้
                    </Typography>
                  </Box>
                  <FormControl size="small" sx={{ minWidth: 140 }}>
                    <Select
                      value={selectedPriceMonth}
                      onChange={(e) => setSelectedPriceMonth(e.target.value)}
                    >
                      {Array.from({ length: 12 }, (_, i) => {
                        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
                        const val = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
                        const thNames = ['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.'];
                        const label = `${thNames[d.getMonth()]} ${d.getFullYear() + 543}`;
                        return <MenuItem key={val} value={val}>{label}</MenuItem>;
                      })}
                    </Select>
                  </FormControl>
                </Box>
                {priceLoadingMonth ? (
                  <Box display="flex" justifyContent="center" alignItems="center" height={260}>
                    <CircularProgress />
                  </Box>
                ) : fishPrices.length === 0 ? (
                  <Alert severity="info">ไม่พบข้อมูลราคาปลาในเดือนที่เลือก</Alert>
                ) : (
                  <ResponsiveContainer width="100%" height={Math.max(320, fishPrices.length * 44)}>
                    <BarChart data={fishPrices} layout="vertical" margin={{ left: 8, right: 60, top: 4, bottom: 4 }}>
                      <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                      <XAxis type="number" tick={{ fontSize: 12 }} unit=" ฿" allowDecimals={false} />
                      <YAxis
                        dataKey="name" type="category" width={120}
                        tick={{ fontSize: 12 }} tickLine={false}
                      />
                      <Tooltip
                        // Y-axis labels stay short (fixed 120px width, no wrapping in Recharts) —
                        // the full "commonName (localName)" only shows here on hover, where there's room.
                        labelFormatter={(label, item) => formatFishName(item?.[0]?.payload) || label}
                        formatter={(v, _name, item) => {
                          const p = item?.payload || {};
                          const n = p.priceSampleCount ?? 0;
                          const range = p.minPrice != null && p.maxPrice != null && p.minPrice !== p.maxPrice
                            ? ` · ช่วง ${p.minPrice.toLocaleString()}–${p.maxPrice.toLocaleString()}`
                            : '';
                          return [`${v.toLocaleString()} บาท/กก. (จาก ${n.toLocaleString()} รายการ${range})`, 'ราคาเฉลี่ย'];
                        }}
                        contentStyle={{ fontSize: 12 }}
                      />
                      <Bar dataKey="avgPrice" radius={[0, 4, 4, 0]}>
                        {fishPrices.map((entry, i) => (
                          <Cell key={entry.name || `price-${i}`} fill={SPECIES_COLORS[i % SPECIES_COLORS.length]} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>
          </Box>

          {/* Shrimp (กุ้งจ่ม) Monthly Catch */}
          <Box>
            <Card sx={{ height: '100%' }}>
              <CardContent>
                <Box display="flex" alignItems="center" justifyContent="space-between" mb={1}>
                  <Typography variant="h6" fontWeight={600}>
                    การจับกุ้งจ่มรายเดือน
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    ย้อนหลัง 12 เดือน
                  </Typography>
                </Box>
                {shrimpMonthly.length === 0 || shrimpMonthly.every(m => m.weight === 0 && m.count === 0) ? (
                  <Alert severity="info">ยังไม่มีข้อมูลการจับกุ้งจ่มในช่วง 12 เดือนล่าสุด</Alert>
                ) : (
                  <ResponsiveContainer width="100%" height={320}>
                    <BarChart data={shrimpMonthly} margin={{ left: 8, right: 16, top: 8, bottom: 4 }}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 12 }} unit=" กก." />
                      <Tooltip
                        formatter={(v, _name, item) => {
                          const cnt = item?.payload?.count ?? 0;
                          return [
                            item?.payload?.countIncomplete
                              ? `${v.toLocaleString()} กก. (ข้อมูลจำนวนตัวไม่ครบ)`
                              : `${v.toLocaleString()} กก. (${cnt.toLocaleString()} ตัว)`,
                            'น้ำหนัก',
                          ];
                        }}
                        contentStyle={{ fontSize: 12 }}
                      />
                      <Legend />
                      <Bar dataKey="weight" name="น้ำหนัก (กก.)" fill="#ef6c00" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>
          </Box>

          {/* Fish Price Trend Card */}
          <Box>
            <Card sx={{ height: '100%' }}>
              <CardContent>
                <Typography variant="h6" fontWeight={600} mb={2}>
                  ราคาปลารายเดือน
                </Typography>

                {/* Search input */}
                <TextField
                  size="small"
                  fullWidth
                  placeholder="ค้นหาชื่อปลา..."
                  value={fishSearchTerm}
                  onChange={(e) => setFishSearchTerm(e.target.value)}
                  slotProps={{
                    input: {
                      startAdornment: (
                        <InputAdornment position="start">
                          <Search fontSize="small" />
                        </InputAdornment>
                      )
                    }
                  }}
                  sx={{ mb: 1 }}
                />

                {/* Fish name list (filtered) */}
                {fishSearchTerm.length > 0 && (
                  <Box
                    sx={{
                      border: '1px solid',
                      borderColor: 'divider',
                      borderRadius: 1,
                      maxHeight: 160,
                      overflowY: 'auto',
                      mb: 2,
                    }}
                  >
                    {allFishNames
                      .filter(n => n.includes(fishSearchTerm))
                      .slice(0, 20)
                      .map(name => (
                        <Box
                          key={name}
                          onClick={() => { setSelectedFish(name); setFishSearchTerm(''); }}
                          sx={{
                            px: 2, py: 0.75, cursor: 'pointer', fontSize: 14,
                            bgcolor: selectedFish === name ? 'primary.50' : 'transparent',
                            '&:hover': { bgcolor: 'action.hover' }
                          }}
                        >
                          {name}
                        </Box>
                      ))}
                    {allFishNames.filter(n => n.includes(fishSearchTerm)).length === 0 && (
                      <Box sx={{ px: 2, py: 1, fontSize: 14, color: 'text.secondary' }}>
                        ไม่พบปลาที่ค้นหา
                      </Box>
                    )}
                  </Box>
                )}

                {/* Selected fish label */}
                {selectedFish && (
                  <Typography variant="body2" color="primary" fontWeight={600} mb={1}>
                    {selectedFish} — ราคาเฉลี่ยย้อนหลัง 6 เดือน
                  </Typography>
                )}

                {/* Chart area */}
                {fishTrendLoading ? (
                  <Box display="flex" justifyContent="center" alignItems="center" height={220}>
                    <CircularProgress />
                  </Box>
                ) : !selectedFish ? (
                  <Box display="flex" justifyContent="center" alignItems="center" height={220}>
                    <Typography variant="body2" color="text.secondary">
                      ค้นหาและเลือกชนิดปลาเพื่อดูกราฟราคา
                    </Typography>
                  </Box>
                ) : fishTrendData.every(d => d.avgPrice === null) ? (
                  <Alert severity="info">ไม่พบข้อมูลราคาของ {selectedFish} ใน 6 เดือนที่ผ่านมา</Alert>
                ) : (
                  <ResponsiveContainer width="100%" height={220}>
                    <LineChart data={fishTrendData} margin={{ left: 0, right: 16, top: 8, bottom: 4 }}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="month" tick={{ fontSize: 12 }} />
                      <YAxis
                        tick={{ fontSize: 12 }}
                        unit=" ฿"
                        allowDecimals={false}
                        domain={['auto', 'auto']}
                      />
                      <Tooltip
                        formatter={(v, _name, item) => v !== null
                          ? [`${v.toLocaleString()} บาท/กก. (จาก ${(item?.payload?.sampleCount ?? 0).toLocaleString()} รายการ)`, 'ราคาเฉลี่ย']
                          : ['ไม่มีข้อมูล', '']}
                        contentStyle={{ fontSize: 12 }}
                      />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <Line
                        type="monotone"
                        dataKey="avgPrice"
                        name="ราคา (฿/กก.)"
                        stroke="#1976d2"
                        strokeWidth={2}
                        dot={{ r: 4 }}
                        activeDot={{ r: 6 }}
                        connectNulls={false}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>
          </Box>

        </Box>
      </Box>
    </DashboardLayout>
  );
}
