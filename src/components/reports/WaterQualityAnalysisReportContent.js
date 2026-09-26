'use client';

import { useState, useEffect, useMemo } from 'react';
import {
  Box, Container, Typography, Card, CardContent, CircularProgress, Alert,
  Grid, Chip, Stack, Table, TableBody, TableCell, TableContainer, TableHead,
  TableRow, Paper, Tabs, Tab, Divider,
} from '@mui/material';
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip as ReTooltip, Legend,
  ResponsiveContainer, BarChart, Bar, ReferenceLine, ScatterChart, Scatter,
} from 'recharts';
import { Science, WarningAmber, InfoOutlined, TrendingUp } from '@mui/icons-material';
import { authFetch } from '@/lib/api-client';
import { thaiFormatYearMonth } from '@/lib/date-format';
import {
  ALPHA, correlationLabel, correlationSignificance, formatPValue, holmBonferroni, pearsonPValue,
} from '@/lib/correlation-stats';
import {
  WQI_WEIGHTS, WQI_MIN_WEIGHT_COVERAGE, MRC_STANDARDS, STANDARD_SOURCE, STANDARD_SOURCE_LABEL, standardRangeText,
} from '@/lib/water-quality-helpers';

const WATERBODY_COLORS = { 'แม่น้ำโขง': '#1976d2', 'แม่น้ำเลย': '#f57c00' };
const PARAM_LABELS = {
  temperature: 'อุณหภูมิ (°C)',
  pH: 'pH',
  tss: 'TSS (mg/L)',
  ec: 'EC (µS/cm)',
  dissolvedOxygen: 'DO (mg/L)',
  arsenic: 'As (mg/L)',
};

export default function WaterQualityAnalysisReportContent() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [tab, setTab] = useState(0);

  useEffect(() => {
    setLoading(true);
    authFetch('/api/reports/water-quality-analysis')
      .then(r => r.json())
      .then(json => {
        if (!json.success) throw new Error(json.error || 'API error');
        setData(json);
      })
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  return (
    <Container maxWidth="xl" sx={{ py: 3 }}>
      <Box display="flex" alignItems="center" gap={2} mb={2}>
        <Science sx={{ fontSize: 36, color: 'primary.main' }} />
        <Box>
          <Typography variant="h5" fontWeight="bold">วิเคราะห์คุณภาพน้ำเชิงลึก</Typography>
          <Typography variant="body2" color="text.secondary">
            Project WQI · เกณฑ์ MRC และเกณฑ์คัดกรองของโครงการ · Correlation · Anomaly · เชียงคาน จ.เลย
          </Typography>
        </Box>
      </Box>

      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

      {loading ? (
        <Box display="flex" justifyContent="center" py={8}><CircularProgress /></Box>
      ) : !data ? null : (
        <>
          <OverviewCards data={data} />

          <Alert severity="info" sx={{ mb: 2 }}>
            Project WQI เป็นดัชนีคัดกรองที่ระบบคำนวณขึ้นจากข้อมูล 6 พารามิเตอร์ ไม่ใช่ดัชนี WQI ทางการของ MRC และผล correlation ใช้ข้อมูลการจับรวมทุกจุด จึงใช้เพื่อสำรวจสมมติฐานเท่านั้น
          </Alert>
          {(data.waterQualityAudit?.excludedMalformedRows > 0 || data.waterQualityAudit?.emptyMeasurementRows > 0 || data.fishingQuality?.unmatchedSpecies > 0 || data.fishingQuality?.fractionalCounts > 0) && (
            <Alert severity="warning" sx={{ mb: 2 }}>
              ตรวจสอบคุณภาพข้อมูล: ตัดแถวน้ำที่รูปแบบไม่ถูกต้อง {data.waterQualityAudit?.excludedMalformedRows || 0} แถว · แถวที่ไม่มีค่าตรวจวัดทั้ง 6 พารามิเตอร์ {data.waterQualityAudit?.emptyMeasurementRows || 0} แถว · รายการปลาที่จับคู่ catalog ไม่ได้ {data.fishingQuality?.unmatchedSpecies || 0} · จำนวนปลาเป็นทศนิยม {data.fishingQuality?.fractionalCounts || 0} รายการ
            </Alert>
          )}

          <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ mb: 2 }}>
            <Tab label="Project WQI Timeline" />
            <Tab label="พารามิเตอร์รายเดือน" />
            <Tab label="เทียบเกณฑ์" />
            <Tab label="Correlation กับปลา" />
            <Tab label="Anomaly Detection" />
          </Tabs>

          {tab === 0 && <WqiTimelineTab data={data} />}
          {tab === 1 && <ParametersTab data={data} />}
          {tab === 2 && <ComplianceTab data={data} />}
          {tab === 3 && <CorrelationTab data={data} />}
          {tab === 4 && <AnomalyTab data={data} />}
        </>
      )}

      <Divider sx={{ mt: 4, mb: 2 }} />
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', textAlign: 'center' }}>
        แหล่งข้อมูล: ส่วนอุทกวิทยาที่ 2 เลย (เชียงคาน)
      </Typography>
    </Container>
  );
}

// ─────────────────────────────────────────────────────────
function OverviewCards({ data }) {
  const cards = data.waterbodies.map(wb => {
    const s = data.overallStats[wb];
    const monthlyData = data.monthlySummary[wb] || [];
    const known = monthlyData.filter(m => m.wqi != null);
    // ถ่วงน้ำหนักด้วยจำนวนตัวอย่างของแต่ละเดือน — เดิมเฉลี่ยแบบไม่ถ่วงน้ำหนัก
    // ทำให้เดือนที่วัดครั้งเดียวมีน้ำหนักเท่าเดือนที่วัด 30 ครั้ง
    const totalSamples = known.reduce((sum, m) => sum + (m.wqiSampleCount || 0), 0);
    const avgWqi = totalSamples > 0
      ? known.reduce((sum, m) => sum + m.wqi * (m.wqiSampleCount || 0), 0) / totalSamples
      : null;
    const avgCoverage = known.length
      ? known.reduce((sum, m) => sum + (m.wqiWeightCoverage || 0), 0) / known.length
      : null;
    return {
      wb,
      n: s.n,
      dateRange: s.dateRange,
      avgWqi: avgWqi == null ? null : Math.round(avgWqi * 10) / 10,
      wqiMonths: known.length,
      wqiSamples: totalSamples,
      wqiCoverage: avgCoverage,
      doCount: monthlyData.filter(m => m.dissolvedOxygen != null).length,
      tempCount: monthlyData.filter(m => m.temperature != null).length,
      avgDO: s.avg.dissolvedOxygen,
      avgTemp: s.avg.temperature,
    };
  });

  return (
    <Grid container spacing={2} mb={3}>
      {cards.map(c => (
        <Grid size={{ xs: 12, md: 6 }} key={c.wb}>
          <Card sx={{ borderLeft: `4px solid ${WATERBODY_COLORS[c.wb]}` }}>
            <CardContent>
              <Typography variant="h6" fontWeight="bold" sx={{ color: WATERBODY_COLORS[c.wb] }}>
                {c.wb}
              </Typography>
              <Typography variant="caption" color="text.secondary">
                {c.n} records · {c.dateRange?.start} → {c.dateRange?.end}
              </Typography>
              <Grid container spacing={1} mt={1}>
                <Grid size={{ xs: 4 }}>
                  <Typography variant="caption" color="text.secondary">Project WQI เฉลี่ย</Typography>
                  <Typography variant="h5" fontWeight="bold">{c.avgWqi ?? '-'}</Typography>
                  <Typography variant="caption" color="text.secondary" display="block">
                    จาก {c.wqiSamples} ครั้งวัด ใน {c.wqiMonths} เดือน
                    {c.wqiCoverage != null && ` · ข้อมูลพารามิเตอร์ครบเฉลี่ย ${Math.round(c.wqiCoverage * 100)}%`}
                  </Typography>
                </Grid>
                <Grid size={{ xs: 4 }}>
                  <Typography variant="caption" color="text.secondary">DO เฉลี่ย (mg/L)</Typography>
                  <Typography variant="h5" fontWeight="bold">{c.avgDO?.toFixed(2) || '-'}</Typography>
                  <Typography variant="caption" color="text.secondary" display="block">
                    มีข้อมูล {c.doCount} เดือน
                  </Typography>
                </Grid>
                <Grid size={{ xs: 4 }}>
                  <Typography variant="caption" color="text.secondary">อุณหภูมิเฉลี่ย (°C)</Typography>
                  <Typography variant="h5" fontWeight="bold">{c.avgTemp?.toFixed(1) || '-'}</Typography>
                  <Typography variant="caption" color="text.secondary" display="block">
                    มีข้อมูล {c.tempCount} เดือน
                  </Typography>
                </Grid>
              </Grid>
            </CardContent>
          </Card>
        </Grid>
      ))}
    </Grid>
  );
}

// ─────────────────────────────────────────────────────────
function WqiTimelineTab({ data }) {
  const chartData = useMemo(() => {
    const allMonths = new Set();
    for (const wb of data.waterbodies) {
      (data.monthlySummary[wb] || []).forEach(m => allMonths.add(m.period));
    }
    return Array.from(allMonths).sort().map(ym => {
      const row = { period: thaiFormatYearMonth(ym), ym };
      for (const wb of data.waterbodies) {
        const m = (data.monthlySummary[wb] || []).find(x => x.period === ym);
        row[wb] = m?.wqi ?? null;
      }
      return row;
    });
  }, [data]);

  return (
    <Card>
      <CardContent>
        <Typography variant="subtitle1" fontWeight="bold" gutterBottom>
          Project Water Quality Index รายเดือน
        </Typography>
        <Alert severity="info" icon={<InfoOutlined />} sx={{ mb: 2 }}>
          ดัชนีคัดกรองของโครงการคำนวณจาก DO ({Math.round(WQI_WEIGHTS.dissolvedOxygen * 100)}%), pH ({Math.round(WQI_WEIGHTS.pH * 100)}%),
          TSS ({Math.round(WQI_WEIGHTS.tss * 100)}%), Temperature ({Math.round(WQI_WEIGHTS.temperature * 100)}%),
          EC ({Math.round(WQI_WEIGHTS.ec * 100)}%), As ({Math.round(WQI_WEIGHTS.arsenic * 100)}%){' '}
          — ระดับ: <b>90-100 ดีมาก · 70-89 ดี · 50-69 ปานกลาง · 30-49 แย่ · &lt;30 แย่มาก</b>
          <br />
          คำนวณ WQI ของ<strong>แต่ละครั้งที่วัด</strong>ก่อน แล้วจึงเฉลี่ยรายเดือน (ไม่ใช่เฉลี่ยค่าพารามิเตอร์ก่อนแล้วคำนวณครั้งเดียว
          ซึ่งจะกลบเหตุการณ์คุณภาพน้ำแย่ชั่วคราว)
          <br />
          บันทึกที่มีข้อมูลพารามิเตอร์รวมน้ำหนักไม่ถึง {Math.round(WQI_MIN_WEIGHT_COVERAGE * 100)}% จะไม่คำนวณ WQI
          เพื่อไม่ให้ค่าที่มาจากพารามิเตอร์ตัวเดียวถูกนำมาเทียบกับค่าที่มาจากครบทั้ง 6 ตัว ·
          เดือนที่ไม่มีข้อมูลจะเว้นช่องว่าง ไม่ลากเส้นเชื่อม
          <br />
          ดัชนีนี้<strong>ไม่ใช่ดัชนี WQI ทางการของ MRC หรือของกรมควบคุมมลพิษ</strong> แต่เป็นเครื่องมือคัดกรองที่โครงการกำหนดน้ำหนักขึ้นเอง
          จึงใช้เปรียบเทียบภายในชุดข้อมูลนี้เท่านั้น ห้ามนำไปอ้างอิงข้ามงานวิจัย
          <br />
          <strong>ดัชนีนี้ไม่รวมแบคทีเรีย (ฟีคัลโคลิฟอร์ม FCB / โคลิฟอร์มทั้งหมด TCB)</strong> ซึ่งเป็นตัวชี้วัดการปนเปื้อนเชื้อโรคที่สำคัญ
          ระดับที่แสดงจึงอาจ<strong>ดีกว่าคุณภาพน้ำจริง</strong> — ในบางรอบเก็บตัวอย่าง FCB/TCB เกินเกณฑ์แหล่งน้ำผิวดินประเภทที่ 2
          ทำให้การประเมินของหน่วยงานต้นทาง (ส่วนอุทกวิทยาที่ 2 เลย) ต่ำกว่าค่าที่ดัชนีนี้คำนวณได้ ควรอ่านประกอบกับรายงานผลวิเคราะห์ฉบับเต็ม
        </Alert>
        <ResponsiveContainer width="100%" height={400}>
          <LineChart data={chartData}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis dataKey="period" tick={{ fontSize: 11 }} />
            <YAxis domain={[0, 100]} tick={{ fontSize: 12 }} />
            <ReTooltip />
            <Legend />
            <ReferenceLine y={90} stroke="#2e7d32" strokeDasharray="3 3" label={{ value: 'ดีมาก', position: 'right', fontSize: 10 }} />
            <ReferenceLine y={70} stroke="#66bb6a" strokeDasharray="3 3" label={{ value: 'ดี', position: 'right', fontSize: 10 }} />
            <ReferenceLine y={50} stroke="#fbc02d" strokeDasharray="3 3" label={{ value: 'ปานกลาง', position: 'right', fontSize: 10 }} />
            {data.waterbodies.map(wb => (
              <Line key={wb} type="monotone" dataKey={wb} stroke={WATERBODY_COLORS[wb]} strokeWidth={2} connectNulls={false} dot={{ r: 3 }} />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </CardContent>
    </Card>
  );
}

// ─────────────────────────────────────────────────────────
function ParametersTab({ data }) {
  const params = ['temperature', 'dissolvedOxygen', 'pH', 'tss', 'ec', 'arsenic'];

  return (
    <Stack spacing={2}>
      {params.map(p => {
        const chartData = (() => {
          const allMonths = new Set();
          for (const wb of data.waterbodies) {
            (data.monthlySummary[wb] || []).forEach(m => allMonths.add(m.period));
          }
          return Array.from(allMonths).sort().map(ym => {
            const row = { period: thaiFormatYearMonth(ym) };
            for (const wb of data.waterbodies) {
              const m = (data.monthlySummary[wb] || []).find(x => x.period === ym);
              row[wb] = m?.[p] != null ? Math.round(m[p] * 1000) / 1000 : null;
            }
            return row;
          });
        })();

        const std = data.standards[p];
        return (
          <Card key={p}>
            <CardContent>
              <Box display="flex" justifyContent="space-between" alignItems="center" mb={1}>
                <Typography variant="subtitle1" fontWeight="bold">{PARAM_LABELS[p]}</Typography>
                {std && (
                  <Chip size="small" label={
                    `${std.source === 'MRC aquatic life' ? 'MRC aquatic life' : 'เกณฑ์คัดกรองโครงการ'}: ${std.min != null ? `${std.exclusiveMin ? '>' : '≥'}${std.min}` : ''}${std.min != null && std.max != null ? ' และ ' : ''}${std.max != null ? `≤${std.max}` : ''} ${std.unit}`
                  } />
                )}
              </Box>
              <ResponsiveContainer width="100%" height={220}>
                <LineChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="period" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <ReTooltip />
                  <Legend />
                  {std?.min != null && <ReferenceLine y={std.min} stroke="#c62828" strokeDasharray="3 3" />}
                  {std?.max != null && <ReferenceLine y={std.max} stroke="#c62828" strokeDasharray="3 3" />}
                  {data.waterbodies.map(wb => (
                    <Line key={wb} type="monotone" dataKey={wb} stroke={WATERBODY_COLORS[wb]} strokeWidth={2} connectNulls={false} dot={{ r: 2 }} />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>
        );
      })}
    </Stack>
  );
}

// ─────────────────────────────────────────────────────────
function ComplianceTab({ data }) {
  return (
    <Stack spacing={2}>
      {data.waterbodies.map(wb => {
        const rows = Object.entries(data.compliance[wb]).map(([p, c]) => ({
          param: p,
          label: PARAM_LABELS[p],
          ...c,
          validTotal: c.total - c.unknown,
          passRate: c.total - c.unknown > 0 ? Math.round((c.pass / (c.total - c.unknown)) * 100) : null,
        }));
        return (
          <Card key={wb}>
            <CardContent>
              <Typography variant="subtitle1" fontWeight="bold" sx={{ color: WATERBODY_COLORS[wb] }} gutterBottom>
                {wb}
              </Typography>
              <TableContainer component={Paper} variant="outlined">
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>พารามิเตอร์</TableCell>
                      <TableCell align="center">ผ่าน</TableCell>
                      <TableCell align="center">เตือน</TableCell>
                      <TableCell align="center">วิกฤต</TableCell>
                      <TableCell align="center">ไม่ได้วัด</TableCell>
                      <TableCell align="center">% ผ่านเกณฑ์</TableCell>
                      <TableCell>เกณฑ์ที่ใช้ · ที่มา</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {rows.map(r => (
                      <TableRow key={r.param}>
                        <TableCell>{r.label}</TableCell>
                        <TableCell align="center" sx={{ color: '#2e7d32' }}>{r.pass}</TableCell>
                        <TableCell align="center" sx={{ color: '#ef6c00' }}>{r.warning}</TableCell>
                        <TableCell align="center" sx={{ color: '#c62828' }}>{r.critical}</TableCell>
                        <TableCell align="center">{r.unknown}</TableCell>
                        <TableCell align="center">
                          <Chip
                            size="small"
                            label={r.passRate == null ? '—' : `${r.passRate}% (${r.pass}/${r.validTotal})`}
                            sx={{
                              bgcolor: r.passRate == null ? '#eeeeee' : r.passRate >= 90 ? '#c8e6c9' : r.passRate >= 70 ? '#fff9c4' : '#ffcdd2',
                              fontWeight: 'bold',
                            }}
                          />
                        </TableCell>
                        <TableCell>
                          <Typography variant="caption" display="block">{standardRangeText(r.param)}</Typography>
                          <Typography variant="caption" color={MRC_STANDARDS[r.param]?.source === STANDARD_SOURCE.MRC ? 'primary.main' : 'text.secondary'}>
                            {STANDARD_SOURCE_LABEL[MRC_STANDARDS[r.param]?.source] ?? 'ไม่ระบุที่มา'}
                          </Typography>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
                &quot;ไม่ได้วัด&quot; คือบันทึกของแหล่งน้ำนี้ที่ไม่ได้วัดพารามิเตอร์นั้น ·
                % ผ่านเกณฑ์คิดจากเฉพาะบันทึกที่วัดจริง (แสดงเป็นเศษส่วนในวงเล็บ) ไม่ใช่จากบันทึกทั้งหมด {data.overallStats[wb]?.n ?? '-'} รายการ
                <br />
                เกณฑ์ที่ระบุว่า &quot;เกณฑ์ MRC&quot; อ้างอิงเกณฑ์คุณภาพน้ำสำหรับสิ่งมีชีวิตในน้ำของคณะกรรมาธิการแม่น้ำโขง ·
                เกณฑ์ที่ระบุว่าเป็นของโครงการเป็นค่าเฝ้าระวังที่กำหนดขึ้นเองเพื่อคัดกรองข้อมูล <strong>ไม่ใช่มาตรฐานของ MRC</strong>
                จึงห้ามรายงานว่าเป็นการ &quot;เกินมาตรฐาน MRC&quot;
              </Typography>
            </CardContent>
          </Card>
        );
      })}
    </Stack>
  );
}

// ─────────────────────────────────────────────────────────
function CorrelationTab({ data }) {
  const corr = data.correlations;
  const params = ['temperature', 'pH', 'dissolvedOxygen', 'tss', 'ec', 'arsenic'];

  // ทุกพารามิเตอร์ถูกทดสอบกับตัวชี้วัดปลา 2 ตัวในหน้าจอเดียว = 12 การทดสอบ
  // จึงต้องปรับค่า p ด้วย Holm–Bonferroni ก่อนจะเรียกอะไรว่า "มีนัยสำคัญ"
  const rows = useMemo(() => {
    const raw = [];
    for (const p of params) {
      raw.push({ param: p, target: 'fishCount', r: corr.vsFishCount?.[p] ?? null, n: corr.nByParameter?.[p] ?? null });
      raw.push({ param: p, target: 'speciesRichness', r: corr.vsSpeciesRichness?.[p] ?? null, n: corr.nByParameter?.[p] ?? null });
    }
    const adjusted = holmBonferroni(raw.map(item => pearsonPValue(item.r, item.n)));
    return raw.map((item, i) => {
      const sig = correlationSignificance(item.r, item.n);
      const pAdj = adjusted[i];
      return {
        ...item,
        p: sig?.p ?? null,
        df: sig?.df ?? null,
        pAdjusted: pAdj,
        significantAdjusted: pAdj !== null && pAdj < ALPHA,
      };
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [corr]);

  const rowFor = (param, target) => rows.find(r => r.param === param && r.target === target);

  const chartData = params.map(p => ({
    param: PARAM_LABELS[p],
    fishCount: rowFor(p, 'fishCount')?.r ?? null,
    speciesRichness: rowFor(p, 'speciesRichness')?.r ?? null,
  }));

  // ติดป้ายความแรงเฉพาะค่าที่ผ่านนัยสำคัญหลังปรับแล้วเท่านั้น
  const interpret = (row) => {
    if (!row || row.r == null) return { label: 'ไม่มีข้อมูล', color: '#9e9e9e' };
    if (row.p === null) return { label: 'ข้อมูลไม่พอทดสอบ', color: '#9e9e9e' };
    if (!row.significantAdjusted) return { label: 'ยังไม่มีนัยสำคัญ', color: '#9e9e9e' };
    return correlationLabel(row.r, row.n);
  };

  const anySignificant = rows.some(r => r.significantAdjusted);

  return (
    <Stack spacing={2}>
      <Alert severity="info">
        Pearson correlation coefficient (r) — {corr.note} · แสดง n, p และ p ที่ปรับแล้วของทุกพารามิเตอร์ในตาราง
        <br />ตัวชี้วัดปลาเป็น<strong>ยอดดิบ</strong> ไม่ได้ปรับด้วยความพยายามในการจับ (โครงการไม่คำนวณดัชนีต่อหน่วยความพยายาม
        เพราะข้อมูลความยาวมองและจำนวนเที่ยวต่อวันไม่ครบพอจะใช้เป็นตัวหาร)
        <br />หน้านี้ทดสอบ {rows.length} คู่พร้อมกัน จึงปรับค่า p ด้วยวิธี Holm–Bonferroni ก่อนตัดสินนัยสำคัญที่ α = {ALPHA}
        {!anySignificant && ' — ขณะนี้ยังไม่มีคู่ใดผ่านนัยสำคัญหลังปรับ'}
      </Alert>

      <Card>
        <CardContent>
          <Typography variant="subtitle1" fontWeight="bold" gutterBottom>
            ค่า correlation กับปลา (แม่น้ำโขง)
          </Typography>
          <ResponsiveContainer width="100%" height={300}>
            <BarChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="param" tick={{ fontSize: 11 }} />
              <YAxis domain={[-1, 1]} tick={{ fontSize: 12 }} />
              <ReTooltip formatter={(v) => v?.toFixed(3)} />
              <Legend />
              <ReferenceLine y={0} stroke="#000" />
              <Bar dataKey="fishCount" name="vs จำนวนปลา (ยอดดิบ)" fill="#1976d2" />
              <Bar dataKey="speciesRichness" name="vs Species Richness" fill="#f57c00" />
            </BarChart>
          </ResponsiveContainer>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
            ความสูงของแท่งคือขนาดของ r เท่านั้น ยังไม่ได้บอกว่ามีนัยสำคัญหรือไม่ — ต้องอ่านคู่กับคอลัมน์ n และ p ในตารางด้านล่าง
          </Typography>
        </CardContent>
      </Card>

      <Card>
        <CardContent>
          <Typography variant="subtitle1" fontWeight="bold" gutterBottom>ตารางสรุป</Typography>
          <TableContainer component={Paper} variant="outlined">
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>พารามิเตอร์</TableCell>
                  <TableCell align="right">r (vs จำนวนปลา)</TableCell>
                  <TableCell align="right">p (ปรับแล้ว)</TableCell>
                  <TableCell>ระดับ</TableCell>
                  <TableCell align="right">r (vs Species Richness)</TableCell>
                  <TableCell align="right">p (ปรับแล้ว)</TableCell>
                  <TableCell>ระดับ</TableCell>
                  <TableCell align="right">n (เดือน)</TableCell>
                  <TableCell align="right">df</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {params.map(p => {
                  const rowCount = rowFor(p, 'fishCount');
                  const rowSpecies = rowFor(p, 'speciesRichness');
                  const i1 = interpret(rowCount);
                  const i2 = interpret(rowSpecies);
                  return (
                    <TableRow key={p}>
                      <TableCell>{PARAM_LABELS[p]}</TableCell>
                      <TableCell align="right">{rowCount?.r?.toFixed(3) ?? '-'}</TableCell>
                      <TableCell align="right">{formatPValue(rowCount?.pAdjusted)}</TableCell>
                      <TableCell><Chip size="small" label={i1.label} sx={{ bgcolor: i1.color + '20', color: i1.color, fontWeight: 'bold' }} /></TableCell>
                      <TableCell align="right">{rowSpecies?.r?.toFixed(3) ?? '-'}</TableCell>
                      <TableCell align="right">{formatPValue(rowSpecies?.pAdjusted)}</TableCell>
                      <TableCell><Chip size="small" label={i2.label} sx={{ bgcolor: i2.color + '20', color: i2.color, fontWeight: 'bold' }} /></TableCell>
                      <TableCell align="right">{rowCount?.n ?? '-'}</TableCell>
                      <TableCell align="right">{rowCount?.df ?? '-'}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableContainer>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
            n คือจำนวนเดือนที่มีทั้งค่าคุณภาพน้ำและข้อมูลการจับปลา (ต้องมีอย่างน้อย 3 เดือนจึงคำนวณ r ได้) ·
            df = n − 2 · p ที่แสดงเป็นค่าหลังปรับ Holm–Bonferroni แล้ว ·
            r ที่ยังไม่มีนัยสำคัญไม่ควรนำไปตีความว่ามีความสัมพันธ์ ไม่ว่าค่าจะสูงเพียงใด ·
            ความสัมพันธ์เชิงสถิติไม่ใช่ความสัมพันธ์เชิงเหตุและผล
          </Typography>
        </CardContent>
      </Card>
    </Stack>
  );
}

// ─────────────────────────────────────────────────────────
function AnomalyTab({ data }) {
  return (
    <Stack spacing={2}>
      <Alert severity="warning" icon={<WarningAmber />}>
        Anomaly Detection ด้วย Z-score threshold = 2.5 — ค่าเบี่ยงเบนเกิน 2.5 SD ถือเป็น outlier
      </Alert>
      {data.waterbodies.map(wb => {
        const wbAnomalies = data.anomalies[wb];
        const allAnomalies = [];
        for (const [p, arr] of Object.entries(wbAnomalies)) {
          arr.forEach(a => allAnomalies.push({ ...a, param: p, paramLabel: PARAM_LABELS[p] }));
        }
        allAnomalies.sort((a, b) => new Date(b.fullDate) - new Date(a.fullDate));

        return (
          <Card key={wb}>
            <CardContent>
              <Typography variant="subtitle1" fontWeight="bold" sx={{ color: WATERBODY_COLORS[wb] }} gutterBottom>
                {wb} — พบ {allAnomalies.length} anomaly
              </Typography>
              {allAnomalies.length === 0 ? (
                <Alert severity="success">ไม่พบค่าผิดปกติ</Alert>
              ) : (
                <TableContainer component={Paper} variant="outlined">
                  <Table size="small">
                    <TableHead>
                      <TableRow>
                        <TableCell>วันที่</TableCell>
                        <TableCell>พารามิเตอร์</TableCell>
                        <TableCell align="right">ค่าที่วัดได้</TableCell>
                        <TableCell align="right">Z-score</TableCell>
                        <TableCell>ระดับ</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {allAnomalies.map((a, i) => {
                        const absZ = Math.abs(a.zscore);
                        const level = absZ > 4 ? { label: 'วิกฤต', color: '#c62828' } :
                                       absZ > 3 ? { label: 'สูงมาก', color: '#ef6c00' } :
                                                  { label: 'ผิดปกติ', color: '#fbc02d' };
                        return (
                          <TableRow key={i}>
                            <TableCell>{a.fullDate}</TableCell>
                            <TableCell>{a.paramLabel}</TableCell>
                            <TableCell align="right">{a.value?.toFixed(3)}</TableCell>
                            <TableCell align="right">{a.zscore > 0 ? '+' : ''}{a.zscore}</TableCell>
                            <TableCell>
                              <Chip size="small" label={level.label} sx={{ bgcolor: level.color + '20', color: level.color, fontWeight: 'bold' }} />
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </TableContainer>
              )}
            </CardContent>
          </Card>
        );
      })}
    </Stack>
  );
}
