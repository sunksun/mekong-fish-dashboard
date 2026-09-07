'use client';

import { useEffect, useState, useCallback } from 'react';
import { Alert, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Typography, Card, CardContent } from '@mui/material';
import { authFetch } from '@/lib/api-client';

export default function RecordsTrashDialog({ open, onClose, onRestored }) {
  const [items, setItems] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [loading, setLoading] = useState(false);
  const [restoring, setRestoring] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(async (after = null) => {
    setLoading(true);
    setError('');
    try {
      const response = await authFetch(`/api/fishing-records/trash${after ? `?cursor=${encodeURIComponent(after)}` : ''}`);
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error || 'โหลดถังขยะไม่สำเร็จ');
      setItems(previous => after ? [...previous, ...result.data] : result.data);
      setCursor(result.nextCursor);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    if (open) { setItems([]); setCursor(null); load(); }
  }, [open, load]);
  const restore = async id => {
    setRestoring(id);
    setError('');
    try {
      const response = await authFetch(`/api/fishing-records/trash/${encodeURIComponent(id)}/restore`, { method: 'POST' });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error || 'กู้คืนไม่สำเร็จ');
      onRestored();
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setRestoring(null);
    }
  };
  const busy = loading || Boolean(restoring);
  return (
    <Dialog open={open} onClose={busy ? undefined : onClose} fullWidth maxWidth="sm">
      <DialogTitle>ถังขยะรายการจับปลา</DialogTitle>
      <DialogContent>
        <Alert severity="info" sx={{ mb: 2 }}>รายการในถังขยะไม่รวมในสถิติและรายงาน ข้อมูลและรูปภาพยังเก็บไว้ ไม่มีการลบถาวรอัตโนมัติ</Alert>
        {error && <Alert severity="error" action={<Button color="inherit" disabled={busy} onClick={() => load()}>ลองใหม่</Button>} sx={{ mb: 2 }}>{error}</Alert>}
        <Stack spacing={1}>
          {items.map(item => (
            <Card key={item.id} variant="outlined"><CardContent>
              <Typography fontWeight="bold">{item.fisherName || 'ไม่พบบัญชีชาวประมง'}</Typography>
              <Typography variant="body2">{item.spotName || 'ไม่ระบุสถานที่'} · {item.totalWeight} กก.</Typography>
              <Typography variant="body2">วันที่จับ: {item.catchDate ? new Date(item.catchDate).toLocaleDateString('th-TH', { timeZone: 'Asia/Bangkok' }) : '-'}</Typography>
              <Typography variant="caption" display="block">ย้ายเข้าถังขยะ: {item.deletedAt ? new Date(item.deletedAt).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok' }) : '-'}</Typography>
              <Typography variant="caption" sx={{ overflowWrap: 'anywhere' }}>รหัส: {item.id}</Typography>
              <Button disabled={busy} onClick={() => restore(item.id)}>{restoring === item.id ? 'กำลังกู้คืน...' : 'กู้คืนรายการ'}</Button>
            </CardContent></Card>
          ))}
          {!loading && !error && items.length === 0 && <Typography>ไม่มีรายการในถังขยะ</Typography>}
          {loading && <CircularProgress size={24} aria-label="กำลังโหลดถังขยะ" />}
          {cursor && <Button disabled={busy} onClick={() => load(cursor)}>โหลดรายการเพิ่มเติม</Button>}
        </Stack>
      </DialogContent>
      <DialogActions><Button disabled={busy} onClick={onClose}>ปิด</Button></DialogActions>
    </Dialog>
  );
}
