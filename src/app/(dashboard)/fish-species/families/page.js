'use client';

import { useState, useEffect, useMemo } from 'react';
import {
  Typography,
  Box,
  Card,
  CardContent,
  TextField,
  InputAdornment,
  Chip,
  Avatar,
  Accordion,
  AccordionSummary,
  AccordionDetails,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Alert,
  CircularProgress,
  Grid
} from '@mui/material';
import {
  Search,
  ExpandMore,
  AccountTree
} from '@mui/icons-material';
import DashboardLayout from '@/components/Layout/DashboardLayout';

// สีป้าย IUCN ตามระดับความเสี่ยง (ใกล้เคียงกับที่ใช้ในหน้าอื่น)
const IUCN_COLORS = {
  CR: { bg: '#c62828', label: 'ใกล้สูญพันธุ์ขั้นวิกฤต (CR)' },
  EN: { bg: '#ef6c00', label: 'ใกล้สูญพันธุ์ (EN)' },
  VU: { bg: '#f9a825', label: 'เสี่ยงต่อการสูญพันธุ์ (VU)' },
  NT: { bg: '#9e9d24', label: 'เกือบอยู่ในข่ายเสี่ยง (NT)' },
  LC: { bg: '#2e7d32', label: 'เป็นกังวลน้อยที่สุด (LC)' },
  DD: { bg: '#757575', label: 'ข้อมูลไม่เพียงพอ (DD)' },
};

export default function FishFamiliesPage() {
  const [families, setFamilies] = useState([]);
  const [meta, setMeta] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        setLoading(true);
        setError(null);
        const res = await fetch('/api/fish-species/families');
        const json = await res.json();
        if (json.success) {
          setFamilies(json.families || []);
          setMeta(json.meta || null);
        } else {
          setError(json.message || 'โหลดข้อมูลวงศ์ปลาไม่สำเร็จ');
        }
      } catch (e) {
        console.error('fetch families failed:', e);
        setError('ไม่สามารถเชื่อมต่อกับเซิร์ฟเวอร์ได้');
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  // กรองตามคำค้น: match ชื่อวงศ์ หรือชื่อชนิดในวงศ์
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return families;
    return families
      .map((fam) => {
        const famMatch =
          fam.name.toLowerCase().includes(q) ||
          (fam.family_english || '').toLowerCase().includes(q);
        if (famMatch) return fam;
        const species = fam.species.filter(
          (s) =>
            s.thai_name.toLowerCase().includes(q) ||
            (s.local_name || '').toLowerCase().includes(q) ||
            (s.scientific_name || '').toLowerCase().includes(q)
        );
        return species.length ? { ...fam, species } : null;
      })
      .filter(Boolean);
  }, [families, search]);

  // ถ้ากำลังค้นหา ให้ขยายทุกวงศ์ที่ตรงเพื่อเห็นผลทันที
  const isSearching = search.trim().length > 0;

  return (
    <DashboardLayout>
      <Box sx={{ mb: 3 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 1 }}>
          <AccountTree color="primary" sx={{ fontSize: 32 }} />
          <Typography variant="h5" fontWeight="bold">
            วงศ์ปลา
          </Typography>
        </Box>
        <Typography variant="body2" color="text.secondary">
          รวมวงศ์ปลาทั้งหมดในฐานข้อมูล และชนิดปลาในแต่ละวงศ์ เรียงตามจำนวนชนิด
        </Typography>
      </Box>

      {/* Summary + Search */}
      <Card sx={{ mb: 3 }}>
        <CardContent>
          <Grid container spacing={2} alignItems="center">
            <Grid item xs={6} sm={3}>
              <Typography variant="caption" color="text.secondary">วงศ์ทั้งหมด</Typography>
              <Typography variant="h4" fontWeight="bold" color="primary.main">
                {meta ? meta.totalFamilies : '—'}
              </Typography>
            </Grid>
            <Grid item xs={6} sm={3}>
              <Typography variant="caption" color="text.secondary">ชนิดทั้งหมด</Typography>
              <Typography variant="h4" fontWeight="bold" color="primary.main">
                {meta ? meta.totalSpecies : '—'}
              </Typography>
            </Grid>
            <Grid item xs={12} sm={6}>
              <TextField
                fullWidth
                size="small"
                placeholder="ค้นหาวงศ์ หรือชื่อปลา (ไทย/ท้องถิ่น/วิทยาศาสตร์)"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                InputProps={{
                  startAdornment: (
                    <InputAdornment position="start">
                      <Search />
                    </InputAdornment>
                  ),
                }}
              />
            </Grid>
          </Grid>
        </CardContent>
      </Card>

      {error && <Alert severity="warning" sx={{ mb: 2 }}>{error}</Alert>}

      {loading ? (
        <Box display="flex" justifyContent="center" alignItems="center" minHeight="40vh">
          <Box textAlign="center">
            <CircularProgress size={48} />
            <Typography variant="body2" sx={{ mt: 2 }} color="text.secondary">
              กำลังโหลดข้อมูลวงศ์ปลา...
            </Typography>
          </Box>
        </Box>
      ) : (
        <>
          {isSearching && (
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
              พบ {filtered.length} วงศ์ที่ตรงกับ “{search.trim()}”
            </Typography>
          )}

          {filtered.map((fam) => (
            <Accordion
              key={fam.name}
              expanded={isSearching || expanded === fam.name}
              onChange={(_, isExp) => !isSearching && setExpanded(isExp ? fam.name : false)}
              sx={{ '&:before': { display: 'none' }, borderLeft: `4px solid ${fam.color}`, mb: 1 }}
            >
              <AccordionSummary expandIcon={<ExpandMore />}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, width: '100%', flexWrap: 'wrap' }}>
                  <Typography fontWeight="bold" sx={{ color: fam.color }}>
                    {fam.name}
                  </Typography>
                  {fam.family_english && (
                    <Typography variant="caption" color="text.secondary" sx={{ fontStyle: 'italic' }}>
                      {fam.family_english}
                    </Typography>
                  )}
                  <Box sx={{ flex: 1 }} />
                  <Chip size="small" label={`${fam.count} ชนิด`} sx={{ bgcolor: `${fam.color}15`, color: fam.color, fontWeight: 600 }} />
                </Box>
              </AccordionSummary>
              <AccordionDetails sx={{ p: 0 }}>
                <TableContainer>
                  <Table size="small">
                    <TableHead>
                      <TableRow>
                        <TableCell>ชื่อไทย</TableCell>
                        <TableCell>ชื่อท้องถิ่น</TableCell>
                        <TableCell>ชื่อวิทยาศาสตร์</TableCell>
                        <TableCell align="center">สถานะ IUCN</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {fam.species.map((s) => {
                        const iucn = IUCN_COLORS[s.iucn_status] || IUCN_COLORS.DD;
                        return (
                          <TableRow key={s.thai_name} hover>
                            <TableCell>
                              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                                {s.image_url ? (
                                  <Avatar src={s.image_url} alt={s.thai_name} sx={{ width: 32, height: 32 }} variant="rounded" />
                                ) : (
                                  <Avatar sx={{ width: 32, height: 32, bgcolor: `${fam.color}30` }} variant="rounded"> </Avatar>
                                )}
                                <Typography variant="body2" fontWeight={500}>{s.thai_name}</Typography>
                              </Box>
                            </TableCell>
                            <TableCell>
                              <Typography variant="body2" color="text.secondary">{s.local_name || '-'}</Typography>
                            </TableCell>
                            <TableCell>
                              <Typography variant="body2" sx={{ fontStyle: 'italic' }} color="text.secondary">
                                {s.scientific_name || '-'}
                              </Typography>
                            </TableCell>
                            <TableCell align="center">
                              <Chip
                                size="small"
                                label={s.iucn_status}
                                title={iucn.label}
                                sx={{ bgcolor: iucn.bg, color: 'white', fontWeight: 600, minWidth: 44 }}
                              />
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </TableContainer>
              </AccordionDetails>
            </Accordion>
          ))}

          {!filtered.length && (
            <Alert severity="info">ไม่พบวงศ์หรือชนิดปลาที่ตรงกับคำค้น</Alert>
          )}
        </>
      )}
    </DashboardLayout>
  );
}
