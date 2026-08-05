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
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  FormHelperText,
  Alert,
  CircularProgress,
  Breadcrumbs,
  Link as MuiLink
} from '@mui/material';
import {
  Save,
  Cancel,
  NavigateNext
} from '@mui/icons-material';
import Link from 'next/link';
import DashboardLayout from '@/components/Layout/DashboardLayout';
import { db } from '@/lib/firebase';
import { collection, addDoc, getDocs, Timestamp } from 'firebase/firestore';
import { useAuth } from '@/contexts/AuthContext';
import { USER_ROLES } from '@/types';

// แหล่งที่มาตัวอย่างปลา (ตามระเบียบวิธีวิจัยข้อ 6.1.1–6.1.2)
const SAMPLE_SOURCE_OPTIONS = [
  { value: 'unknown', label: 'ไม่ระบุ' },
  { value: 'caught', label: 'จับได้เอง (ภาคสนาม)' },
  { value: 'market', label: 'ซื้อจากตลาดปลาในชุมชน' },
  { value: 'restaurant', label: 'รวบรวมจากร้านอาหารในท้องถิ่น' },
  { value: 'facebook', label: 'เพจ Facebook' }
];

const SAMPLE_SOURCE_LABELS = SAMPLE_SOURCE_OPTIONS.reduce((acc, o) => {
  acc[o.value] = o.label;
  return acc;
}, {});

export default function AddFishSpeciesPage() {
  const router = useRouter();
  const { hasAnyRole } = useAuth();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [fishingSpots, setFishingSpots] = useState([]);

  // Check permissions
  const canEdit = hasAnyRole([USER_ROLES.ADMIN, USER_ROLES.RESEARCHER]);

  // Form data
  const [formData, setFormData] = useState({
    thai_name: '',
    local_name: '',
    scientific_name: '',
    sample_source: 'unknown',
    iucn_status: '',
    fishingSpotId: '',
    fishingSpotName: ''
  });

  // โหลดจุดจับปลาสำหรับ dropdown "พื้นที่ที่พบปลาชนิดนี้"
  // ใช้ pattern เดียวกับ /api/fishing-spots — getDocs ทั้ง collection แล้ว filter status
  // + เรียงชื่อใน memory (เลี่ยง composite index; localeCompare 'th' เรียงภาษาไทยถูกต้อง)
  useEffect(() => {
    const loadFishingSpots = async () => {
      try {
        const snapshot = await getDocs(collection(db, 'fishingSpots'));
        const spots = snapshot.docs
          .map(doc => ({ id: doc.id, ...doc.data() }))
          .filter(spot => spot.status === 'active')
          .sort((a, b) => (a.spotName || '').localeCompare(b.spotName || '', 'th'));
        setFishingSpots(spots);
      } catch (err) {
        console.error('Error loading fishing spots:', err);
      }
    };
    loadFishingSpots();
  }, []);

  const handleChange = (field) => (event) => {
    setFormData({
      ...formData,
      [field]: event.target.value
    });
  };

  // เลือกจุดจับปลา — เก็บทั้ง Document ID และชื่อ (denormalized) ให้สอดคล้องกับระบบที่ใช้ spotName
  const handleFishingSpotChange = (event) => {
    const spotId = event.target.value;
    const spot = fishingSpots.find(s => s.id === spotId);
    setFormData({
      ...formData,
      fishingSpotId: spotId,
      fishingSpotName: spot?.spotName || ''
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    // Validation
    if (!formData.thai_name || !formData.scientific_name) {
      setError('กรุณากรอกชื่อไทยและชื่อวิทยาศาสตร์');
      return;
    }
    if (!formData.iucn_status) {
      setError('กรุณาเลือกสถานภาพบัญชีแดง IUCN');
      return;
    }
    if (!formData.fishingSpotId) {
      setError('กรุณาเลือกพื้นที่ที่พบปลาชนิดนี้');
      return;
    }

    setLoading(true);
    setError('');

    try {
      // Add to Firestore
      await addDoc(collection(db, 'fish_species'), {
        ...formData,
        created_at: Timestamp.now(),
        updated_at: Timestamp.now()
      });

      setSuccess(true);

      // Redirect after 1.5 seconds
      setTimeout(() => {
        router.push('/fish-species');
      }, 1500);
    } catch (err) {
      console.error('Error adding species:', err);
      setError('เกิดข้อผิดพลาดในการบันทึกข้อมูล: ' + err.message);
      setLoading(false);
    }
  };

  // If user doesn't have permission
  if (!canEdit) {
    return (
      <DashboardLayout>
        <Box sx={{ p: 3 }}>
          <Alert severity="error">
            คุณไม่มีสิทธิ์ในการเพิ่มชนิดปลาเข้าฐานข้อมูล
          </Alert>
        </Box>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout>
      <Box sx={{ p: 3 }}>
        {/* Breadcrumbs */}
        <Breadcrumbs
          separator={<NavigateNext fontSize="small" />}
          sx={{ mb: 3 }}
        >
          <MuiLink
            component={Link}
            href="/dashboard"
            underline="hover"
            color="inherit"
          >
            หน้าหลัก
          </MuiLink>
          <MuiLink
            component={Link}
            href="/fish-species"
            underline="hover"
            color="inherit"
          >
            ฐานข้อมูลชนิดปลา
          </MuiLink>
          <Typography color="text.primary">เพิ่มชนิดปลาใหม่</Typography>
        </Breadcrumbs>

        {/* Header */}
        <Box sx={{ mb: 3 }}>
          <Typography variant="h4" fontWeight="bold" gutterBottom>
            เพิ่มชนิดปลาใหม่ (แค็ตตาล็อก)
          </Typography>
          <Typography variant="body1" color="text.secondary">
            เพิ่มชนิดปลาใหม่เข้าฐานข้อมูลอ้างอิง (แค็ตตาล็อกชนิดปลา) —
            ไม่ใช่การบันทึกการจับปลา หากต้องการบันทึกข้อมูลการจับปลา
            ให้ไปที่หน้า “บันทึกการจับปลา”
          </Typography>
          <MuiLink
            component={Link}
            href="/fishing/records/new"
            underline="hover"
            sx={{ display: 'inline-block', mt: 1 }}
          >
            ไปที่หน้าบันทึกการจับปลา →
          </MuiLink>
        </Box>

        {/* Success Message */}
        {success && (
          <Alert severity="success" sx={{ mb: 3 }}>
            บันทึกข้อมูลสำเร็จ! กำลังกลับไปหน้ารายการ...
          </Alert>
        )}

        {/* Error Message */}
        {error && (
          <Alert severity="error" sx={{ mb: 3 }} onClose={() => setError('')}>
            {error}
          </Alert>
        )}

        {/* Form */}
        <Card>
          <CardContent>
            <Box component="form" onSubmit={handleSubmit}>
              <Grid container spacing={3}>
                {/* ข้อมูลพื้นฐาน */}
                <Grid size={{ xs: 12 }}>
                  <Typography variant="h6" fontWeight="bold" gutterBottom>
                    ข้อมูลพื้นฐาน
                  </Typography>
                </Grid>

                <Grid size={{ xs: 12, md: 6 }}>
                  <TextField
                    fullWidth
                    required
                    label="ชื่อไทย"
                    value={formData.thai_name}
                    onChange={handleChange('thai_name')}
                    placeholder="เช่น ปลาบึก"
                    helperText="ชื่อปลาภาษาไทยทั่วไป"
                  />
                </Grid>

                <Grid size={{ xs: 12, md: 6 }}>
                  <TextField
                    fullWidth
                    label="ชื่อท้องถิ่น"
                    value={formData.local_name}
                    onChange={handleChange('local_name')}
                    placeholder="เช่น ปลาบึกท้องถิ่น"
                    helperText="ชื่อเรียกตามท้องถิ่น (ถ้ามี)"
                  />
                </Grid>

                <Grid size={{ xs: 12, md: 6 }}>
                  <TextField
                    fullWidth
                    required
                    label="ชื่อวิทยาศาสตร์"
                    value={formData.scientific_name}
                    onChange={handleChange('scientific_name')}
                    placeholder="เช่น Pangasianodon gigas"
                    helperText="ชื่อวิทยาศาสตร์ (Latin name)"
                  />
                </Grid>

                <Grid size={{ xs: 12, md: 6 }}>
                  <FormControl fullWidth>
                    <InputLabel>แหล่งที่มาตัวอย่าง</InputLabel>
                    <Select
                      value={formData.sample_source}
                      label="แหล่งที่มาตัวอย่าง"
                      onChange={handleChange('sample_source')}
                    >
                      {SAMPLE_SOURCE_OPTIONS.map((option) => (
                        <MenuItem key={option.value} value={option.value}>
                          {option.label}
                        </MenuItem>
                      ))}
                    </Select>
                    <FormHelperText>
                      ระบุว่าตัวอย่าง/ภาพอ้างอิงของปลาชนิดนี้มาจากการจับภาคสนามโดยตรง
                      หรือรวบรวมจากตลาด/ร้านอาหาร (ตามระเบียบวิธีวิจัยข้อ 6.1.1–6.1.2)
                    </FormHelperText>
                  </FormControl>
                </Grid>

                {/* สถานะและการอนุรักษ์ */}
                <Grid size={{ xs: 12 }}>
                  <Typography variant="h6" fontWeight="bold" gutterBottom sx={{ mt: 2 }}>
                    สถานะและการอนุรักษ์
                  </Typography>
                </Grid>

                <Grid size={{ xs: 12, md: 6 }}>
                  <FormControl fullWidth required>
                    <InputLabel>สถานภาพบัญชีแดง IUCN (IUCN Red List)</InputLabel>
                    <Select
                      value={formData.iucn_status}
                      label="สถานภาพบัญชีแดง IUCN (IUCN Red List)"
                      onChange={handleChange('iucn_status')}
                    >
                      <MenuItem value="CR">CR (Critically Endangered - ใกล้สูญพันธุ์อย่างยิ่ง)</MenuItem>
                      <MenuItem value="EN">EN (Endangered - ใกล้สูญพันธุ์)</MenuItem>
                      <MenuItem value="VU">VU (Vulnerable - มีแนวโน้มใกล้สูญพันธุ์)</MenuItem>
                    </Select>
                  </FormControl>
                </Grid>

                <Grid size={{ xs: 12, md: 6 }}>
                  <FormControl fullWidth required>
                    <InputLabel>พื้นที่ที่พบปลาชนิดนี้</InputLabel>
                    <Select
                      value={formData.fishingSpotId}
                      label="พื้นที่ที่พบปลาชนิดนี้"
                      onChange={handleFishingSpotChange}
                    >
                      {fishingSpots.map((spot) => (
                        <MenuItem key={spot.id} value={spot.id}>
                          {spot.spotName}
                        </MenuItem>
                      ))}
                    </Select>
                    <FormHelperText>จุดจับปลาที่พบปลาชนิดนี้ (ข้อมูลจากระบบจุดจับปลา)</FormHelperText>
                  </FormControl>
                </Grid>

                {/* Buttons */}
                <Grid size={{ xs: 12 }}>
                  <Box sx={{ display: 'flex', gap: 2, justifyContent: 'flex-end', mt: 2 }}>
                    <Button
                      variant="outlined"
                      startIcon={<Cancel />}
                      onClick={() => router.push('/fish-species')}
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
