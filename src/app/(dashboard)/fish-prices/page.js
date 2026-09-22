'use client';

import { useState, useEffect, useCallback } from 'react';
import {
  Box,
  Typography,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Paper,
  CircularProgress,
  Alert,
  Avatar,
  Dialog,
  DialogContent,
  IconButton,
  TextField,
  InputAdornment,
  Button,
  Chip,
  Tooltip
} from '@mui/material';
import { Close, Edit, Search, PriceChange } from '@mui/icons-material';
import Link from 'next/link';
import DashboardLayout from '@/components/Layout/DashboardLayout';
import { useAuth } from '@/contexts/AuthContext';
import { USER_ROLES } from '@/types';

// เพดานราคาปลาที่ขายจริงในพื้นที่ (ผู้ดูแลยืนยัน 2026-09-20: ไม่เกิน 400–500 บาท/กก.)
const DEFAULT_PRICE_CEILING = 500;

const fmtBaht = (n) => Number(n ?? 0).toLocaleString('th-TH', { maximumFractionDigits: 2 });
const fmtThaiDate = (isoDay) => {
  if (!isoDay) return '-';
  const [y, m, d] = isoDay.split('-').map(Number);
  return `${d}/${m}/${y + 543}`;
};

const RANK_COLORS = {
  1: { bg: '#FFD700', color: '#7A5900' },
  2: { bg: '#C0C0C0', color: '#4A4A4A' },
  3: { bg: '#CD7F32', color: '#fff' }
};

export default function FishPricesPage() {
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [lightbox, setLightbox] = useState(null); // { src, name }
  const { hasAnyRole } = useAuth();
  const canEditRecords = hasAnyRole([USER_ROLES.ADMIN, USER_ROLES.RESEARCHER]);

  // ── ค้นหารายการที่ราคา/กก. สูงกว่าที่กำหนด (ตรวจข้อมูลผิดพลาด) ──────────────
  const [ceilingInput, setCeilingInput] = useState(String(DEFAULT_PRICE_CEILING));
  const [suspects, setSuspects] = useState(null); // null = ยังไม่ค้น, [] = ไม่พบ
  const [suspectsCeiling, setSuspectsCeiling] = useState(null);
  const [suspectsLoading, setSuspectsLoading] = useState(false);
  const [suspectsError, setSuspectsError] = useState(null);

  const searchAbove = useCallback(async (ceilingValue) => {
    const ceiling = Number(ceilingValue);
    if (!Number.isFinite(ceiling) || ceiling < 0) {
      setSuspectsError('กรุณากรอกราคาเป็นตัวเลขตั้งแต่ 0 ขึ้นไป');
      return;
    }
    setSuspectsLoading(true);
    setSuspectsError(null);
    try {
      const res = await fetch(`/api/fish-prices?above=${ceiling}&_t=${Date.now()}`);
      const result = await res.json();
      if (!result.success) throw new Error(result.error || 'load failed');
      setSuspects(result.data || []);
      setSuspectsCeiling(ceiling);
    } catch (err) {
      console.error('Error searching prices above ceiling:', err);
      setSuspectsError('ไม่สามารถค้นหาได้ กรุณาลองใหม่');
    } finally {
      setSuspectsLoading(false);
    }
  }, []);

  useEffect(() => {
    const fetchData = async () => {
      try {
        // fishOnly=1 — ตัดกุ้ง/placeholder "ไม่ระบุ" ออก ให้ตารางตรงกับหัวข้อ "ชนิดปลา"
        // และสอดคล้องกับหน้า dashboard ที่ส่ง fishOnly=1 เช่นกัน
        const res = await fetch('/api/fish-prices?fishOnly=1');
        const result = await res.json();
        if (result.success) {
          setData(result.data);
        } else {
          setError('ไม่สามารถโหลดข้อมูลได้');
        }
      } catch (err) {
        console.error('Error fetching fish prices:', err);
        setError('เกิดข้อผิดพลาดในการโหลดข้อมูล');
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, []);

  return (
    <DashboardLayout>
    <Box sx={{ p: 3 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
        <PriceChange color="primary" fontSize="large" />
        <Typography variant="h5" fontWeight="bold">
          ราคาปลา (Top 30)
        </Typography>
      </Box>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
        30 ชนิดปลาที่มีราคาเฉลี่ยสูงสุด จากข้อมูลการจับปลาทั้งหมด
      </Typography>

      {/* ── ตรวจราคาที่สูงเกินจริง ───────────────────────────────────────── */}
      <Paper elevation={2} sx={{ p: 2, mb: 3 }}>
        <Typography variant="subtitle1" fontWeight="bold" gutterBottom>
          ตรวจรายการที่ราคาขายต่อกิโลกรัมสูงกว่าที่กำหนด
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
          ราคาปลาในพื้นที่สูงสุดไม่เกิน {DEFAULT_PRICE_CEILING.toLocaleString('th-TH')} บาท/กก.
          รายการที่สูงกว่านี้มักเป็นการกรอกผิด (เช่น กรอกราคารวมของรายการ หรือพิมพ์เลขเกิน)
          และดันมูลค่ารวมของทั้งปีขึ้นโดยตรง{canEditRecords ? ' — กด "แก้ไข" เพื่อเปิดบันทึกนั้นในหน้าบันทึกการจับปลา' : ''}
        </Typography>
        <Box
          component="form"
          onSubmit={(e) => { e.preventDefault(); searchAbove(ceilingInput); }}
          sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}
        >
          <TextField
            size="small"
            type="number"
            label="ราคาสูงกว่า"
            value={ceilingInput}
            onChange={(e) => setCeilingInput(e.target.value)}
            slotProps={{
              input: { endAdornment: <InputAdornment position="end">บาท/กก.</InputAdornment>, inputProps: { min: 0, step: 10 } }
            }}
            sx={{ width: 220 }}
          />
          <Button type="submit" variant="contained" startIcon={<Search />} disabled={suspectsLoading}>
            ค้นหา
          </Button>
          {suspectsLoading && <CircularProgress size={22} />}
        </Box>

        {suspectsError && <Alert severity="error" sx={{ mt: 2 }}>{suspectsError}</Alert>}

        {suspects && !suspectsLoading && (
          suspects.length === 0 ? (
            <Alert severity="success" sx={{ mt: 2 }}>
              ไม่พบรายการที่ราคาสูงกว่า {fmtBaht(suspectsCeiling)} บาท/กก.
            </Alert>
          ) : (
            <>
              <Alert severity="warning" sx={{ mt: 2, mb: 1 }}>
                พบ {suspects.length.toLocaleString('th-TH')} รายการที่ราคาสูงกว่า {fmtBaht(suspectsCeiling)} บาท/กก.
                รวมมูลค่า {fmtBaht(suspects.reduce((s, x) => s + x.value, 0))} บาท
              </Alert>
              <TableContainer>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>วันที่จับ</TableCell>
                      <TableCell>ชาวประมง</TableCell>
                      <TableCell>ชนิดปลา</TableCell>
                      <TableCell align="right">ราคา (บาท/กก.)</TableCell>
                      <TableCell align="right">น้ำหนัก (กก.)</TableCell>
                      <TableCell align="right">จำนวน (ตัว)</TableCell>
                      <TableCell align="right">มูลค่า (บาท)</TableCell>
                      <TableCell align="right">ราคาปกติของชนิดนี้</TableCell>
                      <TableCell>สถานะ</TableCell>
                      {canEditRecords && <TableCell align="center">แก้ไข</TableCell>}
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {suspects.map((x) => (
                      <TableRow key={`${x.recordId}-${x.index}`} hover>
                        <TableCell>{fmtThaiDate(x.date)}</TableCell>
                        <TableCell>{x.fisherName || '-'}</TableCell>
                        <TableCell>
                          {x.name || '(ไม่ระบุ)'}
                          {x.localName && <Typography variant="caption" color="text.secondary" display="block">({x.localName})</Typography>}
                        </TableCell>
                        <TableCell align="right">
                          <Typography fontWeight="bold" color="error.main">{fmtBaht(x.price)}</Typography>
                        </TableCell>
                        <TableCell align="right">{fmtBaht(x.weight)}</TableCell>
                        <TableCell align="right">{x.count.toLocaleString('th-TH')}</TableCell>
                        <TableCell align="right">{fmtBaht(x.value)}</TableCell>
                        <TableCell align="right">
                          {x.speciesMedianPrice != null ? (
                            <Tooltip title="มัธยฐานของราคาชนิดนี้จากบันทึกอื่นที่ราคาไม่เกินเพดาน">
                              <span>{fmtBaht(x.speciesMedianPrice)}</span>
                            </Tooltip>
                          ) : (
                            <Typography variant="caption" color="text.secondary">ไม่มีข้อมูลเทียบ</Typography>
                          )}
                        </TableCell>
                        <TableCell>
                          <Chip size="small" label={x.verified ? 'ตรวจสอบแล้ว' : 'รอตรวจสอบ'} color={x.verified ? 'success' : 'default'} variant="outlined" />
                        </TableCell>
                        {canEditRecords && (
                          <TableCell align="center">
                            <Button
                              component={Link}
                              href={`/fishing/records?edit=${encodeURIComponent(x.recordId)}`}
                              size="small"
                              variant="outlined"
                              startIcon={<Edit fontSize="small" />}
                            >
                              แก้ไข
                            </Button>
                          </TableCell>
                        )}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            </>
          )
        )}
      </Paper>

      {loading && (
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
          <CircularProgress />
        </Box>
      )}

      {error && !loading && (
        <Alert severity="error">{error}</Alert>
      )}

      {!loading && !error && data.length === 0 && (
        <Alert severity="info">ไม่พบข้อมูลราคาปลา</Alert>
      )}

      {!loading && !error && data.length > 0 && (
        <TableContainer component={Paper} elevation={2}>
          <Table>
            <TableHead>
              <TableRow sx={{ bgcolor: 'primary.main' }}>
                <TableCell sx={{ color: 'white', fontWeight: 'bold', width: 60 }}>อันดับ</TableCell>
                <TableCell sx={{ color: 'white', fontWeight: 'bold' }}>ชื่อปลา</TableCell>
                <TableCell sx={{ color: 'white', fontWeight: 'bold', width: 80 }}>รูปภาพ</TableCell>
                <TableCell align="right" sx={{ color: 'white', fontWeight: 'bold' }}>ราคาเฉลี่ย (บาท/กก.)</TableCell>
                <TableCell align="right" sx={{ color: 'white', fontWeight: 'bold' }}>ราคาต่ำสุด</TableCell>
                <TableCell align="right" sx={{ color: 'white', fontWeight: 'bold' }}>ราคาสูงสุด</TableCell>
                <TableCell align="right" sx={{ color: 'white', fontWeight: 'bold' }}>น้ำหนักเฉลี่ยต่อบันทึก (กก.)</TableCell>
                <TableCell align="right" sx={{ color: 'white', fontWeight: 'bold' }}>จำนวนบันทึก</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {data.map((row, index) => {
                const rank = index + 1;
                const rankStyle = RANK_COLORS[rank];
                return (
                  <TableRow
                    key={row.name}
                    sx={{ '&:hover': { bgcolor: 'action.hover' } }}
                  >
                    <TableCell>
                      <Avatar
                        sx={{
                          width: 32,
                          height: 32,
                          fontSize: 14,
                          fontWeight: 'bold',
                          bgcolor: rankStyle ? rankStyle.bg : 'grey.200',
                          color: rankStyle ? rankStyle.color : 'text.primary'
                        }}
                      >
                        {rank}
                      </Avatar>
                    </TableCell>
                    <TableCell>
                      <Typography fontWeight={rank <= 3 ? 'bold' : 'normal'}>
                        {row.name}
                      </Typography>
                      {row.localName && (
                        <Typography variant="caption" color="text.secondary">
                          ({row.localName})
                        </Typography>
                      )}
                    </TableCell>
                    <TableCell>
                      {row.photo ? (
                        <Box
                          component="img"
                          src={row.photo}
                          alt={row.name}
                          onClick={() => setLightbox({ src: row.photo, name: row.name })}
                          sx={{
                            width: 56, height: 56, objectFit: 'cover', borderRadius: 1,
                            cursor: 'pointer',
                            transition: 'transform 0.15s, box-shadow 0.15s',
                            '&:hover': { transform: 'scale(1.08)', boxShadow: 3 }
                          }}
                        />
                      ) : (
                        <Avatar variant="rounded" sx={{ width: 56, height: 56, bgcolor: 'grey.200', color: 'grey.500', fontSize: 11 }}>
                          ไม่มีรูป
                        </Avatar>
                      )}
                    </TableCell>
                    <TableCell align="right">
                      <Typography fontWeight="bold" color="primary">
                        {Math.round(row.avgPrice ?? 0).toLocaleString('th-TH')}
                      </Typography>
                    </TableCell>
                    <TableCell align="right">
                      {(row.minPrice ?? 0).toLocaleString('th-TH')}
                    </TableCell>
                    <TableCell align="right">
                      {(row.maxPrice ?? 0).toLocaleString('th-TH')}
                    </TableCell>
                    <TableCell align="right">
                      {Math.round((row.totalWeight ?? 0) / Math.max(row.recordCount ?? 1, 1)).toLocaleString('th-TH')}
                    </TableCell>
                    <TableCell align="right">
                      {(row.recordCount ?? 0).toLocaleString('th-TH')}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </Box>

    {/* Lightbox */}
    <Dialog
      open={!!lightbox}
      onClose={() => setLightbox(null)}
      maxWidth="md"
      slotProps={{ paper: { sx: { bgcolor: 'transparent', boxShadow: 'none' } } }}
    >
      <DialogContent sx={{ p: 0, position: 'relative', bgcolor: 'transparent' }}>
        <IconButton
          onClick={() => setLightbox(null)}
          sx={{ position: 'absolute', top: 8, right: 8, bgcolor: 'rgba(0,0,0,0.5)', color: 'white', zIndex: 1, '&:hover': { bgcolor: 'rgba(0,0,0,0.75)' } }}
        >
          <Close />
        </IconButton>
        {lightbox && (
          <>
            <Box
              component="img"
              src={lightbox.src}
              alt={lightbox.name}
              sx={{ display: 'block', maxWidth: '90vw', maxHeight: '80vh', borderRadius: 2, objectFit: 'contain' }}
            />
            <Typography
              sx={{ textAlign: 'center', color: 'white', mt: 1, fontWeight: 'bold', textShadow: '0 1px 4px rgba(0,0,0,0.8)' }}
            >
              {lightbox.name}
            </Typography>
          </>
        )}
      </DialogContent>
    </Dialog>

    </DashboardLayout>
  );
}
