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
  Divider,
  Autocomplete
} from '@mui/material';
import { Save, Cancel, NavigateNext, Add, Delete, PhotoCamera } from '@mui/icons-material';
import Link from 'next/link';
import DashboardLayout from '@/components/Layout/DashboardLayout';
import { db, storage } from '@/lib/firebase';
import { collection, doc, getDocs } from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL, deleteObject } from 'firebase/storage';
import { authFetch } from '@/lib/api-client';
import { useAuth } from '@/contexts/AuthContext';
import { USER_ROLES } from '@/types';
import {
  FISHING_RECORD_WATER_SOURCES,
  MIN_FISHING_RECORD_DATE,
  buildFishSpeciesOptions,
  getThailandTodayDateKey,
  parseFishLengthRange,
  parseThailandCatchDate,
  validateFishingRecordDataset,
} from '@/lib/fishing-record-create';
import { RESEARCH_DATASET } from '@/lib/research-period';

// แหล่งที่มาของข้อมูลการจับปลา (ไม่ใช่การจับภาคสนามผ่านมือถือ)
// ค่าที่ส่งต้องตรงกับ WEB_SOURCE_MAP ใน POST /api/fishing-records
const SAMPLE_SOURCE_OPTIONS = [
  { value: 'field', label: 'จับได้เอง (ภาคสนาม)' },
  { value: 'market', label: 'ซื้อจากตลาดปลาในชุมชน' },
  { value: 'restaurant', label: 'รวบรวมจากร้านอาหารในท้องถิ่น' },
  { value: 'facebook', label: 'เพจ Facebook' }
];

// photoFile = File object ที่รอ upload ก่อนสร้าง record · photoPreview = object URL สำหรับ preview
const emptyFishRow = () => ({
  speciesId: '',
  name: '',
  localName: '',
  count: '',
  weight: '',
  minLength: '',
  maxLength: '',
  price: '',
  photoFile: null,
  photoPreview: '',
});

export default function NewFishingRecordPage() {
  const router = useRouter();
  const { hasAnyRole } = useAuth();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [fishingSpots, setFishingSpots] = useState([]);
  const [speciesOptions, setSpeciesOptions] = useState([]);
  const [speciesLoading, setSpeciesLoading] = useState(true);
  const [speciesLoadError, setSpeciesLoadError] = useState('');

  const canEdit = hasAnyRole([USER_ROLES.ADMIN, USER_ROLES.RESEARCHER]);

  const [form, setForm] = useState({
    date: '',
    studyDataset: RESEARCH_DATASET.PRIMARY,
    sampleSource: '',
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
        setSpeciesOptions(buildFishSpeciesOptions(snap.docs.map(d => ({ id: d.id, ...d.data() }))));
      } catch (err) {
        console.error('Error loading fish species:', err);
        setSpeciesLoadError('ไม่สามารถโหลดรายชื่อปลาจากฐานข้อมูลได้ กรุณาลองใหม่');
      } finally {
        setSpeciesLoading(false);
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

  const handleFishSpeciesChange = (index, option) => {
    const next = [...fishList];
    next[index] = {
      ...next[index],
      speciesId: option?.id || '',
      name: option?.thaiName || '',
      localName: option?.localName || '',
    };
    setFishList(next);
  };

  // เลือกรูปต่อแถว — validate ฝั่ง client เหมือน pattern เดิม (image only + <=5MB)
  // ยังไม่ upload ตอนนี้ เก็บ File ไว้ preview แล้ว upload พร้อมขั้นตอน submit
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
    const datasetValidation = validateFishingRecordDataset(form.date, form.studyDataset);
    if (!datasetValidation.ok) return datasetValidation.error;
    if (!SAMPLE_SOURCE_OPTIONS.some(o => o.value === form.sampleSource)) {
      return 'กรุณาเลือกแหล่งที่มา';
    }
    if (!FISHING_RECORD_WATER_SOURCES.includes(form.waterSource)) {
      return 'กรุณาเลือกแหล่งน้ำ';
    }

    const cleaned = [];
    for (const fish of fishList) {
      const name = (fish.name || '').trim();
      // ข้ามแถวว่างสนิท (ไม่กรอกอะไรเลย) เพื่อให้ผู้ใช้เผลอเพิ่มแถวได้
      const isEmpty = !fish.speciesId && !name && !fish.count && !fish.weight && !fish.minLength && !fish.maxLength && !fish.price;
      if (isEmpty) continue;

      if (!fish.speciesId || !name) return 'กรุณาเลือกชื่อปลาจากฐานข้อมูล';
      const count = parseInt(fish.count) || 0;
      const weight = parseFloat(fish.weight) || 0;
      const price = parseFloat(fish.price) || 0;
      const lengthRange = parseFishLengthRange(fish.minLength, fish.maxLength);
      if (!lengthRange.ok) return `รายการ "${name}": ${lengthRange.error}`;
      if (count < 0 || weight < 0 || price < 0) {
        return `รายการ "${name}" มีค่าติดลบไม่ได้`;
      }
      if (count <= 0 && weight <= 0) {
        return `รายการ "${name}" ต้องระบุจำนวนหรือน้ำหนัก`;
      }
      // แนบ photoFile ไว้ชั่วคราวเพื่อ map upload หลัง POST (จะ strip ก่อนส่ง)
      cleaned.push({
        speciesId: fish.speciesId,
        name,
        localName: (fish.localName || '').trim(),
        count,
        weight,
        minLength: lengthRange.minLength,
        maxLength: lengthRange.maxLength,
        price,
        photoFile: fish.photoFile || null,
      });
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

    // HTML date value is Gregorian YYYY-MM-DD even when the Thai UI displays BE.
    // Convert it to noon in Thailand so the selected calendar day never shifts.
    const parsedDate = parseThailandCatchDate(form.date);
    if (!parsedDate.ok) {
      setError(parsedDate.error);
      return;
    }

    const recordId = doc(collection(db, 'fishingRecords')).id;
    const uploadedRefs = [];
    const cleanupUploads = async () => {
      await Promise.allSettled(uploadedRefs.map(storageRef => deleteObject(storageRef)));
    };

    const payload = { recordId, date: form.date, sampleSource: form.sampleSource, studyDataset: form.studyDataset };
    payload.waterSource = form.waterSource;
    if (form.gearName.trim()) payload.fishingGear = { name: form.gearName.trim() };
    if (form.fisherName.trim()) payload.fisherInfo = { name: form.fisherName.trim() };
    if (form.notes.trim()) payload.notes = form.notes.trim();
    if (form.fishingSpotName) {
      payload.fishingSpotName = form.fishingSpotName;
      payload.fishingSpotId = form.fishingSpotId;
    }

    setLoading(true);
    try {
      // Upload first to a web-only protected path. If any upload fails, remove
      // successful uploads and do not create a partial fishing record.
      const uploadResults = await Promise.allSettled(result.cleaned.map(async (fish, index) => {
        if (!fish.photoFile) return null;
        const extension = fish.photoFile.name.split('.').pop()?.toLowerCase() || 'jpg';
        const storageRef = ref(storage, `web-fishing-records/${recordId}/fish_${index}.${extension}`);
        await uploadBytes(storageRef, fish.photoFile);
        uploadedRefs.push(storageRef);
        return getDownloadURL(storageRef);
      }));

      const failedUpload = uploadResults.find(resultItem => resultItem.status === 'rejected');
      if (failedUpload) {
        throw new Error(`แนบรูปไม่สำเร็จ: ${failedUpload.reason?.message || 'ไม่สามารถอัปโหลดรูปได้'}`);
      }

      payload.fishList = result.cleaned.map(({ speciesId, name, localName, count, weight, minLength, maxLength, price }, index) => ({
        speciesId,
        name,
        ...(localName ? { localName } : {}),
        count,
        weight,
        ...(minLength !== null ? { minLength } : {}),
        ...(maxLength !== null ? { maxLength } : {}),
        price,
        ...(uploadResults[index]?.value ? { photo: uploadResults[index].value } : {}),
      }));

      // Create the Firestore record once, with every uploaded photo URL included.
      const res = await authFetch('/api/fishing-records', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || data.message || 'บันทึกไม่สำเร็จ');
      }

      setSuccess(true);
      setTimeout(() => router.push('/fishing/records'), 1500);
    } catch (err) {
      await cleanupUploads();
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
        {speciesLoadError && (
          <Alert severity="error" sx={{ mb: 3 }}>
            {speciesLoadError}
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
                  <FormControl fullWidth required>
                    <InputLabel>ชุดข้อมูลการวิจัย</InputLabel>
                    <Select
                      value={form.studyDataset}
                      label="ชุดข้อมูลการวิจัย"
                      onChange={handleField('studyDataset')}
                    >
                      <MenuItem value={RESEARCH_DATASET.PRIMARY}>ข้อมูลหลักปี 2569</MenuItem>
                      <MenuItem value={RESEARCH_DATASET.HISTORICAL}>ข้อมูลย้อนหลังเพื่ออ้างอิง</MenuItem>
                    </Select>
                    <FormHelperText>ข้อมูลย้อนหลังจะไม่ถูกรวมในกราฟ รายงาน และ GIS หลัก</FormHelperText>
                  </FormControl>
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
                    inputProps={{
                      min: MIN_FISHING_RECORD_DATE,
                      max: getThailandTodayDateKey(),
                    }}
                    helperText={form.studyDataset === RESEARCH_DATASET.PRIMARY
                      ? 'ข้อมูลหลักเลือกวันที่ในปี 2569 ถึงวันนี้ · เวลาไทย'
                      : 'ข้อมูลย้อนหลังเลือกได้ตั้งแต่ 1 ม.ค. 2565 ถึงวันนี้ · เวลาไทย'}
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
                      <MenuItem value="" disabled><em>กรุณาเลือก</em></MenuItem>
                      {SAMPLE_SOURCE_OPTIONS.map(o => (
                        <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>
                      ))}
                    </Select>
                    <FormHelperText>ที่มาของข้อมูลการจับปลาชุดนี้</FormHelperText>
                  </FormControl>
                </Grid>

                <Grid size={{ xs: 12, md: 6 }}>
                  <FormControl fullWidth required>
                    <InputLabel>แหล่งน้ำ</InputLabel>
                    <Select
                      value={form.waterSource}
                      label="แหล่งน้ำ"
                      onChange={handleField('waterSource')}
                    >
                      <MenuItem value="" disabled><em>กรุณาเลือก</em></MenuItem>
                      {FISHING_RECORD_WATER_SOURCES.map(source => (
                        <MenuItem key={source} value={source}>{source}</MenuItem>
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

                {fishList.map((fish, index) => (
                  <Grid size={{ xs: 12 }} key={index}>
                    <Grid container spacing={2} alignItems="flex-start">
                      <Grid size={{ xs: 12, sm: 4 }}>
                        <Autocomplete
                          fullWidth
                          size="small"
                          options={speciesOptions}
                          loading={speciesLoading}
                          value={speciesOptions.find(option => option.id === fish.speciesId) || null}
                          onChange={(_, option) => handleFishSpeciesChange(index, option)}
                          isOptionEqualToValue={(option, value) => option.id === value.id}
                          getOptionKey={(option) => option.id}
                          getOptionLabel={(option) => option.label}
                          noOptionsText={speciesLoadError ? 'โหลดรายชื่อปลาไม่สำเร็จ' : 'ไม่พบชื่อปลา'}
                          renderInput={(params) => (
                            <TextField
                              {...params}
                              label="ชื่อปลา"
                              placeholder="ค้นหาชื่อไทยหรือชื่อท้องถิ่น"
                            />
                          )}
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

                      <Grid size={{ xs: 6, md: 2 }}>
                        <TextField
                          fullWidth
                          size="small"
                          type="number"
                          label="ยาวต่ำสุด (ซม.)"
                          value={fish.minLength}
                          onChange={handleFishChange(index, 'minLength')}
                          inputProps={{ min: 0, step: 'any' }}
                        />
                      </Grid>
                      <Grid size={{ xs: 6, md: 2 }}>
                        <TextField
                          fullWidth
                          size="small"
                          type="number"
                          label="ยาวสูงสุด (ซม.)"
                          value={fish.maxLength}
                          onChange={handleFishChange(index, 'maxLength')}
                          inputProps={{ min: 0, step: 'any' }}
                        />
                      </Grid>

                      {/* แนบรูป (optional) — preview ก่อน upload หลัง submit */}
                      <Grid size={{ xs: 12, md: 8 }}>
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
