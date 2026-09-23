'use client';

import { useState, useEffect, useMemo } from 'react';
import {
  Typography,
  Card,
  CardContent,
  Box,
  CircularProgress,
  Alert,
  FormControl,
  InputLabel,
  Select,
  MenuItem
} from '@mui/material';
import {
  Water,
  Cloud,
  FormatListNumbered
} from '@mui/icons-material';
import DashboardLayout from '@/components/Layout/DashboardLayout';
import MonthlyGisMap from '@/components/maps/MonthlyGisMap';
import { authFetch } from '@/lib/api-client';
import AnimatedMekongCatchFlow from '@/components/maps/AnimatedMekongCatchFlow';
import { db } from '@/lib/firebase';
import { collection, getDocs, orderBy, query, limit } from 'firebase/firestore';

import {
  orderMekongFlowSpots,
} from '@/lib/maps-analysis';
import { bangkokDateKey } from '@/lib/fishing-analytics';
import { PRIMARY_STUDY_START, PRIMARY_STUDY_END_EXCLUSIVE } from '@/lib/research-period';
import { getRecordDate } from '@/lib/firestore-helpers';

// กรอง waterLevels ให้ตรงกับที่แผนที่ GIS ใช้ (buildGisData) — ตัด simulated/mock
// และจำกัดช่วงปีการศึกษา ไม่งั้นการ์ดสรุปกับแผนที่จะโชว์ค่าคนละชุด
const isRealInStudyPeriod = (r) => {
  if (r.isSimulated === true || /simulated|mock/i.test(String(r.source || ''))) return false;
  const day = bangkokDateKey(getRecordDate(r));
  if (!day) return false;
  return day >= PRIMARY_STUDY_START && day < PRIMARY_STUDY_END_EXCLUSIVE && day <= bangkokDateKey(new Date());
};

export default function SpatialAnalysisPage() {
  const [waterLevels, setWaterLevels] = useState([]);
  const [selectedCatchMonth, setSelectedCatchMonth] = useState('all');
  const [gisData, setGisData] = useState(null);
  const [gisError, setGisError] = useState('');
  const [gisLoading, setGisLoading] = useState(true);
  const [verifiedFilter, setVerifiedFilter] = useState('verified');
  const [speciesFilter, setSpeciesFilter] = useState('all');
  const [gearFilter, setGearFilter] = useState('all');
  const [retry, setRetry] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const loadAll = async () => {
      try {
        // ดึงเผื่อ 60 แถวแล้วกรอง simulated/นอกช่วงออก เพื่อให้เหลือข้อมูลจริงพอ
        // (เดิม limit 30 แล้วไม่กรอง ทำให้การ์ดอาจโชว์แถว simulated/นอกปีการศึกษา
        //  ที่แผนที่ไม่นับ — ตัวเลขบนหน้าเดียวกันจึงขัดกัน)
        const wlSnap = await getDocs(
          query(collection(db, 'waterLevels'), orderBy('date', 'desc'), limit(60))
        );

        // ── Water levels (กรองให้ตรงกับแผนที่ GIS) ─────────────────────────
        const wlData = [];
        wlSnap.forEach(doc => wlData.push({ id: doc.id, ...doc.data() }));
        setWaterLevels(wlData.filter(isRealInStudyPeriod));
      } catch (err) {
        console.error('Error loading analysis data:', err);
      } finally {
        setLoading(false);
      }
    };

    loadAll();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setGisLoading(true); setGisError('');
    const params = new URLSearchParams({ month: selectedCatchMonth, verified: verifiedFilter, species: speciesFilter, gear: gearFilter });
    authFetch(`/api/maps/analysis?${params}`, { signal: controller.signal })
      .then(async response => {
        if (response.status === 401) throw new Error('ยืนยันการเข้าสู่ระบบไม่สำเร็จ กรุณาเข้าสู่ระบบใหม่แล้วลองอีกครั้ง');
        if (response.status === 403) throw new Error('บัญชีนี้ไม่มีสิทธิ์ดูข้อมูล GIS ต้องใช้บัญชีผู้ดูแลระบบหรือนักวิจัย');
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || 'โหลดข้อมูล GIS ไม่สำเร็จ');
        return body;
      })
      .then(body => { if (!controller.signal.aborted) setGisData(body); })
      .catch(error => { if (!controller.signal.aborted) setGisError(error.message || 'โหลดข้อมูล GIS ไม่สำเร็จ'); })
      .finally(() => { if (!controller.signal.aborted) setGisLoading(false); });
    return () => controller.abort();
  }, [selectedCatchMonth, verifiedFilter, speciesFilter, gearFilter, retry]);
  const catchMonthOptions = (gisData?.months || []).map(key => ({ key, label: new Date(`${key}-01T12:00:00+07:00`).toLocaleDateString('th-TH', { month: 'long', year: 'numeric', timeZone: 'Asia/Bangkok' }) }));
  const fishingSpots = useMemo(() => orderMekongFlowSpots((gisData?.fish.features || []).map(f => ({ id: f.id, spotName: f.properties.name, longitude: f.geometry?.coordinates[0], latitude: f.geometry?.coordinates[1] }))), [gisData]);
  const spotSpeciesMap = Object.fromEntries((gisData?.fish.features || []).map(f => [f.id, f.properties.topFish]));
  const selectedCatchPeriodLabel = selectedCatchMonth === 'all'
    ? 'ทุกเดือน'
    : catchMonthOptions.find(option => option.key === selectedCatchMonth)?.label || selectedCatchMonth;

  // Derived summary values
  const latestWL = waterLevels[0];
  const rawLevel = latestWL?.currentLevel ?? latestWL?.waterLevel;
  const latestLevel = rawLevel == null || rawLevel === '' || !Number.isFinite(Number(rawLevel)) ? null : Number(rawLevel);
  const latestRainfall = latestWL?.rainfall == null || latestWL.rainfall === '' ? null : Number(latestWL.rainfall);
  const alertCount = waterLevels.filter(r => {
    const raw = r.currentLevel ?? r.waterLevel;
    const lv = raw == null || raw === '' ? NaN : Number(raw);
    return Number.isFinite(lv);
  }).length;

  if (loading) {
    return (
      <DashboardLayout>
        <Box display="flex" justifyContent="center" alignItems="center" minHeight="400px">
          <CircularProgress />
        </Box>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout>
      <Box sx={{ p: 3 }}>
        <Typography variant="h4" fontWeight={600} gutterBottom>
          วิเคราะห์เชิงพื้นที่
        </Typography>
        <Typography variant="body1" color="text.secondary" mb={3}>
          ภาพรวมระดับน้ำ ปริมาณน้ำฝน และการจับปลาแม่น้ำโขง
        </Typography>

        {/* ── Section 1: Summary Cards ── */}
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: {
              xs: 'minmax(0, 1fr)',
              sm: 'repeat(2, minmax(0, 1fr))',
              lg: 'repeat(3, minmax(0, 1fr))'
            },
            gap: 2,
            mb: 3
          }}
        >
          <Box sx={{ minWidth: 0 }}>
            <Card sx={{ height: '100%' }}>
              <CardContent>
                <Box display="flex" alignItems="center" gap={2}>
                  <Water sx={{ fontSize: 40, color: 'primary.main' }} />
                  <Box>
                    <Typography variant="h4" fontWeight="bold">
                      {latestLevel !== null ? `${latestLevel.toFixed(2)} ม.` : '—'}
                    </Typography>
                    <Typography variant="body2" color="text.secondary">ระดับน้ำล่าสุด</Typography>

                  </Box>
                </Box>
              </CardContent>
            </Card>
          </Box>

          <Box sx={{ minWidth: 0 }}>
            <Card sx={{ height: '100%' }}>
              <CardContent>
                <Box display="flex" alignItems="center" gap={2}>
                  <Cloud sx={{ fontSize: 40, color: 'info.main' }} />
                  <Box>
                    <Typography variant="h4" fontWeight="bold">
                      {Number.isFinite(latestRainfall) ? `${latestRainfall.toFixed(1)} มม.` : 'ไม่มีข้อมูล'}
                    </Typography>
                    <Typography variant="body2" color="text.secondary">ปริมาณน้ำฝนล่าสุด</Typography>
                  </Box>
                </Box>
              </CardContent>
            </Card>
          </Box>

          <Box sx={{ minWidth: 0 }}>
            <Card sx={{ height: '100%' }}>
              <CardContent>
                <Box display="flex" alignItems="center" gap={2}>
                  {/* นับจำนวนแถวข้อมูลที่โหลด ไม่ใช่การเตือนภัย — ใช้ไอคอนกลาง ๆ
                      (เดิมใช้ Warning สีส้ม ชวนเข้าใจผิดว่าเป็น alert ระดับน้ำ) */}
                  <FormatListNumbered sx={{ fontSize: 40, color: 'info.main' }} />
                  <Box>
                    <Typography variant="h4" fontWeight="bold">{alertCount}</Typography>
                    <Typography variant="body2" color="text.secondary">รายการระดับน้ำที่โหลด (สูงสุด 60)</Typography>
                  </Box>
                </Box>
              </CardContent>
            </Card>
          </Box>
        </Box>

        {/* ── Section 1b: Animated catch flow by fishing spot ── */}
        <Card sx={{ mb: 3 }}>
          <CardContent>
            <Box
              display="flex"
              justifyContent="space-between"
              alignItems={{ xs: 'stretch', sm: 'center' }}
              flexDirection={{ xs: 'column', sm: 'row' }}
              gap={1.5}
              flexWrap="wrap"
              mb={2}
            >
              <Box>
                <Typography variant="h6" fontWeight={600}>
                  ปลาที่จับได้มากที่สุดต่อจุด ({fishingSpots.length} จุด)
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  เรียงจากขวาไปซ้าย: บ้านหาดเบี้ยถึงบ้านคกมาด · เลื่อนแนวนอนเพื่อดูทุกจุด
                </Typography>
              </Box>
              <FormControl size="small" sx={{ minWidth: 160 }}><InputLabel>สถานะข้อมูล</InputLabel><Select label="สถานะข้อมูล" value={verifiedFilter} onChange={e => setVerifiedFilter(e.target.value)}><MenuItem value="verified">ยืนยันแล้ว</MenuItem><MenuItem value="all">ทั้งหมด</MenuItem></Select></FormControl>
              <FormControl size="small" sx={{ minWidth: 160, maxWidth: 250 }}><InputLabel>ชนิดปลา</InputLabel><Select label="ชนิดปลา" value={speciesFilter} onChange={e => setSpeciesFilter(e.target.value)}><MenuItem value="all">ทุกชนิด</MenuItem>{(gisData?.species || []).map(s => <MenuItem key={s.id} value={s.id}>{s.name}</MenuItem>)}</Select></FormControl>
              <FormControl size="small" sx={{ minWidth: 180 }}><InputLabel>กลุ่มเครื่องมือ</InputLabel><Select label="กลุ่มเครื่องมือ" value={gearFilter} onChange={e => setGearFilter(e.target.value)}><MenuItem value="all">ทุกเครื่องมือ</MenuItem><MenuItem value="gillnet">มอง/อวนลอย</MenuItem><MenuItem value="other">เครื่องมืออื่น</MenuItem></Select></FormControl>
              <FormControl size="small" sx={{ minWidth: 220 }}>
                <InputLabel>ช่วงเวลา</InputLabel>
                <Select
                  value={selectedCatchMonth}
                  label="ช่วงเวลา"
                  onChange={(event) => setSelectedCatchMonth(event.target.value)}
                >
                  <MenuItem value="all">ทุกเดือน</MenuItem>
                  {catchMonthOptions.map(option => (
                    <MenuItem key={option.key} value={option.key}>{option.label}</MenuItem>
                  ))}
                </Select>
              </FormControl>
            </Box>
            {gisLoading ? <Typography>กำลังโหลดข้อมูลรายเดือน...</Typography> : gisError ? <Alert severity="error">{gisError}</Alert> : <AnimatedMekongCatchFlow
              spots={fishingSpots}
              speciesMap={spotSpeciesMap}
              periodLabel={selectedCatchPeriodLabel}
            />}
          </CardContent>
        </Card>

        <Card sx={{ mb: 3 }}><CardContent>
          <Typography variant="h6" gutterBottom>แผนที่ GIS น้ำ ฝน และการจับปลา — {selectedCatchPeriodLabel}</Typography>
          <MonthlyGisMap data={gisData} loading={gisLoading} error={gisError} onRetry={() => setRetry(value => value + 1)} />
        </CardContent></Card>

      </Box>
    </DashboardLayout>
  );
}
