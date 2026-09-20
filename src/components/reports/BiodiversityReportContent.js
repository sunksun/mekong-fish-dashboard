'use client';

import { useState, useEffect } from 'react';
import {
  Box, Container, Typography, Card, CardContent, Grid, CircularProgress,
  Alert, ToggleButtonGroup, ToggleButton, Select, MenuItem, FormControl,
  InputLabel, Tooltip, Chip, Table, TableBody, TableCell, TableContainer,
  TableHead, TableRow, Paper
} from '@mui/material';
import {
  LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid,
  Tooltip as ReTooltip, Legend, ResponsiveContainer
} from 'recharts';
import { Science, InfoOutlined } from '@mui/icons-material';
import { authFetch } from '@/lib/api-client';
import { bangkokMonthKey } from '@/lib/research-report-helpers';
import { toThaiYear, thaiFormatYearMonth } from '@/lib/date-format';
import { PRIMARY_STUDY_YEAR } from '@/lib/research-period';

const CURRENT_YEAR = PRIMARY_STUDY_YEAR;
const YEAR_OPTIONS = [PRIMARY_STUDY_YEAR];
const BIODIVERSITY_METRICS = {
  abundance: { label: 'อิงจำนวนตัว', unit: 'ตัว', valueLabel: 'จำนวน' },
  biomass: { label: 'อิงน้ำหนัก', unit: 'กก.', valueLabel: 'น้ำหนัก' },
  occurrence: { label: 'อิงความถี่การพบต่อบันทึก', unit: 'บันทึก', valueLabel: 'จำนวนบันทึกที่พบ' },
};

const metricInfo = {
  H: {
    label: "Shannon-Wiener (H′) [nats]",
    color: '#1976d2',
    desc: "H′ = −Σ p·ln p คำนวณด้วยลอการิทึมฐานธรรมชาติ (ln) หน่วยจึงเป็น nats — เทียบกับงานที่ใช้ log₂ (bits) หรือ log₁₀ โดยตรงไม่ได้ ต้องแปลงฐานก่อน",
  },
  D: {
    label: "Simpson's (1−D)",
    color: '#388e3c',
    desc: "ค่า 0–1 ยิ่งสูงยิ่งกระจายระหว่างชนิดมาก · สูตรที่ใช้จริงแสดงไว้ใต้การ์ดและในหมายเหตุของรายงาน",
  },
  S: {
    label: "Species Richness (S)",
    color: '#f57c00',
    desc: "จำนวนชนิดที่พบดิบ ๆ ยังไม่ได้ทำ rarefaction — ค่านี้ขึ้นกับจำนวนบันทึกในช่วงนั้นโดยตรง ช่วงที่ออกเก็บข้อมูลมากกว่าย่อมพบชนิดมากกว่าเสมอ จึงต้องอ่านคู่กับจำนวนบันทึก",
  },
};

function StatCard({ label, value, unit, color, desc }) {
  return (
    <Card sx={{ height: '100%', borderTop: `4px solid ${color}` }}>
      <CardContent>
        <Box display="flex" justifyContent="space-between" alignItems="flex-start">
          <Typography variant="caption" color="text.secondary">{label}</Typography>
          <Tooltip title={desc} arrow>
            <InfoOutlined fontSize="small" sx={{ color: 'text.disabled', cursor: 'help' }} />
          </Tooltip>
        </Box>
        <Typography variant="h4" fontWeight="bold" sx={{ color, mt: 1 }}>
          {value ?? '—'}
        </Typography>
        {unit && <Typography variant="caption" color="text.secondary">{unit}</Typography>}
      </CardContent>
    </Card>
  );
}

export default function BiodiversityReportContent() {
  const [mode, setMode] = useState('monthly');
  const [year, setYear] = useState(String(CURRENT_YEAR));
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [quality, setQuality] = useState(null);
  const [metric, setMetric] = useState('abundance');

  useEffect(() => {
    setLoading(true);
    setError(null);
    authFetch(`/api/reports/biodiversity?mode=${mode}&year=${year}&metric=${metric}`)
      .then(r => r.json())
      .then(res => {
        if (res.success) {
          // แปลง period เป็นรูปแบบไทย เช่น "2026-06" → "มิ.ย. 2569", "2026" → "2569"
          const transformed = res.data.map(row => ({
            ...row,
            rawPeriod: row.period,
            period: row.period.includes('-')
              ? thaiFormatYearMonth(row.period)
              : String(toThaiYear(row.period)),
          }));
          setData(transformed);
          setQuality(res.quality || null);
        } else setError(res.error);
      })
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
  }, [metric, mode, year]);

  // Latest period summary
  const latest = data[data.length - 1];
  const prev = data[data.length - 2];
  const latestIsPartial = mode === 'monthly' && latest?.rawPeriod === bangkokMonthKey(new Date());

  const delta = (key) => {
    if (!latest || !prev || latestIsPartial) return null;
    const d = latest[key] - prev[key];
    // S เป็นจำนวนชนิด (จำนวนเต็ม) การพิมพ์ "+2.000" ทำให้ดูเหมือนค่าต่อเนื่อง
    const text = key === 'S' ? String(d) : d.toFixed(3);
    return d > 0 ? `+${text}` : text;
  };

  return (
    <Container maxWidth="xl" sx={{ py: 3 }}>
      {/* Header */}
      <Box display="flex" alignItems="center" gap={2} mb={3}>
        <Science sx={{ fontSize: 36, color: 'primary.main' }} />
        <Box>
          <Typography variant="h5" fontWeight="bold">ดัชนีความหลากหลายทางชีวภาพ</Typography>
          <Typography variant="body2" color="text.secondary">
            Shannon-Wiener (H&apos;), Simpson&apos;s (1-D), Species Richness (S) — เลือกฐานคำนวณจากจำนวน น้ำหนัก หรือความถี่การพบ
          </Typography>
        </Box>
      </Box>

      {/* Controls */}
      <Box display="flex" gap={2} mb={3} flexWrap="wrap" alignItems="center">
        <ToggleButtonGroup
          value={mode}
          exclusive
          onChange={(_, v) => v && setMode(v)}
          size="small"
        >
          <ToggleButton value="monthly">รายเดือน</ToggleButton>
          <ToggleButton value="yearly">รายปี</ToggleButton>
        </ToggleButtonGroup>

        {mode === 'monthly' && (
          <FormControl size="small" sx={{ minWidth: 120 }}>
            <InputLabel>ปี</InputLabel>
            <Select value={year} label="ปี" onChange={e => setYear(e.target.value)}>
              {YEAR_OPTIONS.map(y => (
                <MenuItem key={y} value={String(y)}>{toThaiYear(y)}</MenuItem>
              ))}
            </Select>
          </FormControl>
        )}

        <FormControl size="small" sx={{ minWidth: 230 }}>
          <InputLabel>ฐานคำนวณดัชนี</InputLabel>
          <Select value={metric} label="ฐานคำนวณดัชนี" onChange={e => setMetric(e.target.value)}>
            {Object.entries(BIODIVERSITY_METRICS).map(([key, item]) => <MenuItem key={key} value={key}>{item.label}</MenuItem>)}
          </Select>
        </FormControl>

        {latest && (
          <Chip
            label={`ข้อมูลล่าสุด: ${latest.period} | ${latest.totalIndividuals.toLocaleString('th-TH', { maximumFractionDigits: 2 })} ${BIODIVERSITY_METRICS[metric].unit}`}
            color="primary"
            variant="outlined"
            size="small"
          />
        )}
      </Box>

      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
      {mode === 'monthly' && quality?.coverage?.currentMonthPartial && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          เดือนปัจจุบันยังเก็บข้อมูลไม่ครบ จึงไม่ควรเปรียบเทียบค่าล่าสุดกับเดือนเต็มโดยตรง
          {' · '}พบข้อมูล {quality.coverage.observedMonths} เดือน จาก {quality.coverage.studyYearMonths || quality.coverage.expectedMonths} เดือนของปี {quality.coverage.studyYear ? toThaiYear(quality.coverage.studyYear) : ''} ที่ผ่านมาแล้ว
          {quality.coverage.studyYearMissingMonths?.length > 0 && ` (ขาด ${quality.coverage.studyYearMissingMonths.length} เดือน)`}
        </Alert>
      )}
      {quality && (quality.unverified > 0 || quality.invalidDate > 0 || quality.unmatchedSpecies > 0 || quality.fractionalCounts > 0) && (
        <Alert severity="info" sx={{ mb: 2 }}>
          ใช้เฉพาะรายการยืนยันแล้ว · ไม่รวมยังไม่ยืนยัน {quality.unverified} รายการ · วันที่ไม่สมบูรณ์ {quality.invalidDate} รายการ · รายการปลาที่จับคู่ catalog ไม่ได้ {quality.unmatchedSpecies} · จำนวนปลาเป็นทศนิยม {quality.fractionalCounts} รายการ
        </Alert>
      )}
      <Alert severity="info" sx={{ mb: 2 }}>
        ดัชนีชุดนี้คำนวณแบบ<strong>{BIODIVERSITY_METRICS[metric].label}</strong>
        {metric === 'occurrence' ? ' โดยนับแต่ละชนิดไม่เกิน 1 ครั้งต่อบันทึก ซึ่งเป็นความถี่ต่อบันทึก ไม่ใช่ต่อเที่ยวจับปลา' : ''}
        {metric === 'biomass' && quality?.missingWeightEntries ? ` และไม่รวมรายการปลาที่ไม่มีน้ำหนัก ${quality.missingWeightEntries} รายการ` : ''}
        {' '}ควรเปรียบเทียบช่วงเวลาที่มีวิธีเก็บและเครื่องมือใกล้เคียงกัน
        <br />
        <strong>สูตร Simpson ที่ใช้:</strong> {quality?.simpsonFormLabel ?? 'ไม่ระบุ'} — ใช้สูตรเดียวตลอดทั้งชุดข้อมูลนี้ ค่าทุกช่วงเวลาจึงเทียบกันได้
        <br />
        <strong>ข้อจำกัดของการเทียบข้ามฐานคำนวณ:</strong> H′ และ 1−D ที่คำนวณจากจำนวนตัว น้ำหนัก และความถี่การพบ เป็นดัชนีคนละตัว
        ไม่ใช่ค่าเดียวกันที่มองต่างมุม — H′ แบบคลาสสิกนิยามบนจำนวนตัว ส่วน H′ บนน้ำหนักเป็นดัชนีความสม่ำเสมอของมวลชีวภาพ
        จึง<strong>ห้ามนำค่าจากฐานคำนวณต่างกันมาเทียบกันหรือรายงานรวมกัน</strong> ให้เลือกฐานเดียวแล้วใช้ตลอดทั้งการวิเคราะห์
        <br />
        <strong>การคัดกรองที่มีผลต่อทุกตัวเลขในหน้านี้:</strong> ใช้เฉพาะบันทึกที่ยืนยันแล้วและอยู่ในปีการศึกษา ·
        ตัดกุ้งทุกชนิดและรายการที่ไม่ระบุชนิด (&quot;ไม่ทราบชื่อปลา&quot;/&quot;ไม่ระบุ&quot;) ออก ·
        ตัดรายการปลาที่ไม่ได้บันทึกจำนวน{quality?.invalidCounts ? ` ${quality.invalidCounts} รายการ` : ''} ·
        การนับชนิดใช้ชื่อที่จับคู่กับ catalog แล้ว ไม่ใช่การจำแนกทางอนุกรมวิธาน
      </Alert>

      {loading ? (
        <Box display="flex" justifyContent="center" py={8}>
          <CircularProgress />
        </Box>
      ) : data.length === 0 ? (
        <Alert severity="info">ไม่พบข้อมูลในช่วงที่เลือก</Alert>
      ) : (
        <>
          {/* Summary Cards */}
          <Grid container spacing={2} mb={3}>
            {Object.entries(metricInfo).map(([key, info]) => (
              <Grid size={{ xs: 12, sm: 4 }} key={key}>
                <StatCard
                  label={info.label}
                  value={latest?.[key]}
                  unit={delta(key) ? `เทียบช่วงก่อน: ${delta(key)}` : undefined}
                  color={info.color}
                  desc={info.desc}
                />
              </Grid>
            ))}
          </Grid>

          {/* H' and D Line Chart */}
          <Card sx={{ mb: 3 }}>
            <CardContent>
              <Typography variant="subtitle1" fontWeight="bold" mb={2}>
                แนวโน้มดัชนี H&apos; และ 1-D
              </Typography>
              <ResponsiveContainer width="100%" height={300}>
                <LineChart data={data} margin={{ top: 5, right: 20, left: 0, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="period" tick={{ fontSize: 12 }} />
                  <YAxis domain={[0, 'auto']} tick={{ fontSize: 12 }} />
                  <ReTooltip />
                  <Legend />
                  <Line
                    type="monotone"
                    dataKey="H"
                    name="H' (Shannon)"
                    stroke={metricInfo.H.color}
                    strokeWidth={2}
                    dot={{ r: 4 }}
                    activeDot={{ r: 6 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="D"
                    name="1-D (Simpson)"
                    stroke={metricInfo.D.color}
                    strokeWidth={2}
                    dot={{ r: 4 }}
                    activeDot={{ r: 6 }}
                  />
                </LineChart>
              </ResponsiveContainer>

              {/* คำบรรยายใต้กราฟ */}
              <Box sx={{ mt: 2, p: 2, bgcolor: '#f5f7fa', borderRadius: 1, borderLeft: `4px solid ${metricInfo.H.color}` }}>
                <Typography variant="body2" color="text.secondary" sx={{ lineHeight: 1.8 }}>
                  <strong>การอ่านกราฟ:</strong> เส้นกราฟแสดงการเปลี่ยนแปลงของดัชนีความหลากหลาย 2 ตัวตามช่วงเวลา
                  ค่าที่เปลี่ยนไปสะท้อนองค์ประกอบของปลาที่บันทึกว่าจับได้ในแต่ละช่วง
                  <br />
                  <Box component="span" sx={{ color: metricInfo.H.color, fontWeight: 'bold' }}>● H&apos; (Shannon-Wiener):</Box>{' '}
                  คำนึงทั้งจำนวนชนิดและความสม่ำเสมอของการกระจาย — ค่ายิ่งสูง = ความหลากหลายสูง
                  ค่า H&apos; ต้องตีความเทียบกับพื้นที่ วิธีเก็บ และความพยายามจับเดียวกัน (ค่าล่าสุด: <strong>{latest?.H ?? '-'}</strong>)
                  <br />
                  <Box component="span" sx={{ color: metricInfo.D.color, fontWeight: 'bold' }}>● 1-D (Simpson):</Box>{' '}
                  ดัชนีจากสัดส่วนของชนิดตามฐานคำนวณที่เลือก (0–1) — ใกล้ 1 = กระจายระหว่างชนิดมาก ใกล้ 0 = กระจุกในชนิดเดียว
                  (ค่าล่าสุด: <strong>{latest?.D ?? '-'}</strong>)
                  {data.length >= 2 && (
                    <>
                      <br />
                      <strong>การเปลี่ยนแปลงล่าสุด:</strong>{' '}
                      {latestIsPartial
                        ? `ยังเทียบไม่ได้ — ${latest.period} เป็นเดือนที่เก็บข้อมูลไม่ครบ การเทียบกับเดือนเต็มจะทำให้ H′ ดูลดลงโดยไม่ได้สะท้อนความหลากหลายจริง`
                        : (() => {
                            const dH = latest.H - prev.H;
                            const sign = dH > 0 ? '+' : '';
                            // รายงานเฉพาะขนาดของการเปลี่ยนแปลง ไม่สรุปสาเหตุ
                            // เพราะ H′ ที่ต่างกันระหว่างสองเดือนอาจเกิดจากจำนวนบันทึก
                            // เครื่องมือ หรือฤดูกาล ไม่ใช่ความหลากหลายของระบบนิเวศ
                            // และยังไม่มีการประมาณความแปรปรวนของ H′ จึงทดสอบนัยสำคัญไม่ได้
                            return `H′ เปลี่ยนจาก ${prev.H} (${prev.period}, ${prev.records ?? '-'} บันทึก) เป็น ${latest.H} (${latest.period}, ${latest.records ?? '-'} บันทึก) = ${sign}${dH.toFixed(3)} nats — เป็นการเปลี่ยนแปลงของค่าที่วัดได้จากบันทึก ยังสรุปไม่ได้ว่าความหลากหลายของระบบนิเวศเปลี่ยนไป เพราะจำนวนบันทึก เครื่องมือ และฤดูกาลของสองช่วงไม่เท่ากัน และยังไม่ได้ทดสอบนัยสำคัญ`;
                          })()}
                    </>
                  )}
                </Typography>
              </Box>
            </CardContent>
          </Card>

          {/* Species Richness Bar Chart */}
          <Card sx={{ mb: 3 }}>
            <CardContent>
              <Typography variant="subtitle1" fontWeight="bold" mb={2}>
                จำนวนชนิดที่พบ (S) และ{BIODIVERSITY_METRICS[metric].valueLabel}
              </Typography>
              <ResponsiveContainer width="100%" height={280}>
                <BarChart data={data} margin={{ top: 5, right: 20, left: 0, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="period" tick={{ fontSize: 12 }} />
                  <YAxis yAxisId="left" tick={{ fontSize: 12 }} />
                  <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 12 }} />
                  <ReTooltip />
                  <Legend />
                  <Bar yAxisId="left" dataKey="S" name="จำนวนชนิด (S)" fill={metricInfo.S.color} radius={[4, 4, 0, 0]} />
                  <Bar yAxisId="right" dataKey="totalIndividuals" name={`${BIODIVERSITY_METRICS[metric].valueLabel} (${BIODIVERSITY_METRICS[metric].unit})`} fill="#90caf9" radius={[4, 4, 0, 0]} />
                  <Bar yAxisId="left" dataKey="records" name="จำนวนบันทึก (ความพยายามเก็บข้อมูล)" fill="#bdbdbd" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>

              {/* คำบรรยายใต้กราฟ */}
              <Box sx={{ mt: 2, p: 2, bgcolor: '#fff7e6', borderRadius: 1, borderLeft: `4px solid ${metricInfo.S.color}` }}>
                <Typography variant="body2" color="text.secondary" sx={{ lineHeight: 1.8 }}>
                  <strong>การอ่านกราฟ:</strong> กราฟแท่งคู่นี้แสดงข้อมูล 2 ด้านของการจับปลา —
                  จำนวนชนิดที่พบ (S) เทียบกับ{BIODIVERSITY_METRICS[metric].valueLabel}ทั้งหมด
                  <br />
                  <Box component="span" sx={{ color: metricInfo.S.color, fontWeight: 'bold' }}>● จำนวนชนิด (S):</Box>{' '}
                  Species Richness — นับชนิดปลาที่ปรากฏในข้อมูลการจับ
                  (ค่าล่าสุด: <strong>{latest?.S ?? '-'} ชนิด จาก {latest?.records ?? '-'} บันทึก</strong>)
                  <br />
                  <Box component="span" sx={{ color: '#c62828', fontWeight: 'bold' }}>⚠ S ยังไม่ได้ปรับด้วยความพยายาม:</Box>{' '}
                  ช่วงที่มีบันทึกมากกว่าย่อมพบชนิดมากกว่าเสมอ การเทียบ S ข้ามช่วงเวลาจึงต้องดูจำนวนบันทึกของแต่ละช่วงในกราฟแท่งด้านล่างเสมอ
                  ถ้าต้องการเทียบความร่ำรวยของชนิดอย่างเป็นธรรมต้องทำ rarefaction ซึ่งรายงานชุดนี้ยังไม่ได้ทำ
                  <br />
                  <Box component="span" sx={{ color: '#1976d2', fontWeight: 'bold' }}>● {BIODIVERSITY_METRICS[metric].valueLabel}:</Box>{' '}
                  ผลรวมตามฐานคำนวณที่เลือก (ค่าล่าสุด: <strong>{(latest?.totalIndividuals ?? 0).toLocaleString('th-TH', { maximumFractionDigits: 2 })} {BIODIVERSITY_METRICS[metric].unit}</strong>)
                  <br />
                  <strong>การตีความ:</strong>{' '}
                  หาก <strong>{BIODIVERSITY_METRICS[metric].valueLabel}สูง แต่ S ต่ำ</strong> แปลว่าในบันทึกช่วงนั้นมีปลาไม่กี่ชนิดเป็นสัดส่วนหลัก
                  หาก <strong>S สูง แต่{BIODIVERSITY_METRICS[metric].valueLabel}ต่ำ</strong> แปลว่าพบหลายชนิดแต่สัดส่วนตามฐานที่เลือกต่ำ จึงควรตรวจร่วมกับจำนวนบันทึกและเครื่องมือจับ
                  หากทั้ง 2 ค่าสูงสม่ำเสมอ แสดงว่าชุดข้อมูลพบหลายชนิดและไม่กระจุกในชนิดเดียว แต่ยังไม่เพียงพอที่จะสรุปความสมบูรณ์ของระบบนิเวศ
                </Typography>
              </Box>
            </CardContent>
          </Card>

          {/* Top species table for latest period */}
          {latest?.species?.length > 0 && (
            <Card>
              <CardContent>
                <Typography variant="subtitle1" fontWeight="bold" mb={2}>
                  ชนิดปลาที่พบมากที่สุด — {latest.period}
                </Typography>
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
                  แสดง {latest.species.length} อันดับแรกจากทั้งหมด {latest.S} ชนิดที่พบในช่วงนี้
                  {latest.S > latest.species.length ? ' (ตารางถูกตัด สัดส่วนจึงรวมกันไม่ครบ 100%)' : ''} ·
                  สัดส่วนคิดจากยอดรวมทุกชนิดในช่วงนั้น ไม่ใช่ยอดรวมเฉพาะแถวที่แสดง
                </Typography>
                <TableContainer component={Paper} variant="outlined">
                  <Table size="small">
                    <TableHead>
                      <TableRow sx={{ bgcolor: 'grey.100' }}>
                        <TableCell>อันดับ</TableCell>
                        <TableCell>ชนิดปลา</TableCell>
                        <TableCell align="right">{BIODIVERSITY_METRICS[metric].valueLabel} ({BIODIVERSITY_METRICS[metric].unit})</TableCell>
                        <TableCell align="right">สัดส่วน (%)</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {latest.species.map((fish, i) => (
                        <TableRow key={fish.name} hover>
                          <TableCell>{i + 1}</TableCell>
                          <TableCell>{fish.name}</TableCell>
                          <TableCell align="right">{fish.count.toLocaleString('th-TH', { maximumFractionDigits: 2 })}</TableCell>
                          <TableCell align="right">
                            {((fish.count / latest.totalIndividuals) * 100).toFixed(1)}%
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              </CardContent>
            </Card>
          )}
        </>
      )}
    </Container>
  );
}
