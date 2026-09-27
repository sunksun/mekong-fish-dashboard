'use client';

import { useState, useEffect, useMemo } from 'react';
import {
  Box,
  Container,
  Typography,
  Paper,
  Button,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Chip,
  CircularProgress,
  Alert,
  Divider,
  Grid
} from '@mui/material';
import {
  ArrowBack,
  LocationOn,
  CheckCircle,
  Cancel
} from '@mui/icons-material';
import { useRouter } from 'next/navigation';
import GoogleMap from '@/components/maps/GoogleMap';

export default function FishingMapViewPage() {
  const router = useRouter();
  const [spots, setSpots] = useState([]);
  const [fishDistribution, setFishDistribution] = useState([]);
  const [familyLegend, setFamilyLegend] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [selectedSpot, setSelectedSpot] = useState(null);
  const [selectedFish, setSelectedFish] = useState(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [fishDialogOpen, setFishDialogOpen] = useState(false);
  const [showFishMarkers, setShowFishMarkers] = useState(true);
  const [openImageDialog, setOpenImageDialog] = useState(false);
  const [selectedImage, setSelectedImage] = useState('');
  const [stats, setStats] = useState({
    active: 0,
    inactive: 0,
    withCoordinates: 0
  });
  const [distLoading, setDistLoading] = useState(true);

  // คำนวณ center จากค่าเฉลี่ยพิกัดของหมุดทั้งหมด (จุดจับ + ปลา)
  // ถ้ายังไม่มีข้อมูล → ใช้ center default ของแม่น้ำโขงตอนบน อ.เชียงคาน
  const mapCenter = useMemo(() => {
    const points = [];
    spots.forEach(s => {
      if (s.latitude && s.longitude) points.push({ lat: s.latitude, lng: s.longitude });
    });
    fishDistribution.forEach(f => {
      const lat = f.originalLatitude || f.latitude;
      const lng = f.originalLongitude || f.longitude;
      if (lat && lng) points.push({ lat, lng });
    });
    if (points.length === 0) {
      return { lat: 17.9, lng: 101.65 }; // อ.เชียงคาน จ.เลย (default)
    }
    const sumLat = points.reduce((s, p) => s + Number(p.lat), 0);
    const sumLng = points.reduce((s, p) => s + Number(p.lng), 0);
    return { lat: sumLat / points.length, lng: sumLng / points.length };
  }, [spots, fishDistribution]);

  useEffect(() => {
    fetchSpots();
    fetchFishDistribution();
  }, []);

  const fetchSpots = async () => {
    try {
      setLoading(true);
      setError(null);

      const response = await fetch('/api/fishing-spots?status=active');
      const result = await response.json();

      if (result.success) {
        // Filter only spots with valid coordinates
        const validSpots = result.data.filter(
          spot => spot.latitude && spot.longitude &&
                 !isNaN(spot.latitude) && !isNaN(spot.longitude)
        );

        setSpots(validSpots);
        setStats(result.stats || stats);

        if (validSpots.length === 0) {
          setError('ไม่พบจุดจับปลาที่มีพิกัดที่ถูกต้อง');
        }
      } else {
        setError(result.message || 'เกิดข้อผิดพลาดในการโหลดข้อมูล');
      }
    } catch (error) {
      console.error('Error fetching spots:', error);
      setError('ไม่สามารถเชื่อมต่อกับเซิร์ฟเวอร์ได้');
    } finally {
      setLoading(false);
    }
  };

  const fetchFishDistribution = async () => {
    try {
      setDistLoading(true);
      const response = await fetch('/api/fish-distribution');
      const result = await response.json();
      if (result.success) {
        setFishDistribution(result.data || []);
        setFamilyLegend(result.familyLegend || []);
      } else {
        console.error('Fish distribution API returned success: false');
      }
    } catch (error) {
      console.error('Error fetching fish distribution:', error);
    } finally {
      setDistLoading(false);
    }
  };

  const handleMarkerClick = (spot) => {
    setSelectedSpot(spot);
    setDialogOpen(true);
  };

  const handleViewInGoogleMaps = () => {
    if (selectedSpot) {
      window.open(
        `https://www.google.com/maps?q=${selectedSpot.latitude},${selectedSpot.longitude}`,
        '_blank'
      );
    }
  };

  const handleCloseDialog = () => {
    setDialogOpen(false);
    setSelectedSpot(null);
  };

  const handleFishMarkerClick = (fish) => {
    setSelectedFish(fish);
    setFishDialogOpen(true);
  };

  const handleCloseFishDialog = () => {
    setFishDialogOpen(false);
    setSelectedFish(null);
  };

  const handleImageClick = (imageUrl) => {
    setSelectedImage(imageUrl);
    setOpenImageDialog(true);
  };

  const handleCloseImageDialog = () => {
    setOpenImageDialog(false);
    setSelectedImage('');
  };

  if (loading || distLoading) {
    return (
      <Box display="flex" justifyContent="center" alignItems="center" minHeight="80vh">
        <Box textAlign="center">
          <CircularProgress size={60} />
          <Typography variant="body1" sx={{ mt: 2 }}>
            กำลังโหลดข้อมูลจุดจับปลา...
          </Typography>
        </Box>
      </Box>
    );
  }

  return (
    <Container maxWidth="xl">
      <Box sx={{ py: 3 }}>
        {/* Header */}
        <Box sx={{ mb: 3 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, mb: 2 }}>
            <Button
              startIcon={<ArrowBack />}
              onClick={() => router.push('/maps/fishing')}
              variant="outlined"
            >
              กลับ
            </Button>
            <Box sx={{ flex: 1 }}>
              <Typography variant="h5" fontWeight="bold" gutterBottom>
                แผนที่จุดจับปลา
              </Typography>
              <Typography variant="body2" color="text.secondary">
                แสดงจุดจับปลาที่เปิดใช้งานทั้งหมด
              </Typography>
            </Box>
          </Box>

          {error && (
            <Alert severity="warning" sx={{ mb: 2 }}>
              {error}
            </Alert>
          )}
        </Box>

        {/* Map */}
        <Paper elevation={3} sx={{ overflow: 'hidden', borderRadius: 2 }}>
          <Box sx={{ p: 2, borderBottom: '1px solid #e0e0e0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <Typography variant="body2" color="text.secondary">
              🐟 แสดงข้อมูลการกระจายตัวของปลา {fishDistribution.length} กลุ่ม
            </Typography>
            <Button
              size="small"
              variant={showFishMarkers ? 'contained' : 'outlined'}
              onClick={() => setShowFishMarkers(!showFishMarkers)}
            >
              {showFishMarkers ? 'ซ่อนหมุดปลา' : 'แสดงหมุดปลา'}
            </Button>
          </Box>
          <GoogleMap
            spots={spots}
            fishDistribution={fishDistribution}
            center={mapCenter}
            zoom={9}
            onMarkerClick={handleMarkerClick}
            onFishMarkerClick={handleFishMarkerClick}
            showFishMarkers={showFishMarkers}
            height="600px"
          />
        </Paper>

        {/* Instructions */}
        <Alert severity="info" sx={{ mt: 2 }}>
          <Typography variant="body2">
            💡 <strong>คำแนะนำ:</strong>
            หมุด 📍 = จุดจับปลา | หมุดวงกลม 🐟 = ปลาที่จับได้ (สีตามวงศ์ปลา ดูคำอธิบายสีด้านล่าง)
          </Typography>
        </Alert>

        {/* Family color legend */}
        {showFishMarkers && familyLegend.length > 0 && (
          <Paper variant="outlined" sx={{ mt: 2, p: 2, borderRadius: 2 }}>
            <Typography variant="subtitle2" fontWeight="bold" gutterBottom>
              คำอธิบายสีหมุดปลา (ตามวงศ์)
            </Typography>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
              {familyLegend.map((f) => (
                <Chip
                  key={f.name}
                  size="small"
                  label={`${f.name} (${f.count})`}
                  sx={{
                    bgcolor: `${f.color}18`,
                    color: f.color,
                    fontWeight: 600,
                    border: `1.5px solid ${f.color}`,
                  }}
                />
              ))}
            </Box>
          </Paper>
        )}

        {/* Info Dialog */}
        <Dialog
          open={dialogOpen}
          onClose={handleCloseDialog}
          maxWidth="sm"
          fullWidth
        >
          <DialogTitle>
            <Box display="flex" alignItems="center" gap={1}>
              <LocationOn color="error" />
              <Typography variant="h6" fontWeight="bold">
                {selectedSpot?.spotName}
              </Typography>
            </Box>
          </DialogTitle>

          <Divider />

          <DialogContent>
            {selectedSpot && (
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5 }}>
                <Box>
                  <Typography variant="caption" color="text.secondary" fontWeight="bold">
                    ที่ตั้ง
                  </Typography>
                  <Typography variant="body1" sx={{ mt: 0.5 }}>
                    {selectedSpot.location}
                  </Typography>
                </Box>

                <Box>
                  <Typography variant="caption" color="text.secondary" fontWeight="bold">
                    รายละเอียด
                  </Typography>
                  <Typography variant="body2" sx={{ mt: 0.5 }}>
                    {selectedSpot.description || 'ไม่มีรายละเอียด'}
                  </Typography>
                </Box>

                <Box>
                  <Typography variant="caption" color="text.secondary" fontWeight="bold">
                    พิกัด (Latitude, Longitude)
                  </Typography>
                  <Typography
                    variant="body2"
                    fontFamily="monospace"
                    sx={{
                      mt: 0.5,
                      backgroundColor: '#f5f5f5',
                      padding: 1,
                      borderRadius: 1
                    }}
                  >
                    {selectedSpot.latitude}, {selectedSpot.longitude}
                  </Typography>
                </Box>

                <Box>
                  <Typography variant="caption" color="text.secondary" fontWeight="bold">
                    สถานะ
                  </Typography>
                  <Box sx={{ mt: 0.5 }}>
                    <Chip
                      icon={selectedSpot.status === 'active' ? <CheckCircle /> : <Cancel />}
                      label={selectedSpot.status === 'active' ? 'เปิดใช้งาน' : 'ปิดใช้งาน'}
                      color={selectedSpot.status === 'active' ? 'success' : 'default'}
                      size="small"
                    />
                  </Box>
                </Box>

                {selectedSpot.createdBy && (
                  <Box>
                    <Typography variant="caption" color="text.secondary" fontWeight="bold">
                      สร้างโดย
                    </Typography>
                    <Typography variant="body2" sx={{ mt: 0.5 }}>
                      {selectedSpot.createdBy}
                    </Typography>
                  </Box>
                )}
              </Box>
            )}
          </DialogContent>

          <Divider />

          <DialogActions sx={{ p: 2 }}>
            <Button onClick={handleCloseDialog} variant="outlined">
              ปิด
            </Button>
            <Button
              variant="contained"
              startIcon={<LocationOn />}
              onClick={handleViewInGoogleMaps}
            >
              ดูใน Google Maps
            </Button>
          </DialogActions>
        </Dialog>

        {/* Fish Distribution Dialog */}
        <Dialog
          open={fishDialogOpen}
          onClose={handleCloseFishDialog}
          maxWidth="sm"
          fullWidth
        >
          <DialogTitle>
            <Box display="flex" alignItems="center" gap={1}>
              <Typography variant="h6" fontWeight="bold">
                🐟 {selectedFish?.species}
              </Typography>
            </Box>
          </DialogTitle>

          <Divider />

          <DialogContent>
            {selectedFish && (
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5 }}>
                {/* Fish Photo */}
                {selectedFish.photo && (
                  <Box>
                    <Typography variant="caption" color="text.secondary" fontWeight="bold">
                      รูปภาพปลา
                    </Typography>
                    <Box
                      component="img"
                      src={selectedFish.photo}
                      alt={selectedFish.species}
                      onClick={() => handleImageClick(selectedFish.photo)}
                      sx={{
                        width: '100%',
                        height: 200,
                        objectFit: 'cover',
                        borderRadius: 2,
                        mt: 1,
                        cursor: 'pointer',
                        transition: 'transform 0.2s',
                        '&:hover': {
                          transform: 'scale(1.02)',
                          boxShadow: 3
                        }
                      }}
                    />
                  </Box>
                )}

                {/* Location Info */}
                <Box>
                  <Typography variant="caption" color="text.secondary" fontWeight="bold">
                    สถานที่จับ
                  </Typography>
                  <Typography variant="body1" sx={{ mt: 0.5 }}>
                    {selectedFish.location?.village || selectedFish.location?.address || 'ไม่ระบุ'}
                  </Typography>
                  <Typography variant="body2" color="text.secondary">
                    {selectedFish.location?.district} {selectedFish.location?.province}
                  </Typography>
                </Box>

                {/* Quantity and Weight */}
                <Grid container spacing={2}>
                  <Grid item xs={6}>
                    <Typography variant="caption" color="text.secondary" fontWeight="bold">
                      จำนวน
                    </Typography>
                    <Typography variant="h4" fontWeight="bold" color="primary.main" sx={{ mt: 0.5 }}>
                      {selectedFish.quantity} ตัว
                    </Typography>
                  </Grid>
                  <Grid item xs={6}>
                    <Typography variant="caption" color="text.secondary" fontWeight="bold">
                      น้ำหนักรวม
                    </Typography>
                    <Typography variant="h4" fontWeight="bold" color="primary.main" sx={{ mt: 0.5 }}>
                      {selectedFish.weight} กก.
                    </Typography>
                  </Grid>
                </Grid>

                {/* Length Range */}
                <Grid container spacing={2}>
                  <Grid item xs={6}>
                    <Typography variant="caption" color="text.secondary" fontWeight="bold">
                      ความยาวต่ำสุด
                    </Typography>
                    <Typography variant="body1" sx={{ mt: 0.5 }}>
                      {selectedFish.minLength} ซม.
                    </Typography>
                  </Grid>
                  <Grid item xs={6}>
                    <Typography variant="caption" color="text.secondary" fontWeight="bold">
                      ความยาวสูงสุด
                    </Typography>
                    <Typography variant="body1" sx={{ mt: 0.5 }}>
                      {selectedFish.maxLength} ซม.
                    </Typography>
                  </Grid>
                </Grid>

                {/* Price Info */}
                <Grid container spacing={2}>
                  <Grid item xs={6}>
                    <Typography variant="caption" color="text.secondary" fontWeight="bold">
                      ราคาต่อหน่วย
                    </Typography>
                    <Typography variant="h6" color="success.main" sx={{ mt: 0.5 }}>
                      {selectedFish.price} บาท/กก.
                    </Typography>
                  </Grid>
                  <Grid item xs={6}>
                    <Typography variant="caption" color="text.secondary" fontWeight="bold">
                      มูลค่ารวม
                    </Typography>
                    <Typography variant="h6" color="success.main" sx={{ mt: 0.5 }}>
                      {selectedFish.totalValue.toLocaleString()} บาท
                    </Typography>
                  </Grid>
                </Grid>

                <Divider />

                {/* Fishing Info */}
                <Grid container spacing={2}>
                  <Grid item xs={6}>
                    <Typography variant="caption" color="text.secondary" fontWeight="bold">
                      วันที่จับ
                    </Typography>
                    <Typography variant="body2" sx={{ mt: 0.5 }}>
                      {selectedFish.catchDate ? new Date(selectedFish.catchDate).toLocaleDateString('th-TH') : '-'}
                    </Typography>
                  </Grid>
                  <Grid item xs={6}>
                    <Typography variant="caption" color="text.secondary" fontWeight="bold">
                      ช่วงเวลา
                    </Typography>
                    <Typography variant="body2" sx={{ mt: 0.5 }}>
                      {selectedFish.timeOfDay || '-'}
                    </Typography>
                  </Grid>
                </Grid>

                <Grid container spacing={2}>
                  <Grid item xs={6}>
                    <Typography variant="caption" color="text.secondary" fontWeight="bold">
                      สภาพอากาศ
                    </Typography>
                    <Typography variant="body2" sx={{ mt: 0.5 }}>
                      {selectedFish.weather || '-'}
                    </Typography>
                  </Grid>
                  <Grid item xs={6}>
                    <Typography variant="caption" color="text.secondary" fontWeight="bold">
                      ระดับน้ำ
                    </Typography>
                    <Typography variant="body2" sx={{ mt: 0.5 }}>
                      {selectedFish.waterLevel || '-'}
                    </Typography>
                  </Grid>
                </Grid>

                {selectedFish.waterSource && (
                  <Box>
                    <Typography variant="caption" color="text.secondary" fontWeight="bold">
                      แหล่งน้ำ
                    </Typography>
                    <Typography variant="body2" sx={{ mt: 0.5 }}>
                      {selectedFish.waterSource}
                    </Typography>
                  </Box>
                )}

                {selectedFish.fishingGear && (
                  <Box>
                    <Typography variant="caption" color="text.secondary" fontWeight="bold">
                      เครื่องมือจับปลา
                    </Typography>
                    <Typography variant="body2" sx={{ mt: 0.5 }}>
                      {selectedFish.fishingGear}
                    </Typography>
                    {selectedFish.fishingGearDetails && (
                      <Typography variant="body2" color="text.secondary">
                        {Object.entries(selectedFish.fishingGearDetails)
                          .filter(([_, value]) => value)
                          .map(([key, value]) => {
                            const labels = {
                              quantity: 'จำนวน',
                              length: 'ความยาว',
                              custom: 'รายละเอียด',
                              meshSize: 'ขนาดตา',
                              size: 'ขนาด',
                              depth: 'ความลึก'
                            };
                            return `${labels[key] || key}: ${value}`;
                          })
                          .join(', ')}
                      </Typography>
                    )}
                  </Box>
                )}

                <Divider />

                {/* Coordinates */}
                <Box>
                  <Typography variant="caption" color="text.secondary" fontWeight="bold">
                    พิกัด (Latitude, Longitude)
                  </Typography>
                  <Typography
                    variant="body2"
                    fontFamily="monospace"
                    sx={{
                      mt: 0.5,
                      backgroundColor: '#f5f5f5',
                      padding: 1,
                      borderRadius: 1
                    }}
                  >
                    {selectedFish.originalLatitude}, {selectedFish.originalLongitude}
                  </Typography>
                </Box>
              </Box>
            )}
          </DialogContent>

          <Divider />

          <DialogActions sx={{ p: 2 }}>
            <Button onClick={handleCloseFishDialog} variant="outlined">
              ปิด
            </Button>
            <Button
              variant="contained"
              startIcon={<LocationOn />}
              onClick={() => {
                if (selectedFish) {
                  const lat = selectedFish.originalLatitude || selectedFish.latitude;
                  const lng = selectedFish.originalLongitude || selectedFish.longitude;
                  window.open(
                    `https://www.google.com/maps?q=${lat},${lng}`,
                    '_blank'
                  );
                }
              }}
            >
              ดูใน Google Maps
            </Button>
          </DialogActions>
        </Dialog>

        {/* Full-size Image Dialog */}
        <Dialog
          open={openImageDialog}
          onClose={handleCloseImageDialog}
          maxWidth="md"
          fullWidth
        >
          <DialogTitle>
            <Typography variant="h6" fontWeight="bold">
              รูปภาพปลา
            </Typography>
          </DialogTitle>
          <DialogContent>
            <Box
              component="img"
              src={selectedImage}
              alt="Fish"
              sx={{
                width: '100%',
                height: 'auto',
                borderRadius: 1
              }}
            />
          </DialogContent>
          <DialogActions>
            <Button onClick={handleCloseImageDialog} variant="contained">
              ปิด
            </Button>
          </DialogActions>
        </Dialog>
      </Box>
    </Container>
  );
}
