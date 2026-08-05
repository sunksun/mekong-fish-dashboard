'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import {
  Typography,
  Card,
  CardContent,
  Box,
  Grid,
  TextField,
  Button,
  IconButton,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  FormHelperText,
  Alert,
  CircularProgress,
  Breadcrumbs,
  Link as MuiLink,
  Divider
} from '@mui/material';
import { Save, Cancel, NavigateNext, Add, Delete, PhotoCamera } from '@mui/icons-material';
import Link from 'next/link';
import DashboardLayout from '@/components/Layout/DashboardLayout';
import { db, storage } from '@/lib/firebase';
import { collection, getDocs } from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { authFetch } from '@/lib/api-client';
import { useAuth } from '@/contexts/AuthContext';
import { USER_ROLES, WATER_SOURCES } from '@/types';

// แหล่งที่มาของข้อมูลการจับปลา (ไม่ใช่การจับภาคสนามผ่านมือถือ)
// ค่าที่ส่งต้องตรงกับ WEB_SOURCE_MAP ใน POST /api/fishing-records
const SAMPLE_SOURCE_OPTIONS = [
  { value: 'field', label: 'จับได้เอง (ภาคสนาม)' },
  { value: 'market', label: 'ซื้อจากตลาดปลาในชุมชน' },
  { value: 'restaurant', label: 'รวบรวมจากร้านอาหารในท้องถิ่น' },
  { value: 'facebook', label: 'เพจ Facebook' }
];

const WATER_SOURCE_OPTIONS = [
  { value: WATER_SOURCES.MAIN_RIVER, label: 'แม่น้ำหลัก' },
  { value: WATER_SOURCES.TRIBUTARY, label: 'ลำน้ำสาขา' },
  { value: WATER_SOURCES.POND, label: 'บึง/หนอง' },
  { value: WATER_SOURCES.LAKE, label: 'ทะเลสาบ' }
];

// photoFile = File object ที่รอ upload หลัง POST · photoPreview = object URL สำหรับ preview
const emptyFishRow = () => ({ name: '', count: '', weight: '', price: '', photoFile: null, photoPreview: '' });

export default function NewFishingRecordPage() {
  const router = useRouter();
  const { hasAnyRole } = useAuth();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [fishingSpots, setFishingSpots] = useState([]);
  const [speciesNames, setSpeciesNames] = useState([]);

  const canEdit = hasAnyRole([USER_ROLES.ADMIN, USER_ROLES.RESEARCHER]);

  const [form, setForm] = useState({
    date: '',
    sampleSource: 'market',
    waterSource: '',
    gearName: '',
    fisherName: '',
    fishingSpotId: '',
    fishingSpotName: '',
    notes: ''
  });

  const [fishList, setFishList] = useState([emptyFishRow()]);

  // โหลดจุดจับปลา (dropdown) — pattern เดียวกับ /fish-species/add
  useEffect(() => {
    const loadSpots = async () => {
      try {
        const snap = await getDocs(collection(db, 'fishingSpots'));
        const spots = snap.docs
          .map(d => ({ id: d.id, ...d.data() }))
          .filter(s => s.status === 'active')
          .sort((a, b) => (a.spotName || '').localeCompare(b.spotName || '', 'th'));
        setFishingSpots(spots);
      } catch (err) {
        console.error('Error loading fishing spots:', err);
      }
    };
    loadSpots();
  }, []);

  // โหลดชื่อปลาจาก catalog fish_species สำหรับ autocomplete (datalist)
  useEffect(() => {
    const loadSpecies = async () => {
      try {
        const snap = await getDocs(collection(db, 'fish_species'));
        const names = new Set();
        snap.forEach(d => {
          const data = d.data();
          [data.thai_name, data.common_name_thai, data.local_name]
            .filter(Boolean)
            .forEach(n => names.add(n.toString().trim()));
        });
        setSpeciesNames(Array.from(names).sort((a, b) => a.localeCompare(b, 'th')));
      } catch (err) {
        console.error('Error loading fish species:', err);
      }
    };
    loadSpecies();
  }, []);

  const handleField = (field) => (event) => {
    setForm({ ...form, [field]: event.target.value });
  };

  const handleSpotChange = (event) => {
    const spotId = event.target.value;
    const spot = fishingSpots.find(s => s.id === spotId);
    setForm({ ...form, fishingSpotId: spotId, fishingSpotName: spot?.spotName || '' });
  };

  const handleFishChange = (index, field) => (event) => {
    const next = [...fishList];
    next[index] = { ...next[index], [field]: event.target.value };
    setFishList(next);
  };

  // เลือกรูปต่อแถว — validate ฝั่ง client เหมือน pattern เดิม (image only + <=5MB)
  // ยังไม่ upload ตอนนี้ เก็บ File ไว้ preview แล้ว upload หลัง POST (flow A)
  const handlePhotoSelect = (index) => (event) => {
    const file = event.target.files?.[0];
    event.target.value = ''; // reset ให้เลือกไฟล์เดิมซ้ำได้
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('กรุณาเลือกไฟล์รูปภาพเท่านั้น');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('ขนาดไฟล์ต้องไม่เกิน 5MB');
      return;
    }
    const next = [...fishList];
    if (next[index].photoPreview) URL.revokeObjectURL(next[index].photoPreview);
    next[index] = { ...next[index], photoFile: file, photoPreview: URL.createObjectURL(file) };
    setFishList(next);
  };

  const removePhoto = (index) => {
    const next = [...fishList];
    if (next[index].photoPreview) URL.revokeObjectURL(next[index].photoPreview);
    next[index] = { ...next[index], photoFile: null, photoPreview: '' };
    setFishList(next);
  };

  const addFishRow = () => setFishList([...fishList, emptyFishRow()]);

  const removeFishRow = (index) => {
    if (fishList.length === 1) return; // เก็บอย่างน้อย 1 แถวไว้เสมอ
    const row = fishList[index];
    if (row.photoPreview) URL.revokeObjectURL(row.photoPreview);
    setFishList(fishList.filter((_, i) => i !== index));
  };

  // ตรวจ client-side ให้ตรงกับ server (name ไม่ว่าง, ห้ามติดลบ, ต้องมี count หรือ weight >0)
  const validate = () => {
    if (!form.date) return 'กรุณาระบุวันที่จับปลา';
    if (!SAMPLE_SOURCE_OPTIONS.some(o => o.value === form.sampleSource)) {
      return 'กรุณาเลือกแหล่งที่มา';
    }

    const cleaned = [];
    for (const fish of fishList) {
      const name = (fish.name || '').trim();
      // ข้ามแถวว่างสนิท (ไม่กรอกอะไรเลย) เพื่อให้ผู้ใช้เผลอเพิ่มแถวได้
      const isEmpty = !name && !fish.count && !fish.weight && !fish.price;
      if (isEmpty) continue;

      if (!name) return 'ทุกรายการปลาต้องมีชื่อปลา';
      const count = parseInt(fish.count) || 0;
      const weight = parseFloat(fish.weight) || 0;
      const price = parseFloat(fish.price) || 0;
      if (count < 0 || weight < 0 || price < 0) {
        return `รายการ "${name}" มีค่าติดลบไม่ได้`;
      }
      if (count <= 0 && weight <= 0) {
        return `รายการ "${name}" ต้องระบุจำนวนหรือน้ำหนัก`;
      }
      // แนบ photoFile ไว้ชั่วคราวเพื่อ map upload หลัง POST (จะ strip ก่อนส่ง)
      cleaned.push({ name, count, weight, price, photoFile: fish.photoFile || null });
    }

    if (cleaned.length === 0) return 'ต้องมีรายการปลาอย่างน้อย 1 รายการ';
    return { cleaned };
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    const result = validate();
    if (typeof result === 'string') {
      setError(result);
      return;
    }

    // <input type="date"> .value เป็น ISO "YYYY-MM-DD" ปี ค.ศ. เสมอตาม HTML spec
    // (แม้ browser จะ "แสดง" เป็น พ.ศ. ตาม locale ไทยก็ตาม) → ใช้ค่าตรงๆ ไม่ต้องแปลงปี
    // สร้างเป็น 12:00 น. local เพื่อกัน timezone เลื่อนวันข้ามเขต (ไม่ใช้ new Date("YYYY-MM-DD") ที่ตีความ UTC)
    const [yy, mm, dd] = form.date.split('-').map(Number);
    // guard: ปฏิเสธปีที่ผิดช่วงชัดเจน (เช่น input คืนค่าแปลกในบาง environment)
    // แทนที่จะเก็บวันที่เพี้ยนเงียบๆ — ถ้าเป็น พ.ศ. หลุดมา (>2400) หรือค่าเพี้ยน จะ error ทันที
    const currentYear = new Date().getFullYear();
    if (!yy || yy < 2000 || yy > currentYear + 1) {
      setError(`ปีของวันที่จับไม่ถูกต้อง (${yy}) — กรุณาเลือกวันที่ใหม่`);
      return;
    }
    const catchDate = new Date(yy, mm - 1, dd, 12, 0, 0);

    // strip photoFile ออกจาก payload (ไม่ serialize / ไม่ส่งให้ server) — เก็บ File แยกไว้ upload ทีหลัง
    const photoFiles = result.cleaned.map(f => f.photoFile); // index ตรงกับ fishList
    const payload = {
      date: catchDate.toISOString(),
      sampleSource: form.sampleSource,
      fishList: result.cleaned.map(({ name, count, weight, price }) => ({ name, count, weight, price }))
    };
    if (form.waterSource) payload.waterSource = form.waterSource;
    if (form.gearName.trim()) payload.fishingGear = { name: form.gearName.trim() };
    if (form.fisherName.trim()) payload.fisherInfo = { name: form.fisherName.trim() };
    if (form.notes.trim()) payload.notes = form.notes.trim();
    if (form.fishingSpotName) {
      payload.fishingSpotName = form.fishingSpotName;
      payload.fishingSpotId = form.fishingSpotId;
    }

    setLoading(true);
    try {
      // 1) POST สร้าง record ก่อน — ได้ id + fishList ที่ server normalize แล้ว
      const res = await authFetch('/api/fishing-records', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || data.message || 'บันทึกไม่สำเร็จ');
      }

      // 2) ถ้ามีรูปแนบ — upload ทุกไฟล์แบบขนานเข้า path fishing-records/{id}/ แล้ว PATCH ครั้งเดียว
      const recordId = data.id;
      const hasPhotos = photoFiles.some(Boolean);
      if (hasPhotos) {
        try {
          const uploads = photoFiles.map(async (file, i) => {
            if (!file) return null;
            const ext = file.name.split('.').pop();
            const path = `fishing-records/${recordId}/fish_${i}_${Date.now()}.${ext}`;
            await uploadBytes(ref(storage, path), file);
            return { i, url: await getDownloadURL(ref(storage, path)) };
          });
          const results = await Promise.all(uploads);

          // ใช้ fishList จาก POST response เป็นฐาน (source of truth) แล้วเติม photo URL
          const patchedFishList = (data.fishList || []).map(item => ({ ...item }));
          results.forEach(r => {
            if (r && patchedFishList[r.i]) patchedFishList[r.i].photo = r.url;
          });

          // ส่งแค่ fishList (ไม่ส่ง fishData) เลี่ยง length-match check ใน PATCH
          const patchRes = await authFetch(`/api/fishing-records/${recordId}`, {
            method: 'PATCH',
            body: JSON.stringify({ fishList: patchedFishList })
          });
          const patchData = await patchRes.json();
          if (!patchRes.ok || !patchData.success) {
            throw new Error(patchData.error || 'แนบรูปไม่สำเร็จ');
          }
        } catch (photoErr) {
          // record ถูกสร้างแล้ว (photo optional) — แจ้งเตือนแต่ยัง redirect ไม่ให้ข้อมูลหาย
          console.error('Error attaching photos:', photoErr);
          setError('บันทึกข้อมูลสำเร็จ แต่แนบรูปไม่สำเร็จ: ' + photoErr.message);
          setTimeout(() => router.push('/fishing/records'), 2500);
          return;
        }
      }

      setSuccess(true);
      setTimeout(() => router.push('/fishing/records'), 1500);
    } catch (err) {
      console.error('Error creating fishing record:', err);
      setError('เกิดข้อผิดพลาด: ' + err.message);
      setLoading(false);
    }
  };

  if (!canEdit) {
    return (
      <DashboardLayout>
        <Box sx={{ p: 3 }}>
          <Alert severity="error">คุณไม่มีสิทธิ์ในการบันทึกการจับปลา</Alert>
        </Box>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout>
      <Box sx={{ p: 3 }}>
        <Breadcrumbs separator={<NavigateNext fontSize="small" />} sx={{ mb: 3 }}>
          <MuiLink component={Link} href="/dashboard" underline="hover" color="inherit">
            หน้าหลัก
          </MuiLink>
          <MuiLink component={Link} href="/fishing/records" underline="hover" color="inherit">
            บันทึกการจับปลา
          </MuiLink>
          <Typography color="text.primary">บันทึกการจับปลาใหม่</Typography>
        </Breadcrumbs>

        <Box sx={{ mb: 3 }}>
          <Typography variant="h4" fontWeight="bold" gutterBottom>
            บันทึกการจับปลาใหม่
          </Typography>
          <Typography variant="body1" color="text.secondary">
            สำหรับบันทึกข้อมูลการจับปลาจากตลาด ร้านอาหาร หรือเพจ Facebook
            (ข้อมูลจากมือถือชาวประมงบันทึกผ่านแอปโดยตรง)
          </Typography>
        </Box>

        {success && (
          <Alert severity="success" sx={{ mb: 3 }}>
            บันทึกข้อมูลสำเร็จ! กำลังกลับไปหน้ารายการ...
          </Alert>
        )}
        {error && (
          <Alert severity="error" sx={{ mb: 3 }} onClose={() => setError('')}>
            {error}
          </Alert>
        )}

        <Card>
          <CardContent>
            <Box component="form" onSubmit={handleSubmit}>
              <Grid container spacing={3}>
                {/* ข้อมูลการบันทึก */}
                <Grid size={{ xs: 12 }}>
                  <Typography variant="h6" fontWeight="bold" gutterBottom>
                    ข้อมูลการบันทึก
                  </Typography>
                </Grid>

                <Grid size={{ xs: 12, md: 6 }}>
                  <TextField
                    fullWidth
                    required
                    type="date"
                    label="วันที่จับปลา"
                    value={form.date}
                    onChange={handleField('date')}
                    InputLabelProps={{ shrink: true }}
                  />
                </Grid>

                <Grid size={{ xs: 12, md: 6 }}>
                  <FormControl fullWidth required>
                    <InputLabel>แหล่งที่มา</InputLabel>
                    <Select
                      value={form.sampleSource}
                      label="แหล่งที่มา"
                      onChange={handleField('sampleSource')}
                    >
                      {SAMPLE_SOURCE_OPTIONS.map(o => (
                        <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>
                      ))}
                    </Select>
                    <FormHelperText>ที่มาของข้อมูลการจับปลาชุดนี้</FormHelperText>
                  </FormControl>
                </Grid>

                <Grid size={{ xs: 12, md: 6 }}>
                  <FormControl fullWidth>
                    <InputLabel>แหล่งน้ำ</InputLabel>
                    <Select
                      value={form.waterSource}
                      label="แหล่งน้ำ"
                      onChange={handleField('waterSource')}
                    >
                      <MenuItem value=""><em>ไม่ระบุ</em></MenuItem>
                      {WATER_SOURCE_OPTIONS.map(o => (
                        <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                </Grid>

                <Grid size={{ xs: 12, md: 6 }}>
                  <FormControl fullWidth>
                    <InputLabel>จุดจับปลา</InputLabel>
                    <Select
                      value={form.fishingSpotId}
                      label="จุดจับปลา"
                      onChange={handleSpotChange}
                    >
                      <MenuItem value=""><em>ไม่ระบุ</em></MenuItem>
                      {fishingSpots.map(spot => (
                        <MenuItem key={spot.id} value={spot.id}>{spot.spotName}</MenuItem>
                      ))}
                    </Select>
                    <FormHelperText>จุดจับปลาจากระบบ (ถ้ามี)</FormHelperText>
                  </FormControl>
                </Grid>

                <Grid size={{ xs: 12, md: 6 }}>
                  <TextField
                    fullWidth
                    label="เครื่องมือที่ใช้"
                    value={form.gearName}
                    onChange={handleField('gearName')}
                    placeholder="เช่น อวน, เบ็ด"
                  />
                </Grid>

                <Grid size={{ xs: 12, md: 6 }}>
                  <TextField
                    fullWidth
                    label="ชื่อผู้ให้ข้อมูล / แหล่งขาย"
                    value={form.fisherName}
                    onChange={handleField('fisherName')}
                    placeholder="เช่น ร้านป้าสมทรง, ตลาดเช้าเชียงคาน"
                    helperText="ชื่อผู้ขาย/ผู้ให้ข้อมูล (ไม่ใช่ชาวประมงในระบบ)"
                  />
                </Grid>

                {/* รายการปลา */}
                <Grid size={{ xs: 12 }}>
                  <Divider sx={{ my: 1 }} />
                  <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mt: 1 }}>
                    <Typography variant="h6" fontWeight="bold">
                      รายการปลา
                    </Typography>
                    <Button startIcon={<Add />} onClick={addFishRow} size="small">
                      เพิ่มรายการ
                    </Button>
                  </Box>
                  <Typography variant="body2" color="text.secondary">
                    ต้องมีอย่างน้อย 1 รายการ · แต่ละรายการต้องระบุจำนวนหรือน้ำหนัก ·
                    ไม่กรอกราคา = ไม่คิดมูลค่าสำหรับรายการนั้น
                  </Typography>
                </Grid>

                {/* datalist สำหรับ autocomplete ชื่อปลาจาก catalog */}
                <datalist id="species-name-list">
                  {speciesNames.map(n => <option key={n} value={n} />)}
                </datalist>

                {fishList.map((fish, index) => (
                  <Grid size={{ xs: 12 }} key={index}>
                    <Grid container spacing={2} alignItems="flex-start">
                      <Grid size={{ xs: 12, sm: 4 }}>
                        <TextField
                          fullWidth
                          size="small"
                          label="ชื่อปลา"
                          value={fish.name}
                          onChange={handleFishChange(index, 'name')}
                          inputProps={{ list: 'species-name-list' }}
                          placeholder="เช่น ปลาบึก"
                        />
                      </Grid>
                      <Grid size={{ xs: 6, sm: 2 }}>
                        <TextField
                          fullWidth
                          size="small"
                          type="number"
                          label="จำนวน (ตัว)"
                          value={fish.count}
                          onChange={handleFishChange(index, 'count')}
                          inputProps={{ min: 0 }}
                        />
                      </Grid>
                      <Grid size={{ xs: 6, sm: 2 }}>
                        <TextField
                          fullWidth
                          size="small"
                          type="number"
                          label="น้ำหนัก (กก.)"
                          value={fish.weight}
                          onChange={handleFishChange(index, 'weight')}
                          inputProps={{ min: 0, step: 'any' }}
                        />
                      </Grid>
                      <Grid size={{ xs: 6, sm: 3 }}>
                        <TextField
                          fullWidth
                          size="small"
                          type="number"
                          label="ราคา (บาท/กก.)"
                          value={fish.price}
                          onChange={handleFishChange(index, 'price')}
                          inputProps={{ min: 0, step: 'any' }}
                        />
                      </Grid>
                      <Grid size={{ xs: 6, sm: 1 }}>
                        <IconButton
                          color="error"
                          onClick={() => removeFishRow(index)}
                          disabled={fishList.length === 1}
                          aria-label="ลบรายการ"
                        >
                          <Delete />
                        </IconButton>
                      </Grid>

                      {/* แนบรูป (optional) — preview ก่อน upload หลัง submit */}
                      <Grid size={{ xs: 12 }}>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
                          <Button
                            component="label"
                            size="small"
                            variant="outlined"
                            startIcon={<PhotoCamera />}
                          >
                            {fish.photoPreview ? 'เปลี่ยนรูป' : 'แนบรูป'}
                            <input
                              type="file"
                              accept="image/*"
                              hidden
                              onChange={handlePhotoSelect(index)}
                            />
                          </Button>
                          {fish.photoPreview && (
                            <>
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={fish.photoPreview}
                                alt="ตัวอย่างรูปปลา"
                                style={{ height: 48, width: 48, objectFit: 'cover', borderRadius: 4, border: '1px solid #ddd' }}
                              />
                              <Button size="small" color="error" onClick={() => removePhoto(index)}>
                                ลบรูป
                              </Button>
                            </>
                          )}
                        </Box>
                      </Grid>
                    </Grid>
                    <Divider sx={{ mt: 2 }} />
                  </Grid>
                ))}

                {/* หมายเหตุ */}
                <Grid size={{ xs: 12 }}>
                  <TextField
                    fullWidth
                    multiline
                    rows={3}
                    label="หมายเหตุ"
                    value={form.notes}
                    onChange={handleField('notes')}
                  />
                </Grid>

                {/* Buttons */}
                <Grid size={{ xs: 12 }}>
                  <Box sx={{ display: 'flex', gap: 2, justifyContent: 'flex-end', mt: 2 }}>
                    <Button
                      variant="outlined"
                      startIcon={<Cancel />}
                      onClick={() => router.push('/fishing/records')}
                      disabled={loading}
                    >
                      ยกเลิก
                    </Button>
                    <Button
                      type="submit"
                      variant="contained"
                      startIcon={loading ? <CircularProgress size={20} /> : <Save />}
                      disabled={loading}
                    >
                      {loading ? 'กำลังบันทึก...' : 'บันทึกข้อมูล'}
                    </Button>
                  </Box>
                </Grid>
              </Grid>
            </Box>
          </CardContent>
        </Card>
      </Box>
    </DashboardLayout>
  );
}
