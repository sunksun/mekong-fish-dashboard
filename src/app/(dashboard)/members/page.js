'use client';

import { useState, useEffect, useMemo } from 'react';
import {
  Typography,
  Card,
  CardContent,
  Alert,
  Box,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Chip,
  Avatar,
  TextField,
  InputAdornment,
  Button,
  IconButton,
  Tooltip,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Grid,
  CircularProgress,
  Snackbar
} from '@mui/material';
import {
  Search,
  Edit,
  VisibilityOff,
  Visibility
} from '@mui/icons-material';
import DashboardLayout from '@/components/Layout/DashboardLayout';
import ProtectedRoute from '@/components/ProtectedRoute';
import { USER_ROLES } from '@/types';
import { authFetch } from '@/lib/api-client';

const EMAIL_RE = /\S+@\S+\.\S+/;

// แสดงวันที่แบบไทย (รับ ISO string จาก API); คืน '-' ถ้าไม่มี
const formatDate = (iso) => {
  if (!iso) return '-';
  const d = new Date(iso);
  if (isNaN(d)) return '-';
  return d.toLocaleDateString('th-TH', { year: 'numeric', month: 'short', day: 'numeric' });
};

const STATUS_FILTERS = [
  { value: 'all', label: 'ทั้งหมด' },
  { value: 'active', label: 'แสดงในรายการ' },
  { value: 'suspended', label: 'ซ่อนจากรายการ' }
];

function MembersPageContent() {
  const [members, setMembers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  // Edit dialog state
  const [editOpen, setEditOpen] = useState(false);
  const [editTarget, setEditTarget] = useState(null);
  const [editForm, setEditForm] = useState({ name: '', email: '' });
  const [editErrors, setEditErrors] = useState({});
  const [editSubmitting, setEditSubmitting] = useState(false);
  const [editError, setEditError] = useState('');

  // Suspend/activate confirm state
  const [statusTarget, setStatusTarget] = useState(null); // member ที่กำลังจะ toggle
  const [statusSubmitting, setStatusSubmitting] = useState(false);

  const [snackbar, setSnackbar] = useState({ open: false, message: '' });

  const showSnackbar = (message) => setSnackbar({ open: true, message });

  // ── Read ──────────────────────────────────────────────
  const loadMembers = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await authFetch('/api/members');
      const result = await res.json();
      if (!res.ok || !result.success) {
        throw new Error(result.error || 'ไม่สามารถโหลดรายชื่อสมาชิกได้');
      }
      setMembers(result.data || []);
    } catch (err) {
      setError(err.message || 'เกิดข้อผิดพลาดในการโหลดข้อมูล');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMembers();
  }, []);

  const filteredMembers = useMemo(() => {
    let list = members;
    if (statusFilter !== 'all') {
      list = list.filter((m) => (m.accountStatus || 'active') === statusFilter);
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      list = list.filter(
        (m) =>
          (m.name && m.name.toLowerCase().includes(q)) ||
          (m.email && m.email.toLowerCase().includes(q))
      );
    }
    return list;
  }, [members, statusFilter, searchQuery]);

  const statusCount = (value) =>
    value === 'all'
      ? members.length
      : members.filter((m) => (m.accountStatus || 'active') === value).length;

  // ── Update (edit name/email) ──────────────────────────
  const openEdit = (member) => {
    setEditTarget(member);
    setEditForm({ name: member.name || '', email: member.email || '' });
    setEditErrors({});
    setEditError('');
    setEditOpen(true);
  };

  const closeEdit = () => {
    setEditOpen(false);
    setEditTarget(null);
  };

  const validateEdit = () => {
    const errors = {};
    if (!editForm.name.trim()) errors.name = 'กรุณากรอกชื่อ';
    if (!editForm.email.trim()) {
      errors.email = 'กรุณากรอกอีเมล';
    } else if (!EMAIL_RE.test(editForm.email.trim())) {
      errors.email = 'รูปแบบอีเมลไม่ถูกต้อง';
    }
    setEditErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const submitEdit = async () => {
    if (!editTarget) return;
    if (!validateEdit()) return;

    setEditSubmitting(true);
    setEditError('');
    try {
      const res = await authFetch(`/api/members/${editTarget.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editForm.name.trim(),
          email: editForm.email.trim()
        })
      });
      const result = await res.json();
      if (!res.ok || !result.success) {
        // แสดงข้อความไทยที่ API ส่งมาตรงๆ (เช่น อีเมลนี้ถูกใช้งานแล้ว)
        throw new Error(result.error || 'ไม่สามารถบันทึกข้อมูลได้');
      }
      await loadMembers();
      closeEdit();
      showSnackbar('อัปเดตข้อมูลสมาชิกสำเร็จ');
    } catch (err) {
      setEditError(err.message || 'เกิดข้อผิดพลาดในการบันทึก');
    } finally {
      setEditSubmitting(false);
    }
  };

  // ── Suspend / Activate (soft — ซ่อนจากรายการเท่านั้น) ──
  const submitStatusToggle = async () => {
    if (!statusTarget) return;
    const current = statusTarget.accountStatus || 'active';
    const next = current === 'suspended' ? 'active' : 'suspended';

    setStatusSubmitting(true);
    try {
      const res = await authFetch(`/api/members/${statusTarget.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ accountStatus: next })
      });
      const result = await res.json();
      if (!res.ok || !result.success) {
        throw new Error(result.error || 'ไม่สามารถเปลี่ยนสถานะได้');
      }
      await loadMembers();
      setStatusTarget(null);
      showSnackbar(next === 'suspended' ? 'ซ่อนสมาชิกจากรายการแล้ว' : 'แสดงสมาชิกในรายการแล้ว');
    } catch (err) {
      // ปิด confirm แล้วแจ้ง error ผ่าน snackbar
      setStatusTarget(null);
      showSnackbar(err.message || 'เกิดข้อผิดพลาด');
    } finally {
      setStatusSubmitting(false);
    }
  };

  return (
    <DashboardLayout>
      <Box sx={{ p: 1, pl: 1.5 }}>
        {/* Header */}
        <Box mb={3}>
          <Typography variant="h4" gutterBottom>
            จัดการสมาชิก
          </Typography>
          <Typography variant="body1" color="text.secondary">
            สมาชิก (MEMBER) ที่สมัครผ่านหน้าลงทะเบียนสาธารณะ
          </Typography>
        </Box>

        {/* Filter + Search */}
        <Card sx={{ mb: 3 }}>
          <CardContent>
            <Box display="flex" justifyContent="space-between" alignItems="center" gap={2} flexWrap="wrap">
              <Box display="flex" gap={1} flexWrap="wrap" alignItems="center">
                <Typography variant="body2" sx={{ mr: 1, fontWeight: 'medium' }}>
                  สถานะ:
                </Typography>
                {STATUS_FILTERS.map((f) => (
                  <Chip
                    key={f.value}
                    label={`${f.label} (${statusCount(f.value)})`}
                    color={statusFilter === f.value ? 'primary' : 'default'}
                    variant={statusFilter === f.value ? 'filled' : 'outlined'}
                    onClick={() => setStatusFilter(f.value)}
                    clickable
                    size="small"
                  />
                ))}
              </Box>
              <TextField
                placeholder="ค้นหาชื่อหรืออีเมล..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                size="small"
                sx={{ minWidth: 250 }}
                InputProps={{
                  startAdornment: (
                    <InputAdornment position="start">
                      <Search />
                    </InputAdornment>
                  )
                }}
              />
            </Box>
          </CardContent>
        </Card>

        {/* Table */}
        <Card>
          <CardContent>
            {error && (
              <Alert severity="error" sx={{ mb: 2 }}>
                {error}
              </Alert>
            )}

            {loading ? (
              <Box display="flex" justifyContent="center" p={3}>
                <Typography>กำลังโหลดข้อมูล...</Typography>
              </Box>
            ) : (
              <TableContainer>
                <Table>
                  <TableHead>
                    <TableRow>
                      <TableCell align="center" sx={{ width: 80 }}>ลำดับ</TableCell>
                      <TableCell>ชื่อ</TableCell>
                      <TableCell>อีเมล</TableCell>
                      <TableCell align="center">สถานะ</TableCell>
                      <TableCell>สมัครเมื่อ</TableCell>
                      <TableCell>เข้าสู่ระบบล่าสุด</TableCell>
                      <TableCell align="center">จัดการ</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {filteredMembers.map((member, index) => {
                      const status = member.accountStatus || 'active';
                      const suspended = status === 'suspended';
                      return (
                        <TableRow key={member.id} hover>
                          <TableCell align="center">
                            <Typography variant="body2" fontWeight="medium">
                              {index + 1}
                            </Typography>
                          </TableCell>
                          <TableCell>
                            <Box display="flex" alignItems="center" gap={2}>
                              <Avatar sx={{ bgcolor: 'primary.main' }}>
                                {(member.name || member.email)?.charAt(0)?.toUpperCase()}
                              </Avatar>
                              <Typography variant="body2" fontWeight="medium">
                                {member.name || 'ไม่ระบุชื่อ'}
                              </Typography>
                            </Box>
                          </TableCell>
                          <TableCell>
                            <Typography variant="body2">{member.email || '-'}</Typography>
                          </TableCell>
                          <TableCell align="center">
                            <Chip
                              label={suspended ? 'ซ่อนจากรายการ' : 'แสดงในรายการ'}
                              color={suspended ? 'default' : 'success'}
                              size="small"
                              variant={suspended ? 'outlined' : 'filled'}
                            />
                          </TableCell>
                          <TableCell>
                            <Typography variant="body2">{formatDate(member.createdAt)}</Typography>
                          </TableCell>
                          <TableCell>
                            <Typography variant="body2">{formatDate(member.lastLogin)}</Typography>
                          </TableCell>
                          <TableCell align="center">
                            <Box display="flex" gap={0.5} justifyContent="center">
                              <Tooltip title="แก้ไขชื่อ/อีเมล">
                                <IconButton size="small" onClick={() => openEdit(member)}>
                                  <Edit fontSize="small" />
                                </IconButton>
                              </Tooltip>
                              <Tooltip
                                title={
                                  suspended
                                    ? 'แสดงในรายการอีกครั้ง'
                                    : 'ซ่อนจากรายการ (ผู้ใช้ยังเข้าสู่ระบบได้ตามปกติ — ฟีเจอร์นี้แค่ซ่อนจากรายการ)'
                                }
                              >
                                <IconButton
                                  size="small"
                                  color={suspended ? 'success' : 'warning'}
                                  onClick={() => setStatusTarget(member)}
                                >
                                  {suspended ? <Visibility fontSize="small" /> : <VisibilityOff fontSize="small" />}
                                </IconButton>
                              </Tooltip>
                            </Box>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </TableContainer>
            )}

            {!loading && filteredMembers.length === 0 && !error && (
              <Box textAlign="center" py={3}>
                <Typography color="text.secondary">
                  {searchQuery || statusFilter !== 'all'
                    ? 'ไม่พบสมาชิกที่ค้นหา'
                    : 'ยังไม่มีสมาชิก'}
                </Typography>
              </Box>
            )}
          </CardContent>
        </Card>

        {/* Edit Dialog */}
        <Dialog open={editOpen} onClose={editSubmitting ? undefined : closeEdit} maxWidth="sm" fullWidth>
          <DialogTitle>แก้ไขข้อมูลสมาชิก</DialogTitle>
          <DialogContent>
            <Box sx={{ pt: 2 }}>
              <Alert severity="info" sx={{ mb: 2 }}>
                <Typography variant="body2">
                  การแก้ไขอีเมลจะอัปเดตทั้งบัญชีเข้าสู่ระบบและข้อมูลในระบบให้ตรงกัน
                </Typography>
              </Alert>
              {editError && (
                <Alert severity="error" sx={{ mb: 2 }}>
                  {editError}
                </Alert>
              )}
              <Grid container spacing={2}>
                <Grid item xs={12}>
                  <TextField
                    fullWidth
                    label="ชื่อ *"
                    value={editForm.name}
                    onChange={(e) => setEditForm((p) => ({ ...p, name: e.target.value }))}
                    error={!!editErrors.name}
                    helperText={editErrors.name}
                    disabled={editSubmitting}
                  />
                </Grid>
                <Grid item xs={12}>
                  <TextField
                    fullWidth
                    label="อีเมล *"
                    type="email"
                    value={editForm.email}
                    onChange={(e) => setEditForm((p) => ({ ...p, email: e.target.value }))}
                    error={!!editErrors.email}
                    helperText={editErrors.email}
                    disabled={editSubmitting}
                  />
                </Grid>
              </Grid>
            </Box>
          </DialogContent>
          <DialogActions>
            <Button onClick={closeEdit} disabled={editSubmitting}>
              ยกเลิก
            </Button>
            <Button
              variant="contained"
              onClick={submitEdit}
              disabled={editSubmitting}
              startIcon={editSubmitting ? <CircularProgress size={20} /> : null}
            >
              {editSubmitting ? 'กำลังบันทึก...' : 'บันทึก'}
            </Button>
          </DialogActions>
        </Dialog>

        {/* Suspend/Activate confirm dialog */}
        <Dialog open={!!statusTarget} onClose={statusSubmitting ? undefined : () => setStatusTarget(null)} maxWidth="xs" fullWidth>
          <DialogTitle>
            {statusTarget && (statusTarget.accountStatus || 'active') === 'suspended'
              ? 'แสดงสมาชิกในรายการ'
              : 'ซ่อนสมาชิกจากรายการ'}
          </DialogTitle>
          <DialogContent>
            {statusTarget && (statusTarget.accountStatus || 'active') === 'suspended' ? (
              <Typography variant="body2">
                ต้องการแสดง <strong>{statusTarget?.name || statusTarget?.email}</strong> ในรายการอีกครั้งใช่หรือไม่?
              </Typography>
            ) : (
              <>
                <Typography variant="body2" gutterBottom>
                  ต้องการซ่อน <strong>{statusTarget?.name || statusTarget?.email}</strong> จากรายการใช่หรือไม่?
                </Typography>
                <Alert severity="warning" sx={{ mt: 1 }}>
                  <Typography variant="body2">
                    ผู้ใช้ยังเข้าสู่ระบบได้ตามปกติ — ฟีเจอร์นี้แค่ซ่อนออกจากรายการเท่านั้น ไม่ได้บล็อกการเข้าสู่ระบบ
                  </Typography>
                </Alert>
              </>
            )}
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setStatusTarget(null)} disabled={statusSubmitting}>
              ยกเลิก
            </Button>
            <Button
              variant="contained"
              color="warning"
              onClick={submitStatusToggle}
              disabled={statusSubmitting}
              startIcon={statusSubmitting ? <CircularProgress size={20} /> : null}
            >
              {statusSubmitting ? 'กำลังดำเนินการ...' : 'ยืนยัน'}
            </Button>
          </DialogActions>
        </Dialog>

        <Snackbar
          open={snackbar.open}
          autoHideDuration={4000}
          onClose={() => setSnackbar({ open: false, message: '' })}
          message={snackbar.message}
          anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
        />
      </Box>
    </DashboardLayout>
  );
}

export default function MembersPage() {
  return (
    <ProtectedRoute requiredRoles={[USER_ROLES.ADMIN]}>
      <MembersPageContent />
    </ProtectedRoute>
  );
}
