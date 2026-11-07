'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Box, Typography, Card, CardContent, Button, IconButton, Chip,
  Autocomplete, TextField, FormControl, InputLabel, Select, MenuItem,
  Dialog, DialogTitle, DialogContent, DialogActions, Alert, Snackbar,
  CircularProgress, List, ListItem, ListItemText, Tooltip,
} from '@mui/material';
import { Add, Edit, Delete, Phishing, History, WarningAmber, DownloadDone } from '@mui/icons-material';
import DashboardLayout from '@/components/Layout/DashboardLayout';
import ProtectedRoute from '@/components/ProtectedRoute';
import { USER_ROLES } from '@/types';
import { authFetch } from '@/lib/api-client';
import { GEAR_NAMES, gearFields, buildGearLabel } from '@/lib/fisher-gear-schema';

function fisherLabel(u) {
  const name = u.name || u.displayName || u.fullName || u.email || u.id;
  const extras = [u.phone || u.phoneNumber, u.village || u.address].filter(Boolean).join(' · ');
  return extras ? `${name} (${extras})` : name;
}

function FisherGearContent() {
  const [fishers, setFishers] = useState([]);
  const [fishersLoading, setFishersLoading] = useState(true);
  const [selectedFisher, setSelectedFisher] = useState(null);

  const [gears, setGears] = useState([]);
  const [gearsLoading, setGearsLoading] = useState(false);
  const [error, setError] = useState(null);

  // แนะนำเครื่องมือจากประวัติ fishingRecords
  const [suggestions, setSuggestions] = useState([]);
  const [suggestLoading, setSuggestLoading] = useState(false);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState(null); // null = add mode
  const [formGearName, setFormGearName] = useState('');
  const [formDetails, setFormDetails] = useState({});
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [snack, setSnack] = useState('');

  // โหลดรายชื่อชาวประมง (role == fisher)
  useEffect(() => {
    setFishersLoading(true);
    authFetch('/api/users?role=fisher')
      .then((r) => r.json())
      .then((res) => {
        if (!res.success) throw new Error(res.error || 'โหลดรายชื่อชาวประมงไม่สำเร็จ');
        const list = (res.data || []).sort((a, b) =>
          fisherLabel(a).localeCompare(fisherLabel(b), 'th'));
        setFishers(list);
      })
      .catch((e) => setError(e.message))
      .finally(() => setFishersLoading(false));
  }, []);

  const loadGears = useCallback((fisherId) => {
    if (!fisherId) { setGears([]); return; }
    setGearsLoading(true);
    setError(null);
    authFetch(`/api/fisher-gear?fisherId=${encodeURIComponent(fisherId)}`)
      .then((r) => r.json())
      .then((res) => {
        if (!res.success) throw new Error(res.error || 'โหลดเครื่องมือไม่สำเร็จ');
        setGears(res.data || []);
      })
      .catch((e) => setError(e.message))
      .finally(() => setGearsLoading(false));
  }, []);

  // แนะนำเครื่องมือจากประวัติ (แยก request; alreadyAdded คำนวณฝั่ง server เทียบ fisherGear ปัจจุบัน)
  const loadSuggestions = useCallback((fisherId) => {
    if (!fisherId) { setSuggestions([]); return; }
    setSuggestLoading(true);
    authFetch(`/api/fisher-gear/suggestions?fisherId=${encodeURIComponent(fisherId)}`)
      .then((r) => r.json())
      .then((res) => { if (res.success) setSuggestions(res.data || []); })
      .catch(() => { /* ไม่ขัดจังหวะหน้าหลัก */ })
      .finally(() => setSuggestLoading(false));
  }, []);

  const reload = useCallback((fisherId) => {
    loadGears(fisherId);
    loadSuggestions(fisherId);
  }, [loadGears, loadSuggestions]);

  useEffect(() => {
    reload(selectedFisher?.id);
  }, [selectedFisher, reload]);

  // จัดกลุ่มตาม gearName (เรียงตามลำดับในแอป)
  const grouped = useMemo(() => {
    const map = new Map();
    for (const g of gears) {
      if (!map.has(g.gearName)) map.set(g.gearName, []);
      map.get(g.gearName).push(g);
    }
    return GEAR_NAMES.filter((name) => map.has(name)).map((name) => ({ name, items: map.get(name) }));
  }, [gears]);

  const openAdd = () => {
    setEditingId(null);
    setFormGearName('');
    setFormDetails({});
    setFormError('');
    setDialogOpen(true);
  };

  const openEdit = (gear) => {
    setEditingId(gear.id);
    setFormGearName(gear.gearName);
    setFormDetails({ ...gear.details });
    setFormError('');
    setDialogOpen(true);
  };

  // นำเข้าจากรายการแนะนำ → เปิดฟอร์มเพิ่ม pre-fill ไว้ ให้ staff ตรวจ/แก้ก่อนบันทึก
  const importSuggestion = (sug) => {
    setEditingId(null);
    setFormGearName(sug.gearName);
    setFormDetails({ ...sug.details });
    setFormError('');
    setDialogOpen(true);
  };

  const previewLabel = useMemo(
    () => (formGearName ? buildGearLabel(formGearName, { ...formDetails, quantity: '1' }) : ''),
    [formGearName, formDetails]
  );

  const handleSubmit = async () => {
    setFormError('');
    if (!selectedFisher) { setFormError('กรุณาเลือกชาวประมงก่อน'); return; }
    if (!formGearName) { setFormError('กรุณาเลือกชนิดเครื่องมือ'); return; }
    // ตรวจฟิลด์ required ฝั่ง client ก่อนส่ง (server ตรวจซ้ำ)
    for (const f of gearFields(formGearName)) {
      if (f.required && !String(formDetails[f.key] || '').trim()) {
        setFormError(`กรุณากรอก${f.label}`);
        return;
      }
    }
    setSubmitting(true);
    try {
      let res;
      if (editingId) {
        res = await authFetch(`/api/fisher-gear/${editingId}`, {
          method: 'PATCH',
          body: JSON.stringify({ details: formDetails }),
        });
      } else {
        res = await authFetch('/api/fisher-gear', {
          method: 'POST',
          body: JSON.stringify({ fisherId: selectedFisher.id, gearName: formGearName, details: formDetails }),
        });
      }
      const result = await res.json();
      if (!res.ok || !result.success) throw new Error(result.error || 'บันทึกไม่สำเร็จ');
      setSnack(editingId ? 'บันทึกการแก้ไขแล้ว' : 'เพิ่มเครื่องมือแล้ว');
      setDialogOpen(false);
      reload(selectedFisher.id);
    } catch (e) {
      setFormError(e.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await authFetch(`/api/fisher-gear/${deleteTarget.id}`, { method: 'DELETE' });
      const result = await res.json();
      if (!res.ok || !result.success) throw new Error(result.error || 'ลบไม่สำเร็จ');
      setSnack('ลบเครื่องมือแล้ว');
      setDeleteTarget(null);
      reload(selectedFisher.id);
    } catch (e) {
      setError(e.message);
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  const fields = formGearName ? gearFields(formGearName) : [];

  return (
    <DashboardLayout>
      <Box sx={{ p: 1, pl: 1.5 }}>
        <Box mb={3} display="flex" alignItems="center" gap={1.5}>
          <Phishing sx={{ fontSize: 34, color: 'primary.main' }} />
          <Box>
            <Typography variant="h4" gutterBottom sx={{ mb: 0 }}>ทะเบียนเครื่องมือชาวประมง</Typography>
            <Typography variant="body2" color="text.secondary">
              จัดการเครื่องมือประจำตัวของชาวประมงแต่ละคน — แอปมือถือจะนำไปแสดงให้เลือกตอนบันทึกการจับปลา
            </Typography>
          </Box>
        </Box>

        {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>{error}</Alert>}

        {/* เลือกชาวประมง */}
        <Card sx={{ mb: 3 }}>
          <CardContent>
            <Autocomplete
              options={fishers}
              loading={fishersLoading}
              value={selectedFisher}
              onChange={(_, v) => setSelectedFisher(v)}
              getOptionLabel={fisherLabel}
              isOptionEqualToValue={(o, v) => o.id === v.id}
              renderInput={(params) => (
                <TextField {...params} label="เลือกชาวประมง (role: fisher)" placeholder="พิมพ์ชื่อเพื่อค้นหา"
                  InputProps={{ ...params.InputProps, endAdornment: (
                    <>{fishersLoading ? <CircularProgress size={18} /> : null}{params.InputProps.endAdornment}</>
                  ) }} />
              )}
            />
          </CardContent>
        </Card>

        {/* แนะนำจากประวัติการจับปลา */}
        {selectedFisher && (suggestLoading || suggestions.length > 0) && (
          <Card sx={{ mb: 3, borderLeft: '4px solid', borderColor: 'info.main' }}>
            <CardContent>
              <Box display="flex" alignItems="center" gap={1} mb={0.5}>
                <History color="info" />
                <Typography variant="h6">แนะนำจากประวัติการจับปลา</Typography>
              </Box>
              <Typography variant="body2" color="text.secondary" mb={2}>
                เครื่องมือที่ชาวประมงคนนี้เคยบันทึกไว้ใน “รายการการจับปลา” — กด “นำเข้า” เพื่อตรวจและบันทึกเข้าทะเบียน
              </Typography>

              {suggestLoading ? (
                <Box display="flex" justifyContent="center" py={3}><CircularProgress size={28} /></Box>
              ) : (
                <List dense disablePadding>
                  {suggestions.map((sug, i) => {
                    const label = buildGearLabel(sug.gearName, { ...sug.details, quantity: '1' });
                    return (
                      <ListItem key={i} divider sx={{ opacity: sug.alreadyAdded ? 0.55 : 1 }}
                        secondaryAction={
                          sug.alreadyAdded ? (
                            <Chip size="small" icon={<DownloadDone />} label="มีในทะเบียนแล้ว" />
                          ) : (
                            <Button size="small" variant="outlined" startIcon={<Add />} onClick={() => importSuggestion(sug)}>
                              นำเข้า
                            </Button>
                          )
                        }>
                        <ListItemText
                          primary={
                            <Box display="flex" alignItems="center" gap={0.75} flexWrap="wrap">
                              <Chip size="small" color="primary" variant="outlined" label={sug.gearName} />
                              <span>{label || '(ไม่มีรายละเอียด)'}</span>
                              {!sug.hasSpec && (
                                <Tooltip title="บันทึกนี้ไม่มีขนาด/สเปค (น่าจะกรอกผ่านเว็บ) — ต้องเติมเองก่อนบันทึก">
                                  <Chip size="small" color="warning" icon={<WarningAmber />} label="ไม่มีสเปค" />
                                </Tooltip>
                              )}
                            </Box>
                          }
                          secondary={`พบในบันทึก ${sug.count} ครั้ง`}
                        />
                      </ListItem>
                    );
                  })}
                </List>
              )}
            </CardContent>
          </Card>
        )}

        {/* รายการเครื่องมือ */}
        {selectedFisher && (
          <Card>
            <CardContent>
              <Box display="flex" justifyContent="space-between" alignItems="center" mb={2}>
                <Typography variant="h6">เครื่องมือของ {selectedFisher.name || selectedFisher.email || selectedFisher.id}</Typography>
                <Button variant="contained" startIcon={<Add />} onClick={openAdd}>เพิ่มเครื่องมือ</Button>
              </Box>

              {gearsLoading ? (
                <Box display="flex" justifyContent="center" py={4}><CircularProgress /></Box>
              ) : grouped.length === 0 ? (
                <Alert severity="info">ยังไม่มีเครื่องมือ — กด “เพิ่มเครื่องมือ” เพื่อเริ่มบันทึก</Alert>
              ) : (
                grouped.map((group) => (
                  <Box key={group.name} sx={{ mb: 2 }}>
                    <Chip label={`${group.name} (${group.items.length})`} color="primary" size="small" sx={{ mb: 1 }} />
                    <List dense disablePadding>
                      {group.items.map((gear) => (
                        <ListItem key={gear.id} divider
                          secondaryAction={
                            <Box>
                              <Tooltip title="แก้ไข"><IconButton edge="end" size="small" onClick={() => openEdit(gear)}><Edit fontSize="small" /></IconButton></Tooltip>
                              <Tooltip title="ลบ"><IconButton edge="end" size="small" color="error" onClick={() => setDeleteTarget(gear)}><Delete fontSize="small" /></IconButton></Tooltip>
                            </Box>
                          }>
                          <ListItemText primary={gear.label || '(ไม่มีรายละเอียด)'} />
                        </ListItem>
                      ))}
                    </List>
                  </Box>
                ))
              )}
            </CardContent>
          </Card>
        )}
      </Box>

      {/* Dialog เพิ่ม/แก้ไข */}
      <Dialog open={dialogOpen} onClose={() => !submitting && setDialogOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>{editingId ? 'แก้ไขเครื่องมือ' : 'เพิ่มเครื่องมือ'}</DialogTitle>
        <DialogContent>
          {formError && <Alert severity="error" sx={{ mb: 2 }}>{formError}</Alert>}
          <FormControl fullWidth sx={{ mt: 1, mb: 2 }} disabled={!!editingId}>
            <InputLabel>ชนิดเครื่องมือ</InputLabel>
            <Select value={formGearName} label="ชนิดเครื่องมือ"
              onChange={(e) => { setFormGearName(e.target.value); setFormDetails({}); }}>
              {GEAR_NAMES.map((name) => <MenuItem key={name} value={name}>{name}</MenuItem>)}
            </Select>
          </FormControl>

          {fields.map((f) => (
            <TextField key={f.key} fullWidth required={f.required} sx={{ mb: 2 }}
              label={f.suffix ? `${f.label} (${f.suffix})` : f.label}
              value={formDetails[f.key] || ''}
              onChange={(e) => setFormDetails((prev) => ({ ...prev, [f.key]: e.target.value }))} />
          ))}

          {formGearName && (
            <Box sx={{ p: 1.5, bgcolor: 'grey.100', borderRadius: 1 }}>
              <Typography variant="caption" color="text.secondary">ข้อความที่แอปจะแสดง:</Typography>
              <Typography variant="body2" fontWeight="bold">{previewLabel || '—'}</Typography>
            </Box>
          )}
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
            * 1 รายการ = เครื่องมือ 1 ชิ้น (จำนวนล็อกไว้ที่ 1 ตามการใช้งานในแอป)
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDialogOpen(false)} disabled={submitting}>ยกเลิก</Button>
          <Button variant="contained" onClick={handleSubmit} disabled={submitting}
            startIcon={submitting ? <CircularProgress size={18} /> : null}>
            {submitting ? 'กำลังบันทึก...' : 'บันทึก'}
          </Button>
        </DialogActions>
      </Dialog>

      {/* ยืนยันการลบ */}
      <Dialog open={!!deleteTarget} onClose={() => !deleting && setDeleteTarget(null)}>
        <DialogTitle>ยืนยันการลบ</DialogTitle>
        <DialogContent>
          <Typography>ลบเครื่องมือ “{deleteTarget?.label}” ?</Typography>
          <Typography variant="caption" color="text.secondary">เครื่องมือจะถูกซ่อนจากแอป (เก็บประวัติไว้)</Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDeleteTarget(null)} disabled={deleting}>ยกเลิก</Button>
          <Button color="error" variant="contained" onClick={handleDelete} disabled={deleting}
            startIcon={deleting ? <CircularProgress size={18} /> : null}>ลบ</Button>
        </DialogActions>
      </Dialog>

      <Snackbar open={!!snack} autoHideDuration={3000} onClose={() => setSnack('')}
        message={snack} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }} />
    </DashboardLayout>
  );
}

export default function FisherGearPage() {
  return (
    <ProtectedRoute requiredRoles={[USER_ROLES.ADMIN, USER_ROLES.RESEARCHER]}>
      <FisherGearContent />
    </ProtectedRoute>
  );
}
