'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import {
  Typography,
  Card,
  CardContent,
  Alert,
  Box,
  Grid,
  Button,
  TextField,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Chip,
  IconButton,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Avatar,
  TablePagination,
  Autocomplete,
  Menu,
  Divider,
  CircularProgress,
  RadioGroup,
  FormControlLabel,
  Radio,
  FormLabel,
  InputAdornment
} from '@mui/material';
import {
  Agriculture,
  Add,
  Visibility,
  Edit,
  Delete,
  Search,
  Download,
  Schedule,
  Scale,
  PhotoCamera,
  Print,
  TableChart,
  PictureAsPdf,
  Description,
  HourglassEmpty
} from '@mui/icons-material';
import Link from 'next/link';
import RecordsTrashDialog from '@/components/Fishing/RecordsTrashDialog';
import DashboardLayout from '@/components/Layout/DashboardLayout';
import { FISH_CATEGORIES, WATER_SOURCES, FISHING_METHODS, USER_ROLES } from '@/types';
import { useAuth } from '@/contexts/AuthContext';
import { db, storage, auth } from '@/lib/firebase';
import { authFetch } from '@/lib/api-client';
import { collection, getDocs, query, orderBy as firestoreOrderBy } from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { matchesFishingRecordSearch } from '@/lib/fishing-record-search';
import {
  buildFishingRecordsParams,
  createRequestSequencer,
  isStaleResponse,
  isPreviewingSearch,
  nextPageAfterFilterChange,
} from '@/lib/fishing-records-search-controller';

const getWaterSourceLabel = (source) => {
  switch (source) {
    case WATER_SOURCES.MAIN_RIVER: return 'แม่น้ำหลัก';
    case WATER_SOURCES.TRIBUTARY: return 'ลำน้ำสาขา';
    case WATER_SOURCES.POND: return 'บึง/หนอง';
    case WATER_SOURCES.LAKE: return 'ทะเลสาบ';
    default: return source;
  }
};

const getMethodLabel = (method) => {
  switch (method) {
    case FISHING_METHODS.NET: return 'อวน';
    case FISHING_METHODS.HOOK: return 'เบ็ด';
    case FISHING_METHODS.TRAP: return 'กับดัก';
    case FISHING_METHODS.SPEAR: return 'หอก';
    case FISHING_METHODS.OTHER: return 'อื่นๆ';
    default: return method;
  }
};

const getCategoryLabel = (category) => {
  switch (category) {
    case FISH_CATEGORIES.SMALL: return 'เล็ก';
    case FISH_CATEGORIES.MEDIUM: return 'กลาง';
    case FISH_CATEGORIES.LARGE: return 'ใหญ่';
    default: return category;
  }
};

const getCategoryColor = (category) => {
  switch (category) {
    case FISH_CATEGORIES.SMALL: return 'info';
    case FISH_CATEGORIES.MEDIUM: return 'warning';
    case FISH_CATEGORIES.LARGE: return 'success';
    default: return 'default';
  }
};

const formatDateTime = (date) => {
  return new Intl.DateTimeFormat('th-TH', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  }).format(date);
};

const formatDate = (date) => {
  return new Intl.DateTimeFormat('th-TH', {
    year: 'numeric',
    month: 'short',
    day: 'numeric'
  }).format(date);
};

const getRoleDisplayName = (role) => {
  const roleMap = {
    'admin': 'ผู้ดูแลระบบ',
    'researcher': 'นักวิจัย',
    'government': 'หน่วยงานรัฐ',
    'community_manager': 'ผู้จัดการชุมชน',
    'fisher': 'ชาวประมง'
  };
  return roleMap[role] || role || '-';
};

const FishingRecordsPage = () => {
  const { hasAnyRole } = useAuth();
  const [records, setRecords] = useState([]);
  const [stats, setStats] = useState({
    totalRecords: 0,
    totalWeight: 0,
    totalValue: 0,
    verifiedCount: 0,
    unverifiedCount: 0
  });
  const [initialLoading, setInitialLoading] = useState(true);
  const [searchLoading, setSearchLoading] = useState(false);
  const [error, setError] = useState(null);
  // Authoritative row count for the CURRENT filters (search/date/verified),
  // from the paginated /api/fishing-records response — distinct from
  // stats.totalRecords, which is the unfiltered collection-wide count used
  // by the stat cards. Pagination must use this, not stats.totalRecords,
  // or the page count would be wrong while a search/filter is active.
  const [filteredTotalRecords, setFilteredTotalRecords] = useState(0);
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearchTerm, setDebouncedSearchTerm] = useState('');
  const hasFetchedOnceRef = useRef(false);
  const requestSequencerRef = useRef(createRequestSequencer());
  const abortControllerRef = useRef(null);
  const [dateFilter, setDateFilter] = useState('all');
  const [verifiedFilter, setVerifiedFilter] = useState('all');
  const [datasetFilter, setDatasetFilter] = useState('primary');
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(50);
  const [selectedRecord, setSelectedRecord] = useState(null);
  const [openDialog, setOpenDialog] = useState(false);
  const [openTrash, setOpenTrash] = useState(false);
  const [openDeleteDialog, setOpenDeleteDialog] = useState(false);
  const [deletingRecord, setDeletingRecord] = useState(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [selectedImage, setSelectedImage] = useState(null);
  const [openImageDialog, setOpenImageDialog] = useState(false);
  const [openEditDialog, setOpenEditDialog] = useState(false);
  const [editingRecord, setEditingRecord] = useState(null);
  const [editLoading, setEditLoading] = useState(false);
  const [editFormData, setEditFormData] = useState({
    verified: false,
    notes: '',
    weather: '',
    waterLevel: '',
    totalWeight: 0,
    totalValue: 0,
    method: '',
    catchDate: '',
    catchDay: '',
    catchMonth: '',
    catchYear: '',
    startTime: '',
    endTime: '',
    location: {
      province: '',
      district: '',
      subDistrict: '',
      waterSource: '',
      spotName: ''
    },
    fishingGear: {
      name: '',
      details: {
        quantity: '',
        size: '',
        length: '',
        meshSize: '',
        depth: '',
        custom: ''
      }
    },
    fishData: []
  });
  const [fishSpeciesList, setFishSpeciesList] = useState([]);
  const [loadingSpecies, setLoadingSpecies] = useState(false);
  const [exportMenuAnchor, setExportMenuAnchor] = useState(null);
  const [exportingPDF, setExportingPDF] = useState(false);
  const [openPrintDialog, setOpenPrintDialog] = useState(false);
  const [uploadingImages, setUploadingImages] = useState({});
  const [printDate, setPrintDate] = useState('');

  // Set print date on client side only to avoid hydration mismatch
  useEffect(() => {
    setPrintDate(new Date().toLocaleDateString('th-TH', {
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    }));
  }, []);

  // Check permissions
  const canViewRecords = hasAnyRole([USER_ROLES.ADMIN, USER_ROLES.RESEARCHER, USER_ROLES.GOVERNMENT]);
  const canManageRecords = hasAnyRole([USER_ROLES.ADMIN, USER_ROLES.RESEARCHER]);

  // Fetch statistics from all records (not limited)
  const fetchStats = useCallback(async () => {
    try {
      const params = new URLSearchParams();

      params.set('dataset', datasetFilter);
      const response = await fetch(`/api/fishing-records/stats?${params}&_t=${Date.now()}`);
      const result = await response.json();

      if (result.success) {
        setStats(result.stats || {
          totalRecords: 0,
          totalWeight: 0,
          totalValue: 0,
          verifiedCount: 0
        });
      } else {
        setStats({
          totalRecords: 0,
          totalWeight: 0,
          totalValue: 0,
          verifiedCount: 0
        });
      }
    } catch (err) {
      console.error('Error fetching stats:', err);
      setStats({
        totalRecords: 0,
        totalWeight: 0,
        totalValue: 0,
        verifiedCount: 0
      });
    }
  }, [datasetFilter]);

  // Fetch records from API (with pagination). Only the FIRST load (before any
  // records exist) shows the full-page loading state; subsequent fetches
  // (search, filter, page change) use searchLoading so the table + local
  // preview stay visible instead of flashing to a spinner.
  const fetchRecords = useCallback(async () => {
    const requestId = requestSequencerRef.current.next();

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      if (!hasFetchedOnceRef.current) {
        setInitialLoading(true);
      } else {
        setSearchLoading(true);
      }
      setError(null);

      const params = buildFishingRecordsParams({
        page,
        rowsPerPage,
        search: debouncedSearchTerm,
        dateFilter,
        verifiedFilter,
        dataset: datasetFilter,
      });

      const response = await fetch(`/api/fishing-records?${params}&_t=${Date.now()}`, {
        signal: controller.signal
      });
      const result = await response.json();

      // A newer request has since been issued (or unmounted) — this response
      // is stale, discard it so it can't clobber a fresher search's results.
      if (isStaleResponse(requestId, requestSequencerRef.current.current())) return;

      if (result.success) {
        setRecords(result.data || []);
        setFilteredTotalRecords(result.pagination?.totalRecords ?? (result.data || []).length);
      } else {
        setRecords([]);
        setFilteredTotalRecords(0);
        setError('ไม่พบข้อมูลการจับปลา');
      }
    } catch (err) {
      if (err.name === 'AbortError') return;
      if (isStaleResponse(requestId, requestSequencerRef.current.current())) return;
      console.error('Error fetching records:', err);
      setError('ไม่สามารถโหลดข้อมูลได้ กรุณาลองใหม่อีกครั้ง');
      setRecords([]);
    } finally {
      if (!isStaleResponse(requestId, requestSequencerRef.current.current())) {
        hasFetchedOnceRef.current = true;
        setInitialLoading(false);
        setSearchLoading(false);
      }
    }
  }, [page, rowsPerPage, dateFilter, debouncedSearchTerm, verifiedFilter, datasetFilter]);

  // Debounce search term (wait 400ms after user stops typing) so the server
  // request — which searches the FULL collection, not just this page — fires
  // once instead of on every keystroke.
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearchTerm(searchTerm.trim());
    }, 400);

    return () => clearTimeout(timer);
  }, [searchTerm]);

  // Reset to page 0 when debounced search term, date filter, or verified
  // filter changes. Bails out when already on page 0 to avoid a redundant
  // state update — page and debouncedSearchTerm land in fetchRecords' deps
  // together in the same render, so this alone doesn't cause a double fetch.
  useEffect(() => {
    setPage(nextPageAfterFilterChange);
  }, [debouncedSearchTerm, dateFilter, verifiedFilter, datasetFilter]);

  useEffect(() => {
    if (canViewRecords) {
      fetchRecords();
    }
  }, [canViewRecords, fetchRecords]);

  // เปิด modal แก้ไขจาก URL: /fishing/records?edit=<recordId>
  // ใช้โดยหน้า /fish-prices (รายการราคาผิดปกติ) ให้ admin กดลิงก์แล้วมาแก้ record
  // ตรงนี้ได้เลย โดยไม่ต้องหาในตาราง — ดึง record ในรูปแบบ dashboard เดียวกับ
  // รายการปกติผ่าน ?recordId= เพื่อให้ handleOpenEditDialog ได้ shape ที่คุ้นเคย
  // อ่านจาก window.location แทน useSearchParams เพื่อไม่ต้องครอบ Suspense ทั้งหน้า
  const deepLinkHandledRef = useRef(false);
  useEffect(() => {
    if (!canManageRecords || deepLinkHandledRef.current) return;
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    const editId = url.searchParams.get('edit');
    if (!editId) return;
    deepLinkHandledRef.current = true;
    // ลบ ?edit ออกจาก URL ทันที เพื่อไม่ให้ refresh แล้วเด้ง modal ซ้ำ
    url.searchParams.delete('edit');
    window.history.replaceState(window.history.state, '', url.pathname + (url.search || '') + url.hash);

    (async () => {
      try {
        const res = await fetch(`/api/fishing-records?recordId=${encodeURIComponent(editId)}&dataset=all&limit=1&_t=${Date.now()}`);
        const result = await res.json();
        const record = result.success ? (result.data || [])[0] : null;
        if (record) {
          handleOpenEditDialog(record);
        } else {
          setError(`ไม่พบบันทึก ${editId} ที่ต้องการแก้ไข`);
        }
      } catch (err) {
        console.error('Error opening record from URL:', err);
        setError('ไม่สามารถเปิดบันทึกที่ต้องการแก้ไขได้');
      }
    })();
    // handleOpenEditDialog ถูกประกาศเป็น const ในคอมโพเนนต์ (ไม่ใช่ useCallback)
    // จึงไม่ใส่ใน deps — effect นี้ตั้งใจให้รันครั้งเดียวเมื่อได้สิทธิ์
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canManageRecords]);

  useEffect(() => {
    if (canViewRecords) {
      fetchStats();
    }
    // Stats reflect the full unfiltered collection and only need to refresh
    // when records are added/edited/deleted (fetchRecords already triggers a
    // fetchStats call after those mutations) — not on every search keystroke.
  }, [canViewRecords, fetchStats]);

  // Fetch fish species list
  useEffect(() => {
    const loadFishSpecies = async () => {
      try {
        setLoadingSpecies(true);
        const q = query(
          collection(db, 'fish_species'),
          firestoreOrderBy('thai_name', 'asc')
        );
        const snapshot = await getDocs(q);
        const speciesData = snapshot.docs.map(doc => ({
          id: doc.id,
          thai_name: doc.data().thai_name,
          scientific_name: doc.data().scientific_name,
          common_name_thai: doc.data().common_name_thai || '',
          local_name: doc.data().local_name || ''
        }));
        setFishSpeciesList(speciesData);
      } catch (error) {
        console.error('Error loading fish species:', error);
      } finally {
        setLoadingSpecies(false);
      }
    };

    loadFishSpecies();
  }, []);

  // `records` holds the current page as returned by the server for the last
  // CONFIRMED (debounced) search. While a keystroke hasn't been debounced yet
  // (searchTerm !== debouncedSearchTerm), apply an instant local preview
  // filter over that same page so the UI feels responsive — but this is only
  // a preview of the current 50-row page, not the full collection. Once the
  // server responds for the new debounced term, `records` itself updates and
  // this preview naturally reflects the authoritative result.
  const showLocalPreview = isPreviewingSearch(searchTerm, debouncedSearchTerm);
  const filteredRecords = showLocalPreview
    ? records.filter((record) => matchesFishingRecordSearch(record, searchTerm))
    : records;

  const handleViewRecord = (record) => {
    setSelectedRecord(record);
    setOpenDialog(true);
  };

  const handleCloseDialog = () => {
    setOpenDialog(false);
    setSelectedRecord(null);
  };

  const handleOpenDeleteDialog = (record) => {
    setDeletingRecord(record);
    setOpenDeleteDialog(true);
  };

  const handleCloseDeleteDialog = () => {
    setOpenDeleteDialog(false);
    setDeletingRecord(null);
  };

  const handleOpenImageDialog = (imageUrl) => {
    setSelectedImage(imageUrl);
    setOpenImageDialog(true);
  };

  const handleCloseImageDialog = () => {
    setOpenImageDialog(false);
    setSelectedImage(null);
  };

  // Helper function to normalize waterSource value (no conversion needed - mobile app uses Thai)
  const normalizeWaterSource = (waterSource) => {
    return waterSource || '';
  };

  // Helper function to normalize weather value (no conversion needed - mobile app uses Thai)
  const normalizeWeather = (weather) => {
    return weather || '';
  };

  // Helper function to normalize time value (no conversion needed - mobile app uses Thai)
  const normalizeTime = (time) => {
    return time || '';
  };

  const handleOpenEditDialog = (record) => {
    console.log('Opening edit dialog for record:', record.id);
    console.log('Record location.waterSource:', record.location?.waterSource);
    setEditingRecord(record);

    // Extract day, month, year from catchDate
    let day = '';
    let month = '';
    let year = '';
    if (record.catchDate) {
      const date = typeof record.catchDate === 'string' ? new Date(record.catchDate) : record.catchDate;
      if (date && !isNaN(date.getTime())) {
        day = String(date.getDate());
        month = String(date.getMonth() + 1);
        year = String(date.getFullYear() + 543); // Convert to Buddhist year
      }
    }

    // Normalize waterSource to English value for radio button selection
    const normalizedWaterSource = normalizeWaterSource(record.location?.waterSource);
    console.log('Normalized waterSource:', normalizedWaterSource);

    // Normalize weather to English value for radio button selection
    const normalizedWeather = normalizeWeather(record.weather);
    console.log('Normalized weather:', normalizedWeather);

    // Normalize startTime and endTime
    const normalizedStartTime = normalizeTime(record.startTime);
    const normalizedEndTime = normalizeTime(record.endTime);
    console.log('Normalized startTime:', normalizedStartTime);
    console.log('Normalized endTime:', normalizedEndTime);

    // Load fishingGear data
    const fishingGearData = record.fishingGear || {};
    console.log('fishingGearData from record:', fishingGearData);

    const formData = {
      verified: record.verified || false,
      notes: record.notes || '',
      weather: normalizedWeather,
      waterLevel: record.waterLevel || '',
      totalWeight: record.totalWeight || 0,
      totalValue: record.totalValue || 0,
      method: record.method || '',
      catchDate: record.catchDate,
      catchDay: day,
      catchMonth: month,
      catchYear: year,
      startTime: normalizedStartTime,
      endTime: normalizedEndTime,
      location: {
        province: record.location?.province || '',
        district: record.location?.district || '',
        subDistrict: record.location?.subDistrict || '',
        waterSource: normalizedWaterSource,
        spotName: record.location?.spotName || ''
      },
      fishingGear: {
        name: fishingGearData.name || '',
        details: {
          quantity: fishingGearData.details?.quantity || '',
          size: fishingGearData.details?.size || '',
          length: fishingGearData.details?.length || '',
          meshSize: fishingGearData.details?.meshSize || '',
          depth: fishingGearData.details?.depth || '',
          custom: fishingGearData.details?.custom || ''
        }
      },
      fishData: record.fishData ? [...record.fishData] : []
    };

    console.log('Setting editFormData:', formData);
    console.log('editFormData.location.waterSource:', formData.location.waterSource);

    setEditFormData(formData);
    setOpenEditDialog(true);
  };

  const handleCloseEditDialog = () => {
    setOpenEditDialog(false);
    setEditingRecord(null);
    setEditFormData({
      verified: false,
      notes: '',
      weather: '',
      waterLevel: '',
      totalWeight: 0,
      totalValue: 0,
      method: '',
      catchDate: '',
      catchDay: '',
      catchMonth: '',
      catchYear: '',
      startTime: '',
      endTime: '',
      location: {
        province: '',
        district: '',
        subDistrict: '',
        waterSource: '',
        spotName: ''
      },
      fishingGear: {
        name: '',
        details: {
          quantity: '',
          size: '',
          length: '',
          meshSize: '',
          depth: '',
          custom: ''
        }
      }
    });
  };

  const handleEditFormChange = (field, value) => {
    console.log('handleEditFormChange:', field, '=', value);
    if (field.startsWith('location.')) {
      const locationField = field.split('.')[1];
      setEditFormData(prev => ({
        ...prev,
        location: {
          ...prev.location,
          [locationField]: value
        }
      }));
    } else {
      setEditFormData(prev => {
        const newData = {
          ...prev,
          [field]: value
        };
        console.log('Updated editFormData:', newData);
        return newData;
      });
    }
  };

  const handleFishDataChange = (index, field, value) => {
    setEditFormData(prev => {
      const updatedFishData = [...prev.fishData];
      updatedFishData[index] = {
        ...updatedFishData[index],
        [field]: value
      };
      return {
        ...prev,
        fishData: updatedFishData
      };
    });
  };

  const handleFishingGearChange = (field, value) => {
    if (field === 'name') {
      setEditFormData(prev => ({
        ...prev,
        fishingGear: {
          ...prev.fishingGear,
          name: value
        }
      }));
    } else {
      // field is a details field
      setEditFormData(prev => ({
        ...prev,
        fishingGear: {
          ...prev.fishingGear,
          details: {
            ...prev.fishingGear.details,
            [field]: value
          }
        }
      }));
    }
  };

  const handleImageUpload = async (index, file) => {
    if (!file || !editingRecord) return;

    // Validate file type
    if (!file.type.startsWith('image/')) {
      alert('กรุณาเลือกไฟล์รูปภาพเท่านั้น');
      return;
    }

    // Validate file size (max 5MB)
    if (file.size > 5 * 1024 * 1024) {
      alert('ขนาดไฟล์ต้องไม่เกิน 5MB');
      return;
    }

    setUploadingImages(prev => ({ ...prev, [index]: true }));

    try {
      // Debug: Check authentication
      console.log('Current auth state:', auth.currentUser);
      console.log('User UID:', auth.currentUser?.uid);

      if (!auth.currentUser) {
        throw new Error('ไม่พบข้อมูลการเข้าสู่ระบบ กรุณาเข้าสู่ระบบใหม่');
      }

      // Create unique filename
      const timestamp = Date.now();
      const fileName = `fish_${index}_${timestamp}.${file.name.split('.').pop()}`;
      // Use correct path format: fishing-records/{recordId}/{fileName}
      const storagePath = `fishing-records/${editingRecord.id}/${fileName}`;
      console.log('Uploading to path:', storagePath);

      const storageRef = ref(storage, storagePath);

      // Upload file
      console.log('Starting upload...');
      await uploadBytes(storageRef, file);
      console.log('Upload successful');

      // Get download URL
      const downloadURL = await getDownloadURL(storageRef);
      console.log('Download URL:', downloadURL);

      // Update fish data with new photo URL
      handleFishDataChange(index, 'photo', downloadURL);

      alert('อัปโหลดรูปภาพสำเร็จ');
    } catch (error) {
      console.error('Error uploading image:', error);
      console.error('Error code:', error.code);
      console.error('Error message:', error.message);
      alert('เกิดข้อผิดพลาดในการอัปโหลดรูปภาพ: ' + error.message);
    } finally {
      setUploadingImages(prev => ({ ...prev, [index]: false }));
    }
  };

  const handleSaveEdit = async () => {
    console.log('=== handleSaveEdit called ===');
    console.log('editFormData:', editFormData);

    if (!editingRecord) {
      console.log('No editing record, returning');
      return;
    }

    setEditLoading(true);

    try {
      // Prepare fishList data for mobile app format.
      // editFormData.fishData is positionally aligned with the record's original
      // fishList — carry over each fish's stable identity so the server's strict
      // verification merge can still match a per-fish-verified fish. Dropping the
      // stored `id` (or flipping the photo used in the legacy fingerprint) made
      // the merge fail with 409 → the generic "เกิดข้อผิดพลาดในการอัพเดทข้อมูล"
      // whenever a reviewed fish was edited (looked like "can't save without a photo").
      const originalFishList = Array.isArray(editingRecord.fishList) ? editingRecord.fishList : [];
      const fishList = editFormData.fishData.map((fish, index) => {
        const original = originalFishList[index] || {};
        // Keep the original photo unless the user explicitly set a new one, so the
        // legacy fingerprint (photo+name) stays stable for reviewed fish.
        const photo = fish.photo || original.photo || null;
        const item = {
          name: fish.species,
          localName: fish.localName ?? '', // preserve local_name; omitting it here dropped it from fishList on every save
          count: fish.quantity,
          weight: fish.weight,
          price: fish.weight > 0 ? (fish.estimatedValue / fish.weight) : 0,
          photo,
          minLength: fish.minLength,
          maxLength: fish.maxLength
        };
        // Preserve the stable per-fish id when the record uses ids (id-based merge).
        if (original.id != null && original.id !== '') item.id = original.id;
        return item;
      });

      // คำนวณ totalWeight/totalValue จาก fishData ทุกรายการ
      // (server always recomputes these from fishList regardless — see api/fishing-records/[id]/route.js —
      // but the client should still send values consistent with what it's actually submitting)
      const calculatedTotalWeight = editFormData.fishData.reduce(
        (sum, fish) => sum + (parseFloat(fish.weight) || 0),
        0
      );
      const calculatedTotalValue = editFormData.fishData.reduce(
        (sum, fish) => sum + (parseFloat(fish.estimatedValue) || 0),
        0
      );

      // Prepare update data
      const updateData = {
        fishList: fishList, // For mobile app compatibility
        fishData: editFormData.fishData, // For dashboard
        weather: editFormData.weather || '',
        waterLevel: editFormData.waterLevel || '',
        method: editFormData.method || '',
        notes: editFormData.notes || '',
        location: Object.fromEntries(
          ['spotName', 'waterSource'].filter(key => editFormData.location?.[key] !== editingRecord.location?.[key])
            .map(key => [key, editFormData.location[key]])
        ),
        waterSource: editFormData.location?.waterSource || '', // Mobile App reads waterSource at root level
        fishingGear: editFormData.fishingGear || {},
        startTime: editFormData.startTime || '',
        endTime: editFormData.endTime || '',
        totalWeight: calculatedTotalWeight,
        totalValue: calculatedTotalValue
      };

      console.log('catchDay:', editFormData.catchDay);
      console.log('catchMonth:', editFormData.catchMonth);
      console.log('catchYear:', editFormData.catchYear);

      // Update catchDate if day, month, year were changed
      if (editFormData.catchDay && editFormData.catchMonth && editFormData.catchYear) {
        console.log('=== Building new catchDate ===');
        // Get original time from existing catchDate
        const originalDate = typeof editingRecord.catchDate === 'string'
          ? new Date(editingRecord.catchDate)
          : editingRecord.catchDate;

        // Get local hours, minutes, seconds to preserve exact time
        const hours = originalDate.getHours();
        const minutes = originalDate.getMinutes();
        const seconds = originalDate.getSeconds();
        const milliseconds = originalDate.getMilliseconds();

        // Convert Buddhist year to Gregorian year
        const gregorianYear = parseInt(editFormData.catchYear) - 543;
        const month = parseInt(editFormData.catchMonth) - 1;
        const day = parseInt(editFormData.catchDay);

        // Create new date with updated day/month/year but keep original time in local timezone
        const newDate = new Date(
          gregorianYear,
          month,
          day,
          hours,
          minutes,
          seconds,
          milliseconds
        );

        console.log('Original date:', originalDate.toISOString());
        console.log('New date:', newDate.toISOString());
        console.log('Day:', day, 'Month:', month + 1, 'Year:', gregorianYear);
        console.log('Time preserved:', hours, ':', minutes, ':', seconds);

        // catchDate is sent as an ISO string over HTTP; the API converts it to a Timestamp server-side
        updateData.catchDate = newDate.toISOString();
      }

      // Update via API so the server-side field whitelist and validation apply
      const response = await authFetch(`/api/fishing-records/${editingRecord.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updateData)
      });
      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(result.error || 'ไม่สามารถอัพเดทข้อมูลได้');
      }

      console.log('Update successful!');
      console.log('Updated data:', updateData);
      console.log('fishList:', updateData.fishList);
      console.log('fishData:', updateData.fishData);

      // Wait a bit for Firestore to sync
      await new Promise(resolve => setTimeout(resolve, 500));

      // Refresh records list and stats
      await fetchRecords();
      await fetchStats();
      console.log('Records refreshed!');
      handleCloseEditDialog();
      alert('อัพเดทข้อมูลสำเร็จ');
    } catch (error) {
      console.error('Error updating record:', error);
      // แสดงข้อความจริงจาก API ด้วย เดิม alert รวมทุกกรณีเป็นข้อความเดียว
      // ทำให้ 409 (เช่น รายการถูกแก้จากที่อื่น ต้องรีโหลด) ดูเหมือนบั๊กทั่วไป
      alert(`เกิดข้อผิดพลาดในการอัพเดทข้อมูล${error?.message ? `: ${error.message}` : ''}`);
    } finally {
      setEditLoading(false);
    }
  };

  // Export functions
  const handleExportMenuOpen = (event) => {
    setExportMenuAnchor(event.currentTarget);
  };

  const handleExportMenuClose = () => {
    setExportMenuAnchor(null);
  };

  const handleExportCSV = () => {
    const sortedRecords = [...filteredRecords].sort((a, b) =>
      (a.fisherName || '').localeCompare(b.fisherName || '', 'th')
    );

    // CSV headers
    const headers = [
      'ลำดับ',
      'ชื่อชาวประมง',
      'วันที่จับ',
      'จังหวัด',
      'แหล่งน้ำ',
      'น้ำหนักรวม (กก.)',
      'มูลค่ารวม (บาท)',
      'ผู้บันทึก',
      'สถานะ'
    ];

    // CSV rows
    const rows = sortedRecords.map((record, index) => {
      const catchDate = typeof record.catchDate === 'string'
        ? new Date(record.catchDate)
        : record.catchDate;

      return [
        index + 1,
        record.fisherName || '-',
        formatDateTime(catchDate),
        record.location?.province || '-',
        record.location?.waterSource || '-',
        record.totalWeight || 0,
        record.totalValue || 0,
        record.recordedBy?.name || '-',
        record.verified ? 'ยืนยันแล้ว' : 'รอยืนยัน'
      ];
    });

    // Create CSV content
    const csvContent = [
      headers.join(','),
      ...rows.map(row => row.map(cell => `"${cell}"`).join(','))
    ].join('\n');

    // Add BOM for Excel UTF-8 support
    const BOM = '\uFEFF';
    const blob = new Blob([BOM + csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);

    link.setAttribute('href', url);
    link.setAttribute('download', `รายงานการจับปลา_${new Date().toLocaleDateString('th-TH')}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    handleExportMenuClose();
  };

  // Export the FULL filtered set as a server-generated PDF. Uses the same
  // filters as the table/fetch, and authFetch because the endpoint is
  // role-gated (admin/researcher/government).
  const handleExportPDF = async () => {
    handleExportMenuClose();
    try {
      setExportingPDF(true);
      const params = new URLSearchParams({
        ...(debouncedSearchTerm && { search: debouncedSearchTerm }),
        ...(dateFilter !== 'all' && { dateFilter }),
        ...(verifiedFilter !== 'all' && { verifiedStatus: verifiedFilter }),
        dataset: datasetFilter,
      });

      const response = await authFetch(`/api/fishing-records/export-pdf?${params}`);
      if (!response.ok) {
        throw new Error(`Export failed (${response.status})`);
      }

      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `รายงานการจับปลา_${new Date().toLocaleDateString('th-TH')}.pdf`;
      link.style.visibility = 'hidden';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error('Error exporting PDF:', err);
      alert('ไม่สามารถส่งออก PDF ได้ กรุณาลองใหม่อีกครั้ง');
    } finally {
      setExportingPDF(false);
    }
  };

  const handleOpenPrintView = () => {
    setOpenPrintDialog(true);
    handleExportMenuClose();
  };

  const handleClosePrintView = () => {
    setOpenPrintDialog(false);
  };

  const handlePrint = () => {
    window.print();
  };

  const handleDeleteRecord = async () => {
    if (!deletingRecord) return;

    setDeleteLoading(true);

    try {
      // Archive atomically; images remain available for restore.
      const response = await authFetch(`/api/fishing-records/${deletingRecord.id}`, {
        method: 'DELETE'
      });
      const result = await response.json();

      if (!response.ok || !result.success) {
        if (response.status === 404) {
          alert('ไม่พบข้อมูลที่ต้องการลบ');
          return;
        }
        throw new Error(result.error || 'ไม่สามารถลบข้อมูลได้');
      }

      // Refresh records list and stats
      if (records.length === 1 && page > 0) setPage(page - 1);
      else fetchRecords();
      fetchStats();
      handleCloseDeleteDialog();
      alert('ย้ายรายการไปถังขยะแล้ว สามารถกู้คืนได้จากปุ่มถังขยะ');
    } catch (error) {
      console.error('Error deleting record:', error);
      alert('เกิดข้อผิดพลาดในการลบข้อมูล: ' + error.message);
    } finally {
      setDeleteLoading(false);
    }
  };

  const handleToggleVerification = async () => {
    if (!selectedRecord) return;

    const newVerifiedStatus = !selectedRecord.verified;

    try {
      const response = await authFetch(`/api/fishing-records/${selectedRecord.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          verified: newVerifiedStatus
        }),
      });

      const result = await response.json();

      if (result.success) {
        // Refresh records list and stats
        fetchRecords();
        fetchStats();
        // Update selected record
        setSelectedRecord(prev => ({
          ...prev,
          verified: newVerifiedStatus
        }));
        alert(newVerifiedStatus ? 'ยืนยันข้อมูลสำเร็จ' : 'ยกเลิกการยืนยันสำเร็จ');
      } else {
        alert('เกิดข้อผิดพลาด: ' + (result.error || 'ไม่สามารถอัพเดทสถานะได้'));
      }
    } catch (error) {
      console.error('Error toggling verification:', error);
      alert('เกิดข้อผิดพลาดในการอัพเดทสถานะ');
    }
  };

  const handleChangePage = (_event, newPage) => {
    setPage(newPage);
  };

  const handleChangeRowsPerPage = (event) => {
    setRowsPerPage(parseInt(event.target.value, 10));
    setPage(0);
  };

  if (!canViewRecords) {
    return (
      <DashboardLayout>
        <Alert severity="error">
          คุณไม่มีสิทธิ์เข้าถึงข้อมูลการจับปลา
        </Alert>
      </DashboardLayout>
    );
  }

  if (initialLoading) {
    return (
      <DashboardLayout>
        <Typography>กำลังโหลดข้อมูลการจับปลา...</Typography>
      </DashboardLayout>
    );
  }

  // No need for client-side slicing - API handles pagination
  const paginatedRecords = filteredRecords;

  return (
    <DashboardLayout>
      <Box>
        {/* Header */}
        <Box mb={3}>
          <Box
            sx={{
              display: 'flex',
              flexDirection: { xs: 'column', sm: 'row' },
              justifyContent: 'space-between',
              alignItems: { xs: 'flex-start', sm: 'center' },
              gap: 2
            }}
          >
            <Box>
              <Typography variant="h4" gutterBottom>
                รายการการจับปลา
              </Typography>
              <Typography variant="body1" color="text.secondary">
                ข้อมูลการจับปลาจากแอพพลิเคชั่นมือถือของชาวประมง
              </Typography>
            </Box>
            {canManageRecords && (
              <Button
                component={Link}
                href="/fishing/records/new"
                variant="contained"
                startIcon={<Add />}
              >
                บันทึกการจับปลา
              </Button>
            )}
          </Box>
          {error && (
            <Alert severity="warning" sx={{ mt: 2 }}>
              {error}
            </Alert>
          )}
        </Box>

        {/* Stats Cards */}
        <Grid container spacing={2} mb={3}>
          <Grid item xs={12} sm={6} md={3}>
            <Card>
              <CardContent>
                <Box display="flex" alignItems="center" gap={2}>
                  <Avatar sx={{ bgcolor: 'primary.main' }}>
                    <Agriculture />
                  </Avatar>
                  <Box>
                    <Typography variant="h5" fontWeight="bold">
                      {stats.totalRecords}
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      รายการทั้งหมด
                    </Typography>
                  </Box>
                </Box>
              </CardContent>
            </Card>
          </Grid>
          <Grid item xs={12} sm={6} md={3}>
            <Card>
              <CardContent>
                <Box display="flex" alignItems="center" gap={2}>
                  <Avatar sx={{ bgcolor: 'success.main' }}>
                    <Scale />
                  </Avatar>
                  <Box>
                    <Typography variant="h5" fontWeight="bold">
                      {stats.totalWeight.toFixed(1)}
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      น้ำหนักรวม (กก.)
                    </Typography>
                  </Box>
                </Box>
              </CardContent>
            </Card>
          </Grid>
          <Grid item xs={12} sm={6} md={3}>
            <Card>
              <CardContent>
                <Box display="flex" alignItems="center" gap={2}>
                  <Avatar sx={{ bgcolor: 'info.main' }}>
                    <Schedule />
                  </Avatar>
                  <Box>
                    <Typography variant="h5" fontWeight="bold">
                      {stats.verifiedCount}
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      ยืนยันแล้ว
                    </Typography>
                  </Box>
                </Box>
              </CardContent>
            </Card>
          </Grid>
          <Grid item xs={12} sm={6} md={3}>
            <Card>
              <CardContent>
                <Box display="flex" alignItems="center" gap={2}>
                  <Avatar sx={{ bgcolor: 'warning.main' }}>
                    <HourglassEmpty />
                  </Avatar>
                  <Box>
                    <Typography variant="h5" fontWeight="bold">
                      {stats.unverifiedCount}
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      รอยืนยัน
                    </Typography>
                  </Box>
                </Box>
              </CardContent>
            </Card>
          </Grid>
        </Grid>

        {/* Filters */}
        <Card sx={{ mb: 2 }}>
          <CardContent>
            <Grid container spacing={2} alignItems="center">
              <Grid item xs={12} md={3}>
                <TextField
                  fullWidth
                  size="small"
                  placeholder="ค้นหาชื่อชาวประมง, ชนิดปลา, จังหวัด..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  InputProps={{
                    startAdornment: (
                      <InputAdornment position="start">
                        <Search />
                      </InputAdornment>
                    ),
                    endAdornment: searchLoading && (
                      <InputAdornment position="end">
                        <CircularProgress size={16} />
                      </InputAdornment>
                    )
                  }}
                />
              </Grid>
              <Grid item xs={12} md={2}>
                <FormControl fullWidth size="small">
                  <InputLabel>ชุดข้อมูล</InputLabel>
                  <Select value={datasetFilter} onChange={(e) => setDatasetFilter(e.target.value)} label="ชุดข้อมูล">
                    <MenuItem value="primary">ข้อมูลหลักปี 2569</MenuItem>
                    <MenuItem value="historical">ข้อมูลย้อนหลัง</MenuItem>
                    <MenuItem value="all">ทุกชุดข้อมูล</MenuItem>
                  </Select>
                </FormControl>
              </Grid>
              <Grid item xs={12} md={2}>
                <FormControl fullWidth size="small">
                  <InputLabel>ช่วงเวลา</InputLabel>
                  <Select
                    value={dateFilter}
                    onChange={(e) => setDateFilter(e.target.value)}
                    label="ช่วงเวลา"
                  >
                    <MenuItem value="all">ทั้งหมด</MenuItem>
                    <MenuItem value="today">วันนี้</MenuItem>
                    <MenuItem value="week">7 วันที่แล้ว</MenuItem>
                    <MenuItem value="month">30 วันที่แล้ว</MenuItem>
                  </Select>
                </FormControl>
              </Grid>
              <Grid item xs={12} md={2}>
                <FormControl fullWidth size="small">
                  <InputLabel>สถานะ</InputLabel>
                  <Select
                    value={verifiedFilter}
                    onChange={(e) => setVerifiedFilter(e.target.value)}
                    label="สถานะ"
                  >
                    <MenuItem value="all">ทั้งหมด</MenuItem>
                    <MenuItem value="verified">ยืนยันแล้ว</MenuItem>
                    <MenuItem value="unverified">รอยืนยัน</MenuItem>
                  </Select>
                </FormControl>
              </Grid>
              <Grid item xs={12} md={3}>
                <Button
                  variant="outlined"
                  startIcon={<Download />}
                  size="small"
                  fullWidth
                  onClick={handleExportMenuOpen}
                >
                  ส่งออก
                </Button>
              </Grid>
            </Grid>
          </CardContent>
        </Card>

        {canManageRecords && <Box sx={{ mb: 2 }}><Button variant="outlined" onClick={() => setOpenTrash(true)}>ถังขยะ</Button></Box>}
        {canManageRecords && <RecordsTrashDialog open={openTrash} onClose={() => setOpenTrash(false)} onRestored={() => { fetchRecords(); fetchStats(); }} />}

        {/* Records Table */}
        <Card>
          <CardContent sx={{ p: 0 }}>
            <TableContainer>
              <Table>
                <TableHead>
                  <TableRow>
                    <TableCell>ลำดับ</TableCell>
                    <TableCell>ชาวประมง</TableCell>
                    <TableCell>วันที่จับ</TableCell>
                    <TableCell>สถานที่</TableCell>
                    <TableCell>น้ำหนัก (กก.)</TableCell>
                    <TableCell>ผู้บันทึก</TableCell>
                    <TableCell>สถานะ</TableCell>
                    <TableCell>การจ่าย</TableCell>
                    <TableCell align="center">จัดการ</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {paginatedRecords.map((record, index) => (
                    <TableRow key={record.id} hover>
                      <TableCell>
                        <Typography variant="body2" fontWeight="medium">
                          {page * rowsPerPage + index + 1}
                        </Typography>
                      </TableCell>
                      <TableCell>
                        <Box>
                          <Typography variant="body2" fontWeight="medium">
                            {record.fisherName}
                          </Typography>
                          <Typography variant="caption" color="text.secondary">
                            {record.fisherVillage || '-'}
                          </Typography>
                        </Box>
                      </TableCell>
                      <TableCell>
                        <Box>
                          {/* วันที่จับ */}
                          <Typography variant="body2" fontWeight="medium">
                            {formatDateTime(typeof record.catchDate === 'string' ? new Date(record.catchDate) : record.catchDate)}
                          </Typography>

                          {/* ชื่อปลาและรูปปลา */}
                          {(() => {
                            // Support both fishList and fishData
                            const fishData = [];

                            // Check fishList first (from mobile app)
                            if (record.fishList && Array.isArray(record.fishList)) {
                              record.fishList.forEach(fish => {
                                fishData.push({
                                  name: fish.name || fish.species || 'ไม่ระบุ',
                                  photo: fish.photo
                                });
                              });
                            }

                            // Check fishData (from dashboard)
                            if (fishData.length === 0 && record.fishData && Array.isArray(record.fishData)) {
                              record.fishData.forEach(fish => {
                                fishData.push({
                                  name: fish.species || fish.name || 'ไม่ระบุ',
                                  photo: fish.photo
                                });
                              });
                            }

                            if (fishData.length === 0) return null;

                            // Get fish images
                            const fishImages = fishData.filter(f => f.photo).map(f => f.photo);

                            return (
                              <Box sx={{ mt: 0.5 }}>
                                {/* ชื่อปลา */}
                                <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 0.5 }}>
                                  {record.fishData
                                    .slice(0, 3)
                                    .map(fish => fish.localName ? `${fish.species} (${fish.localName})` : fish.species)
                                    .join(', ')
                                  }
                                  {record.fishData.length > 3 && ` +${record.fishData.length - 3}`}
                                </Typography>

                                {/* รูปปลา */}
                                {fishImages.length > 0 && (
                                  <Box display="flex" gap={0.5}>
                                    {fishImages.slice(0, 3).map((photo, fishIndex) => (
                                      <Avatar
                                        key={fishIndex}
                                        src={photo}
                                        sx={{
                                          width: 24,
                                          height: 24,
                                          border: '1px solid',
                                          borderColor: 'divider',
                                          cursor: 'pointer'
                                        }}
                                        onClick={() => handleOpenImageDialog(photo)}
                                      />
                                    ))}
                                    {fishImages.length > 3 && (
                                      <Avatar
                                        sx={{
                                          width: 24,
                                          height: 24,
                                          bgcolor: 'grey.300',
                                          fontSize: '0.7rem',
                                          color: 'text.secondary'
                                        }}
                                      >
                                        +{fishImages.length - 3}
                                      </Avatar>
                                    )}
                                  </Box>
                                )}
                              </Box>
                            );
                          })()}
                        </Box>
                      </TableCell>
                      <TableCell>
                        <Box>
                          <Typography variant="body2">
                            {record.location?.province || record.location?.spotName || 'ไม่ระบุ'}
                          </Typography>
                          <Typography variant="caption" color="text.secondary">
                            {record.location?.waterSource || '-'}
                          </Typography>
                        </Box>
                      </TableCell>
                      <TableCell>
                        <Typography variant="body2" fontWeight="medium">
                          {parseFloat((record.totalWeight || 0).toFixed(2))} กก.
                        </Typography>
                      </TableCell>
                      <TableCell>
                        <Box>
                          <Typography
                            variant="body2"
                            fontWeight="medium"
                            sx={{
                              color: record.recordedBy?.role === 'researcher' ? 'primary.main' : 'text.primary'
                            }}
                          >
                            {record.recordedBy?.name || 'ไม่ระบุ'}
                          </Typography>
                          <Typography
                            variant="caption"
                            sx={{
                              color: record.recordedBy?.role === 'researcher' ? 'primary.main' : 'text.secondary',
                              fontWeight: record.recordedBy?.role === 'researcher' ? 'medium' : 'normal'
                            }}
                          >
                            {getRoleDisplayName(record.recordedBy?.role)}
                          </Typography>
                        </Box>
                      </TableCell>
                      <TableCell>
                        <Chip
                          label={record.verified ? 'ยืนยันแล้ว' : 'รอยืนยัน'}
                          color={record.verified ? 'success' : 'warning'}
                          size="small"
                        />
                      </TableCell>
                      <TableCell>
                        {record.isPaid ? (
                          <Chip
                            label="จ่ายแล้ว"
                            color="success"
                            size="small"
                          />
                        ) : (
                          <Chip
                            label="ยังไม่จ่าย"
                            color="default"
                            size="small"
                            variant="outlined"
                          />
                        )}
                      </TableCell>
                      <TableCell align="center">
                        <IconButton
                          size="small"
                          onClick={() => handleViewRecord(record)}
                          title="ดูรายละเอียด"
                        >
                          <Visibility fontSize="small" />
                        </IconButton>
                        {canManageRecords && (
                          <>
                            <IconButton
                              size="small"
                              title="แก้ไข"
                              onClick={() => handleOpenEditDialog(record)}
                            >
                              <Edit fontSize="small" />
                            </IconButton>
                            <IconButton
                              size="small"
                              color="error"
                              title="ลบ"
                              onClick={() => handleOpenDeleteDialog(record)}
                            >
                              <Delete fontSize="small" />
                            </IconButton>
                          </>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
            <TablePagination
              component="div"
              count={filteredTotalRecords}
              page={page}
              onPageChange={handleChangePage}
              rowsPerPage={rowsPerPage}
              onRowsPerPageChange={handleChangeRowsPerPage}
              labelRowsPerPage="แถวต่อหน้า:"
              labelDisplayedRows={({ from, to, count }) => `${from}–${to} จาก ${count}`}
            />
          </CardContent>
        </Card>

        {/* Record Detail Dialog */}
        <Dialog
          open={openDialog}
          onClose={handleCloseDialog}
          maxWidth="md"
          fullWidth
        >
          <DialogTitle>
            รายละเอียดการจับปลา - {selectedRecord?.id}
          </DialogTitle>
          <DialogContent>
            {selectedRecord && (
              <Box>
                {/* Fisher Profile Photo */}
                {selectedRecord.fisherProfile?.profilePhoto && (
                  <Box sx={{ mb: 3, display: 'flex', justifyContent: 'center' }}>
                    <Box
                      component="img"
                      src={selectedRecord.fisherProfile.profilePhoto}
                      alt={selectedRecord.fisherName}
                      onClick={() => handleOpenImageDialog(selectedRecord.fisherProfile.profilePhoto)}
                      sx={{
                        width: 150,
                        height: 150,
                        objectFit: 'cover',
                        borderRadius: '50%',
                        border: '3px solid',
                        borderColor: 'primary.main',
                        cursor: 'pointer',
                        transition: 'transform 0.2s, box-shadow 0.2s',
                        '&:hover': {
                          transform: 'scale(1.05)',
                          boxShadow: 4
                        }
                      }}
                      onError={(e) => {
                        e.target.onerror = null;
                        e.target.style.display = 'none';
                      }}
                    />
                  </Box>
                )}

                {/* Fisher Info */}
                <Typography variant="h6" gutterBottom sx={{ mt: 2 }}>
                  ข้อมูลชาวประมง
                </Typography>
                <Grid container spacing={2}>
                  <Grid item xs={12}>
                    <Typography variant="body2">
                      <strong>ชื่อ:</strong> {selectedRecord.fisherName}
                    </Typography>
                  </Grid>
                </Grid>

                {/* Catch Info */}
                <Typography variant="h6" gutterBottom sx={{ mt: 2 }}>
                  ข้อมูลการจับปลา
                </Typography>
                <Grid container spacing={2}>
                  <Grid item xs={6}>
                    <Typography variant="body2">
                      <strong>วันที่จับ:</strong> {formatDateTime(typeof selectedRecord.catchDate === 'string' ? new Date(selectedRecord.catchDate) : selectedRecord.catchDate)}
                    </Typography>
                  </Grid>
                  <Grid item xs={6}>
                    <Typography variant="body2">
                      <strong>สภาพอากาศ:</strong> {selectedRecord.weather}
                    </Typography>
                  </Grid>
                  <Grid item xs={6}>
                    <Typography variant="body2">
                      <strong>วิธีการ:</strong> {getMethodLabel(selectedRecord.method)}
                    </Typography>
                  </Grid>
                  {selectedRecord.fishingGear?.details && (
                    <Grid item xs={12}>
                      <Typography variant="body2">
                        <strong>รายละเอียดเครื่องมือ:</strong>{' '}
                        {typeof selectedRecord.fishingGear.details === 'object'
                          ? Object.entries(selectedRecord.fishingGear.details)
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
                              .join(', ')
                          : selectedRecord.fishingGear.details
                        }
                      </Typography>
                    </Grid>
                  )}
                </Grid>

                {/* Location */}
                <Typography variant="h6" gutterBottom sx={{ mt: 2 }}>
                  สถานที่
                </Typography>
                <Grid container spacing={2}>
                  <Grid item xs={12}>
                    <Typography variant="body2">
                      <strong>ตำแหน่งการจับปลา:</strong> {selectedRecord.location.province}
                    </Typography>
                  </Grid>
                  <Grid item xs={12}>
                    <Typography variant="body2">
                      <strong>แหล่งน้ำ:</strong> {getWaterSourceLabel(selectedRecord.location.waterSource)}
                    </Typography>
                  </Grid>
                </Grid>

                {/* Fish Data */}
                <Typography variant="h6" gutterBottom sx={{ mt: 2 }}>
                  ข้อมูลปลาที่จับได้
                </Typography>
                {selectedRecord.fishData.map((fish, index) => (
                  <Card key={index} sx={{ mb: 1 }}>
                    <CardContent sx={{ py: 1 }}>
                      <Grid container spacing={2} alignItems="center">
                        {/* Fish Image */}
                        {fish.photo && (
                          <Grid item xs={12} sm={2}>
                            <Box
                              component="img"
                              src={fish.photo}
                              alt={fish.species}
                              onClick={() => handleOpenImageDialog(fish.photo)}
                              sx={{
                                width: '100%',
                                height: 80,
                                objectFit: 'cover',
                                borderRadius: 1,
                                border: '1px solid',
                                borderColor: 'divider',
                                cursor: 'pointer',
                                transition: 'transform 0.2s, box-shadow 0.2s',
                                '&:hover': {
                                  transform: 'scale(1.05)',
                                  boxShadow: 2
                                }
                              }}
                              onError={(e) => {
                                e.target.onerror = null;
                                e.target.src = 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="100" height="100"%3E%3Crect fill="%23ddd" width="100" height="100"/%3E%3Ctext fill="%23999" x="50%25" y="50%25" dominant-baseline="middle" text-anchor="middle" font-family="Arial" font-size="14"%3ENo Image%3C/text%3E%3C/svg%3E';
                              }}
                            />
                          </Grid>
                        )}
                        <Grid item xs={12} sm={fish.photo ? 2.5 : 3}>
                          <Typography variant="body2">
                            <strong>
                              {fish.species}
                              {fish.localName && ` (${fish.localName})`}
                            </strong>
                          </Typography>
                        </Grid>
                        <Grid item xs={4} sm={fish.photo ? 2.5 : 3}>
                          <Typography variant="body2">
                            จำนวน: {fish.quantity} ตัว
                          </Typography>
                        </Grid>
                        <Grid item xs={4} sm={fish.photo ? 2.5 : 3}>
                          <Typography variant="body2">
                            น้ำหนัก: {fish.weight} กก.
                          </Typography>
                        </Grid>
                      </Grid>
                    </CardContent>
                  </Card>
                ))}

                {/* Summary */}
                <Typography variant="h6" gutterBottom sx={{ mt: 2 }}>
                  สรุป
                </Typography>
                <Grid container spacing={2}>
                  <Grid item xs={12}>
                    <Typography variant="body2">
                      <strong>น้ำหนักรวม:</strong> {parseFloat((selectedRecord.totalWeight || 0).toFixed(2))} กก.
                    </Typography>
                  </Grid>
                </Grid>

                {/* Images */}
                {selectedRecord.images && selectedRecord.images.length > 0 && (
                  <>
                    <Typography variant="h6" gutterBottom sx={{ mt: 2 }}>
                      รูปภาพ
                    </Typography>
                    <Box display="flex" gap={1}>
                      {selectedRecord.images.map((image, index) => (
                        <Chip
                          key={index}
                          icon={<PhotoCamera />}
                          label={image}
                          variant="outlined"
                          size="small"
                        />
                      ))}
                    </Box>
                  </>
                )}
              </Box>
            )}
          </DialogContent>
          <DialogActions>
            <Button onClick={handleCloseDialog}>ปิด</Button>
            {canManageRecords && (
              <Button
                variant="contained"
                onClick={handleToggleVerification}
                color={selectedRecord?.verified ? 'warning' : 'primary'}
              >
                {selectedRecord?.verified ? 'ยกเลิกยืนยัน' : 'ยืนยันข้อมูล'}
              </Button>
            )}
          </DialogActions>
        </Dialog>

        {/* Development Notice */}
        <Alert severity="info" sx={{ mt: 3 }}>
          <Typography variant="body2">
            <strong>หมายเหตุ:</strong> ระบบเชื่อมต่อกับ Firebase Firestore แล้ว
            {records.length === 0 ?
              ' ยังไม่มีข้อมูลในฐานข้อมูล กำลังแสดงข้อมูลตัวอย่าง' :
              ' กำลังแสดงข้อมูลจาก Firestore'}
          </Typography>
        </Alert>

        {/* Delete Confirmation Dialog */}
        <Dialog
          open={openDeleteDialog}
          onClose={deleteLoading ? undefined : handleCloseDeleteDialog}
          maxWidth="sm"
          fullWidth
        >
          <DialogTitle>ย้ายรายการไปถังขยะ</DialogTitle>
          <DialogContent>
            <Alert severity="warning" sx={{ mb: 2 }}>
              รายการนี้จะไม่รวมในสถิติและรายงาน ข้อมูลและรูปภาพยังเก็บไว้และสามารถกู้คืนได้
            </Alert>
            {deletingRecord && (
              <Box>
                <Typography variant="body1" gutterBottom>
                  <strong>รายละเอียดที่จะลบ:</strong>
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  • ชาวประมง: {deletingRecord.fisherName || deletingRecord.fisherVillage || 'ไม่ระบุ'}
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  • วันที่: {deletingRecord.catchDate ? new Date(deletingRecord.catchDate).toLocaleDateString('th-TH') : '-'}
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  • น้ำหนักรวม: {deletingRecord.totalWeight || 0} กก.
                </Typography>
              </Box>
            )}
          </DialogContent>
          <DialogActions>
            <Button
              onClick={handleCloseDeleteDialog}
              disabled={deleteLoading}
            >
              ยกเลิก
            </Button>
            <Button
              onClick={handleDeleteRecord}
              color="error"
              variant="contained"
              disabled={deleteLoading}
            >
              {deleteLoading ? 'กำลังย้าย...' : 'ย้ายไปถังขยะ'}
            </Button>
          </DialogActions>
        </Dialog>

        {/* Edit Record Dialog */}
        <Dialog
          open={openEditDialog}
          onClose={handleCloseEditDialog}
          maxWidth="md"
          fullWidth
        >
          <DialogTitle>แก้ไขข้อมูลปลาที่จับได้</DialogTitle>
          <DialogContent>
            {editingRecord && (
              <Box sx={{ pt: 2 }}>
                <Alert severity="info" sx={{ mb: 3 }}>
                  กำลังแก้ไขข้อมูลของ: <strong>{editingRecord.fisherName}</strong>
                </Alert>

                {/* Date Field */}
                <Box sx={{ mb: 3 }}>
                  <Typography variant="body2" color="text.secondary" gutterBottom>
                    วันที่จับปลา
                  </Typography>
                  <Grid container spacing={2}>
                    <Grid item xs={4}>
                      <FormControl fullWidth size="small">
                        <InputLabel>วัน</InputLabel>
                        <Select
                          value={editFormData.catchDay}
                          label="วัน"
                          onChange={(e) => handleEditFormChange('catchDay', e.target.value)}
                        >
                          {Array.from({ length: 31 }, (_, i) => i + 1).map(day => (
                            <MenuItem key={day} value={String(day)}>{day}</MenuItem>
                          ))}
                        </Select>
                      </FormControl>
                    </Grid>
                    <Grid item xs={4}>
                      <FormControl fullWidth size="small">
                        <InputLabel>เดือน</InputLabel>
                        <Select
                          value={editFormData.catchMonth}
                          label="เดือน"
                          onChange={(e) => handleEditFormChange('catchMonth', e.target.value)}
                        >
                          <MenuItem value="1">มกราคม</MenuItem>
                          <MenuItem value="2">กุมภาพันธ์</MenuItem>
                          <MenuItem value="3">มีนาคม</MenuItem>
                          <MenuItem value="4">เมษายน</MenuItem>
                          <MenuItem value="5">พฤษภาคม</MenuItem>
                          <MenuItem value="6">มิถุนายน</MenuItem>
                          <MenuItem value="7">กรกฎาคม</MenuItem>
                          <MenuItem value="8">สิงหาคม</MenuItem>
                          <MenuItem value="9">กันยายน</MenuItem>
                          <MenuItem value="10">ตุลาคม</MenuItem>
                          <MenuItem value="11">พฤศจิกายน</MenuItem>
                          <MenuItem value="12">ธันวาคม</MenuItem>
                        </Select>
                      </FormControl>
                    </Grid>
                    <Grid item xs={4}>
                      <FormControl fullWidth size="small" sx={{ minWidth: 100 }}>
                        <InputLabel>ปี (พ.ศ.)</InputLabel>
                        <Select
                          value={editFormData.catchYear}
                          label="ปี (พ.ศ.)"
                          onChange={(e) => handleEditFormChange('catchYear', e.target.value)}
                        >
                          {(() => {
                            const currentYear = new Date().getFullYear() + 543;
                            const selectedYear = parseInt(editFormData.catchYear) || currentYear;

                            // Create year range from 10 years ago to current year
                            const years = Array.from({ length: 11 }, (_, i) => currentYear - i);

                            // Add selected year if it's not in the list
                            if (selectedYear && !years.includes(selectedYear)) {
                              years.push(selectedYear);
                              years.sort((a, b) => b - a); // Sort descending
                            }

                            return years.map(year => (
                              <MenuItem key={year} value={String(year)}>{year}</MenuItem>
                            ));
                          })()}
                        </Select>
                      </FormControl>
                    </Grid>
                  </Grid>
                  <Typography variant="caption" color="text.secondary" sx={{ mt: 1, display: 'block' }}>
                    หมายเหตุ: เวลาจะคงเดิมไม่เปลี่ยนแปลง
                  </Typography>
                </Box>

                {/* Fishing Location and Conditions */}
                <Box sx={{ mb: 3 }}>
                  <Typography variant="subtitle1" fontWeight="bold" gutterBottom color="primary" sx={{ mb: 2 }}>
                    ข้อมูลการทำประมง
                  </Typography>

                  <Grid container spacing={2}>
                    {/* Water Source */}
                    <Grid item xs={12}>
                      <FormControl component="fieldset">
                        <FormLabel component="legend" sx={{ mb: 1, fontSize: '0.875rem', color: 'text.secondary', fontWeight: 'bold' }}>
                          1. แหล่งน้ำที่ทำการประมง:
                        </FormLabel>
                        <RadioGroup
                          row
                          value={editFormData.location?.waterSource || ''}
                          onChange={(e) => handleEditFormChange('location.waterSource', e.target.value)}
                        >
                          <FormControlLabel value="คก" control={<Radio size="small" />} label="คก" />
                          <FormControlLabel value="วัง" control={<Radio size="small" />} label="วัง" />
                          <FormControlLabel value="หาด" control={<Radio size="small" />} label="หาด" />
                          <FormControlLabel value="บุ่ง" control={<Radio size="small" />} label="บุ่ง" />
                          <FormControlLabel value="โซ่" control={<Radio size="small" />} label="โซ่" />
                          <FormControlLabel value="แก่ง" control={<Radio size="small" />} label="แก่ง" />
                          <FormControlLabel value="ริมฝั่งโขง" control={<Radio size="small" />} label="ริมฝั่งโขง" />
                          <FormControlLabel value="น้ำสาขา/ห้วยสาขา" control={<Radio size="small" />} label="น้ำสาขา/ห้วยสาขา" />
                          <FormControlLabel value="ดอนทราย" control={<Radio size="small" />} label="ดอนทราย" />
                        </RadioGroup>
                      </FormControl>
                    </Grid>

                    {/* Weather */}
                    <Grid item xs={12}>
                      <FormControl component="fieldset">
                        <FormLabel component="legend" sx={{ mb: 1, fontSize: '0.875rem', color: 'text.secondary', fontWeight: 'bold' }}>
                          2. สภาพอากาศ:
                        </FormLabel>
                        <RadioGroup
                          row
                          value={editFormData.weather || ''}
                          onChange={(e) => handleEditFormChange('weather', e.target.value)}
                        >
                          <FormControlLabel value="แดดร้อน" control={<Radio size="small" />} label="แดดร้อน" />
                          <FormControlLabel value="ฝนฟ้าคะนอง" control={<Radio size="small" />} label="ฝนฟ้าคะนอง" />
                          <FormControlLabel value="มีเมฆ" control={<Radio size="small" />} label="มีเมฆ" />
                          <FormControlLabel value="ลมแรง" control={<Radio size="small" />} label="ลมแรง" />
                          <FormControlLabel value="อากาศเย็น" control={<Radio size="small" />} label="อากาศเย็น" />
                        </RadioGroup>
                      </FormControl>
                    </Grid>

                    {/* Fishing Gear */}
                    <Grid item xs={12}>
                      <FormControl component="fieldset" fullWidth>
                        <FormLabel component="legend" sx={{ mb: 2, fontSize: '0.875rem', color: 'text.secondary', fontWeight: 'bold' }}>
                          3. เครื่องมือจับปลา:
                        </FormLabel>
                        <RadioGroup
                          value={editFormData.fishingGear?.name || ''}
                          onChange={(e) => handleFishingGearChange('name', e.target.value)}
                        >
                          <Grid container spacing={1}>
                            <Grid item xs={6} sm={4} md={3}>
                              <FormControlLabel value="มอง" control={<Radio size="small" />} label="มอง" />
                            </Grid>
                            <Grid item xs={6} sm={4} md={3}>
                              <FormControlLabel value="แห" control={<Radio size="small" />} label="แห" />
                            </Grid>
                            <Grid item xs={6} sm={4} md={3}>
                              <FormControlLabel value="เบ็ดราว" control={<Radio size="small" />} label="เบ็ดราว" />
                            </Grid>
                            <Grid item xs={6} sm={4} md={3}>
                              <FormControlLabel value="ลอบ" control={<Radio size="small" />} label="ลอบ" />
                            </Grid>
                            <Grid item xs={6} sm={4} md={3}>
                              <FormControlLabel value="จั่น" control={<Radio size="small" />} label="จั่น" />
                            </Grid>
                            <Grid item xs={6} sm={4} md={3}>
                              <FormControlLabel value="ตุ้ม" control={<Radio size="small" />} label="ตุ้ม" />
                            </Grid>
                            <Grid item xs={6} sm={4} md={3}>
                              <FormControlLabel value="กะโหล่" control={<Radio size="small" />} label="กะโหล่" />
                            </Grid>
                            <Grid item xs={6} sm={4} md={3}>
                              <FormControlLabel value="ซ่อน" control={<Radio size="small" />} label="ซ่อน" />
                            </Grid>
                            <Grid item xs={6} sm={4} md={3}>
                              <FormControlLabel value="ต่อง" control={<Radio size="small" />} label="ต่อง" />
                            </Grid>
                            <Grid item xs={6} sm={4} md={3}>
                              <FormControlLabel value="โต่ง" control={<Radio size="small" />} label="โต่ง" />
                            </Grid>
                            <Grid item xs={6} sm={4} md={3}>
                              <FormControlLabel value="เบ็ดน้ำเต้า" control={<Radio size="small" />} label="เบ็ดน้ำเต้า" />
                            </Grid>
                          </Grid>
                        </RadioGroup>

                        {/* Fishing Gear Details */}
                        {editFormData.fishingGear?.name && (
                          <Box sx={{ mt: 2 }}>
                            <Typography variant="body2" color="text.secondary" gutterBottom>
                              รายละเอียดเครื่องมือ: {editFormData.fishingGear.name}
                            </Typography>
                            <Grid container spacing={2}>
                              <Grid item xs={6} sm={4}>
                                <TextField
                                  fullWidth
                                  size="small"
                                  label="จำนวน"
                                  value={editFormData.fishingGear?.details?.quantity || ''}
                                  onChange={(e) => handleFishingGearChange('quantity', e.target.value)}
                                />
                              </Grid>
                              <Grid item xs={6} sm={4}>
                                <TextField
                                  fullWidth
                                  size="small"
                                  label="ขนาด"
                                  value={editFormData.fishingGear?.details?.size || ''}
                                  onChange={(e) => handleFishingGearChange('size', e.target.value)}
                                />
                              </Grid>
                              <Grid item xs={6} sm={4}>
                                <TextField
                                  fullWidth
                                  size="small"
                                  label="ความยาว"
                                  value={editFormData.fishingGear?.details?.length || ''}
                                  onChange={(e) => handleFishingGearChange('length', e.target.value)}
                                />
                              </Grid>
                              <Grid item xs={6} sm={4}>
                                <TextField
                                  fullWidth
                                  size="small"
                                  label="ขนาดตา (meshSize)"
                                  value={editFormData.fishingGear?.details?.meshSize || ''}
                                  onChange={(e) => handleFishingGearChange('meshSize', e.target.value)}
                                />
                              </Grid>
                              <Grid item xs={6} sm={4}>
                                <TextField
                                  fullWidth
                                  size="small"
                                  label="ความลึก"
                                  value={editFormData.fishingGear?.details?.depth || ''}
                                  onChange={(e) => handleFishingGearChange('depth', e.target.value)}
                                />
                              </Grid>
                              <Grid item xs={12} sm={4}>
                                <TextField
                                  fullWidth
                                  size="small"
                                  label="หมายเหตุ"
                                  value={editFormData.fishingGear?.details?.custom || ''}
                                  onChange={(e) => handleFishingGearChange('custom', e.target.value)}
                                />
                              </Grid>
                            </Grid>
                          </Box>
                        )}
                      </FormControl>
                    </Grid>

                    {/* Fishing Time */}
                    <Grid item xs={12}>
                      <FormControl component="fieldset" fullWidth>
                        <FormLabel component="legend" sx={{ mb: 1, fontSize: '0.875rem', color: 'text.secondary', fontWeight: 'bold' }}>
                          4. เวลาทำการประมง:
                        </FormLabel>
                        <Grid container spacing={3}>
                          <Grid item xs={12} sm={6}>
                            <Typography variant="caption" color="text.secondary" sx={{ mb: 1, display: 'block' }}>
                              เวลาเริ่มทำการประมง:
                            </Typography>
                            <RadioGroup
                              row
                              value={editFormData.startTime || ''}
                              onChange={(e) => handleEditFormChange('startTime', e.target.value)}
                            >
                              <FormControlLabel value="เช้า" control={<Radio size="small" />} label="เช้า" />
                              <FormControlLabel value="กลางวัน" control={<Radio size="small" />} label="กลางวัน" />
                              <FormControlLabel value="เย็น" control={<Radio size="small" />} label="เย็น" />
                            </RadioGroup>
                          </Grid>
                          <Grid item xs={12} sm={6}>
                            <Typography variant="caption" color="text.secondary" sx={{ mb: 1, display: 'block' }}>
                              เวลาสิ้นสุด:
                            </Typography>
                            <RadioGroup
                              row
                              value={editFormData.endTime || ''}
                              onChange={(e) => handleEditFormChange('endTime', e.target.value)}
                            >
                              <FormControlLabel value="เช้า" control={<Radio size="small" />} label="เช้า" />
                              <FormControlLabel value="กลางวัน" control={<Radio size="small" />} label="กลางวัน" />
                              <FormControlLabel value="เย็น" control={<Radio size="small" />} label="เย็น" />
                            </RadioGroup>
                          </Grid>
                        </Grid>
                      </FormControl>
                    </Grid>

                    {/* Fishing Spot */}
                    <Grid item xs={12}>
                      <FormControl component="fieldset" fullWidth>
                        <FormLabel component="legend" sx={{ mb: 2, fontSize: '0.875rem', color: 'text.secondary', fontWeight: 'bold' }}>
                          5. ตำแหน่งจุดจับปลา:
                        </FormLabel>
                        <RadioGroup
                          value={editFormData.location?.spotName || ''}
                          onChange={(e) => handleEditFormChange('location.spotName', e.target.value)}
                        >
                          <Grid container spacing={1}>
                            <Grid item xs={6} sm={4} md={3}>
                              <FormControlLabel value="ปากเลย" control={<Radio size="small" />} label="ปากเลย" />
                            </Grid>
                            <Grid item xs={6} sm={4} md={3}>
                              <FormControlLabel value="ดอนเลย" control={<Radio size="small" />} label="ดอนเลย" />
                            </Grid>
                            <Grid item xs={6} sm={4} md={3}>
                              <FormControlLabel value="ห้วยแม่แพง" control={<Radio size="small" />} label="ห้วยแม่แพง" />
                            </Grid>
                            <Grid item xs={6} sm={4} md={3}>
                              <FormControlLabel value="คกคำ" control={<Radio size="small" />} label="คกคำ" />
                            </Grid>
                            <Grid item xs={6} sm={4} md={3}>
                              <FormControlLabel value="หาดนางคอย" control={<Radio size="small" />} label="หาดนางคอย" />
                            </Grid>
                            <Grid item xs={6} sm={4} md={3}>
                              <FormControlLabel value="บ้านคกมาด" control={<Radio size="small" />} label="บ้านคกมาด" />
                            </Grid>
                            <Grid item xs={6} sm={4} md={3}>
                              <FormControlLabel value="หาดขวาง" control={<Radio size="small" />} label="หาดขวาง" />
                            </Grid>
                            <Grid item xs={6} sm={4} md={3}>
                              <FormControlLabel value="ดอนไข่" control={<Radio size="small" />} label="ดอนไข่" />
                            </Grid>
                            <Grid item xs={6} sm={4} md={3}>
                              <FormControlLabel value="กลุ่มแพประมงพื้นบ้าน" control={<Radio size="small" />} label="กลุ่มแพประมงพื้นบ้าน" />
                            </Grid>
                            <Grid item xs={6} sm={4} md={3}>
                              <FormControlLabel value="แก่งวัดใหญ่" control={<Radio size="small" />} label="แก่งวัดใหญ่" />
                            </Grid>
                            <Grid item xs={6} sm={4} md={3}>
                              <FormControlLabel value="แก่งคุดคู้" control={<Radio size="small" />} label="แก่งคุดคู้" />
                            </Grid>
                            <Grid item xs={6} sm={4} md={3}>
                              <FormControlLabel value="บ้านหาดเบี้ย" control={<Radio size="small" />} label="บ้านหาดเบี้ย" />
                            </Grid>
                          </Grid>
                        </RadioGroup>
                      </FormControl>
                    </Grid>

                    {/* Total Weight — read-only, computed from fishData below (server always recomputes this on save) */}
                    <Grid item xs={12} sm={6} md={4}>
                      <TextField
                        fullWidth
                        label="6. น้ำหนักปลารวม (กิโลกรัม)"
                        type="number"
                        value={(editFormData.fishData || []).reduce((sum, fish) => sum + (parseFloat(fish.weight) || 0), 0).toFixed(2)}
                        slotProps={{
                          input: { readOnly: true }
                        }}
                        helperText="คำนวณอัตโนมัติจากน้ำหนักปลาแต่ละชนิดด้านล่าง"
                      />
                    </Grid>

                    {/* Water Level */}
                    <Grid item xs={12} sm={6} md={4}>
                      <TextField
                        fullWidth
                        label="7. ระดับน้ำ"
                        value={editFormData.waterLevel || ''}
                        onChange={(e) => handleEditFormChange('waterLevel', e.target.value)}
                        helperText="เช่น สูง, ปกติ, ต่ำ"
                      />
                    </Grid>

                    {/* Notes */}
                    <Grid item xs={12}>
                      <TextField
                        fullWidth
                        label="8. หมายเหตุ"
                        multiline
                        rows={2}
                        value={editFormData.notes || ''}
                        onChange={(e) => handleEditFormChange('notes', e.target.value)}
                        helperText="บันทึกข้อมูลเพิ่มเติม (ถ้ามี)"
                      />
                    </Grid>
                  </Grid>
                </Box>

                <Divider sx={{ my: 3 }} />

                <Typography variant="subtitle1" fontWeight="bold" gutterBottom color="primary" sx={{ mb: 2 }}>
                  รายละเอียดปลาแต่ละชนิด
                </Typography>

                {editFormData.fishData && editFormData.fishData.length > 0 ? (
                  <TableContainer component={Card} sx={{ mb: 3 }}>
                    <Table size="small">
                      <TableHead>
                        <TableRow sx={{ bgcolor: 'primary.main' }}>
                          <TableCell align="center" sx={{ color: 'white', fontWeight: 'bold', py: 1.5 }}>ลำดับ</TableCell>
                          <TableCell align="center" sx={{ color: 'white', fontWeight: 'bold' }}>ชื่อปลา (ภาษาถิ่น)</TableCell>
                          <TableCell align="center" sx={{ color: 'white', fontWeight: 'bold' }}>จำนวน</TableCell>
                          <TableCell align="center" sx={{ color: 'white', fontWeight: 'bold' }}>น้ำหนัก<br />(กก.)</TableCell>
                          <TableCell align="center" sx={{ color: 'white', fontWeight: 'bold' }}>ความยาวสูงสุด<br />(ซม.)</TableCell>
                          <TableCell align="center" sx={{ color: 'white', fontWeight: 'bold' }}>ความยาวน้อยสุด<br />(ซม.)</TableCell>
                          <TableCell align="center" sx={{ color: 'white', fontWeight: 'bold' }}>ราคาขาย<br />กก./บาท</TableCell>
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {editFormData.fishData.map((fish, index) => (
                          <TableRow key={index} sx={{ '&:nth-of-type(odd)': { bgcolor: 'grey.50' } }}>
                            <TableCell align="center" sx={{ fontWeight: 'bold' }}>{index + 1}</TableCell>
                            <TableCell>
                              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                                {/* Photo upload section */}
                                {fish.photo ? (
                                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                                    <Box
                                      component="img"
                                      src={fish.photo}
                                      alt={fish.species}
                                      title="คลิกเพื่อดูรูปขนาดใหญ่"
                                      onClick={() => { setSelectedImage(fish.photo); setOpenImageDialog(true); }}
                                      sx={{
                                        width: 50,
                                        height: 50,
                                        objectFit: 'cover',
                                        borderRadius: 1,
                                        border: '2px solid',
                                        borderColor: 'success.main',
                                        cursor: 'pointer',
                                        transition: 'opacity 0.2s',
                                        '&:hover': { opacity: 0.8 }
                                      }}
                                    />
                                    <Button
                                      component="label"
                                      variant="outlined"
                                      color="primary"
                                      size="small"
                                      disabled={uploadingImages[index]}
                                    >
                                      {uploadingImages[index] ? 'กำลังอัปโหลด...' : 'เปลี่ยนรูป'}
                                      <input
                                        type="file"
                                        hidden
                                        accept="image/*"
                                        onChange={(e) => {
                                          const file = e.target.files?.[0];
                                          if (file) handleImageUpload(index, file);
                                          e.target.value = '';
                                        }}
                                      />
                                    </Button>
                                  </Box>
                                ) : (
                                  <Button
                                    component="label"
                                    variant="contained"
                                    color="warning"
                                    size="small"
                                    startIcon={<PhotoCamera />}
                                    disabled={uploadingImages[index]}
                                  >
                                    {uploadingImages[index] ? 'กำลังอัปโหลด...' : 'อัปโหลดรูปภาพ'}
                                    <input
                                      type="file"
                                      hidden
                                      accept="image/*"
                                      onChange={(e) => {
                                        const file = e.target.files?.[0];
                                        if (file) handleImageUpload(index, file);
                                        e.target.value = '';
                                      }}
                                    />
                                  </Button>
                                )}
                                {/* Fish name */}
                                {(fish.species && fish.species !== 'ไม่ทราบ' && fish.species !== 'ไม่ทราบชื่อปลา' && fish.species !== '') ? (
                                  <TextField
                                    fullWidth
                                    size="small"
                                    placeholder="กรอกชื่อปลา"
                                    value={fish.species || ''}
                                    onChange={(e) => handleFishDataChange(index, 'species', e.target.value)}
                                  />
                                ) : (
                                  <Autocomplete
                                    fullWidth
                                    size="small"
                                    options={fishSpeciesList}
                                    getOptionLabel={(option) => {
                                      if (typeof option === 'string') return option;
                                      const parts = [option.common_name_thai, option.local_name].filter(Boolean);
                                      return parts.length > 0 ? parts.join(' / ') : option.thai_name || '';
                                    }}
                                    value={fishSpeciesList.find(s =>
                                      s.common_name_thai === fish.species ||
                                      s.thai_name === fish.species
                                    ) || null}
                                    onChange={(_e, newValue) => {
                                      handleFishDataChange(index, 'species', newValue ? (newValue.common_name_thai || newValue.thai_name) : '');
                                    }}
                                    renderInput={(params) => (
                                      <TextField
                                        {...params}
                                        placeholder="เลือกชื่อปลา"
                                      />
                                    )}
                                    renderOption={(props, option) => (
                                      <Box component="li" {...props}>
                                        <Box>
                                          <Typography variant="body2">
                                            {option.common_name_thai || option.thai_name}
                                          </Typography>
                                          {option.local_name && (
                                            <Typography variant="caption" color="text.secondary">
                                              {option.local_name}
                                            </Typography>
                                          )}
                                        </Box>
                                      </Box>
                                    )}
                                    noOptionsText="ไม่พบชื่อปลา"
                                  />
                                )}
                              </Box>
                            </TableCell>
                            <TableCell>
                              <TextField
                                fullWidth
                                type="number"
                                size="small"
                                value={fish.quantity || ''}
                                onChange={(e) => handleFishDataChange(index, 'quantity', parseFloat(e.target.value) || 0)}
                                inputProps={{ min: 0 }}
                                sx={{ '& input::-webkit-outer-spin-button, & input::-webkit-inner-spin-button': { display: 'none' }, '& input[type=number]': { MozAppearance: 'textfield' } }}
                              />
                            </TableCell>
                            <TableCell>
                              <TextField
                                fullWidth
                                type="number"
                                size="small"
                                value={fish.weight || ''}
                                onChange={(e) => handleFishDataChange(index, 'weight', parseFloat(e.target.value) || 0)}
                                inputProps={{ min: 0 }}
                                sx={{ '& input::-webkit-outer-spin-button, & input::-webkit-inner-spin-button': { display: 'none' }, '& input[type=number]': { MozAppearance: 'textfield' } }}
                              />
                            </TableCell>
                            <TableCell>
                              <TextField
                                fullWidth
                                type="number"
                                size="small"
                                value={fish.maxLength || ''}
                                onChange={(e) => handleFishDataChange(index, 'maxLength', parseFloat(e.target.value) || 0)}
                                inputProps={{ min: 0 }}
                                sx={{ '& input::-webkit-outer-spin-button, & input::-webkit-inner-spin-button': { display: 'none' }, '& input[type=number]': { MozAppearance: 'textfield' } }}
                              />
                            </TableCell>
                            <TableCell>
                              <TextField
                                fullWidth
                                type="number"
                                size="small"
                                value={fish.minLength || ''}
                                onChange={(e) => handleFishDataChange(index, 'minLength', parseFloat(e.target.value) || 0)}
                                inputProps={{ min: 0 }}
                                sx={{ '& input::-webkit-outer-spin-button, & input::-webkit-inner-spin-button': { display: 'none' }, '& input[type=number]': { MozAppearance: 'textfield' } }}
                              />
                            </TableCell>
                            <TableCell>
                              <TextField
                                fullWidth
                                type="number"
                                size="small"
                                value={fish.estimatedValue && fish.weight ? Math.round(fish.estimatedValue / fish.weight) : ''}
                                onChange={(e) => {
                                  const pricePerKg = parseFloat(e.target.value) || 0;
                                  const totalValue = pricePerKg * (parseFloat(fish.weight) || 0);
                                  handleFishDataChange(index, 'estimatedValue', totalValue);
                                }}
                                inputProps={{ min: 0 }}
                                sx={{ '& input::-webkit-outer-spin-button, & input::-webkit-inner-spin-button': { display: 'none' }, '& input[type=number]': { MozAppearance: 'textfield' } }}
                              />
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </TableContainer>
                ) : (
                  <Alert severity="warning">
                    ไม่มีข้อมูลปลาที่จับได้
                  </Alert>
                )}

                <Box sx={{ mt: 3, p: 2, bgcolor: 'success.lighter', borderRadius: 1 }}>
                  <Typography variant="body2" color="text.secondary">
                    <strong>หมายเหตุ:</strong> คุณสามารถแก้ไขข้อมูลปลาที่จับได้ แล้วกดปุ่มบันทึกเพื่ออัพเดทข้อมูล
                  </Typography>
                </Box>
              </Box>
            )}
          </DialogContent>
          <DialogActions>
            <Button onClick={handleCloseEditDialog} disabled={editLoading}>
              ยกเลิก
            </Button>
            <Button
              onClick={() => {
                console.log('===== BUTTON CLICKED =====');
                handleSaveEdit();
              }}
              variant="contained"
              color="primary"
              disabled={editLoading}
            >
              {editLoading ? 'กำลังบันทึก...' : 'บันทึก'}
            </Button>
          </DialogActions>
        </Dialog>

        {/* Image Preview Dialog */}
        <Dialog
          open={openImageDialog}
          onClose={handleCloseImageDialog}
          maxWidth="md"
          fullWidth
        >
          <DialogTitle>
            รูปภาพปลา
            <IconButton
              onClick={handleCloseImageDialog}
              sx={{
                position: 'absolute',
                right: 8,
                top: 8
              }}
            >
              ✕
            </IconButton>
          </DialogTitle>
          <DialogContent>
            {selectedImage && (
              <Box
                sx={{
                  display: 'flex',
                  justifyContent: 'center',
                  alignItems: 'center',
                  minHeight: 300
                }}
              >
                <Box
                  component="img"
                  src={selectedImage}
                  alt="Fish preview"
                  sx={{
                    maxWidth: '100%',
                    maxHeight: '70vh',
                    objectFit: 'contain',
                    borderRadius: 1
                  }}
                  onError={(e) => {
                    e.target.onerror = null;
                    e.target.src = 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="400" height="300"%3E%3Crect fill="%23ddd" width="400" height="300"/%3E%3Ctext fill="%23999" x="50%25" y="50%25" dominant-baseline="middle" text-anchor="middle" font-family="Arial" font-size="18"%3EImage not available%3C/text%3E%3C/svg%3E';
                  }}
                />
              </Box>
            )}
          </DialogContent>
          <DialogActions>
            <Button onClick={handleCloseImageDialog}>ปิด</Button>
            {selectedImage && (
              <Button
                variant="contained"
                startIcon={<Download />}
                onClick={() => window.open(selectedImage, '_blank')}
              >
                เปิดต้นฉบับ
              </Button>
            )}
          </DialogActions>
        </Dialog>

        {/* Export Menu */}
        <Menu
          anchorEl={exportMenuAnchor}
          open={Boolean(exportMenuAnchor)}
          onClose={handleExportMenuClose}
        >
          <MenuItem onClick={handleExportCSV}>
            <TableChart sx={{ mr: 1 }} />
            ส่งออกเป็น CSV
          </MenuItem>
          <MenuItem onClick={handleExportPDF} disabled={exportingPDF}>
            <PictureAsPdf sx={{ mr: 1 }} />
            {exportingPDF ? 'กำลังสร้าง PDF...' : 'ส่งออกเป็น PDF'}
          </MenuItem>
          <MenuItem onClick={handleOpenPrintView}>
            <Print sx={{ mr: 1 }} />
            พิมพ์รายงาน
          </MenuItem>
        </Menu>

        {/* Print Report Dialog */}
        <Dialog
          open={openPrintDialog}
          onClose={handleClosePrintView}
          maxWidth="lg"
          fullWidth
        >
          <DialogTitle>
            รายงานการจับปลา
            <IconButton
              onClick={handleClosePrintView}
              sx={{
                position: 'absolute',
                right: 8,
                top: 8
              }}
              className="no-print"
            >
              ✕
            </IconButton>
          </DialogTitle>
          <DialogContent>
            <Box sx={{ p: 2 }}>
              {/* Print Header */}
              <Box sx={{ mb: 3, textAlign: 'center' }} className="print-only">
                <Typography variant="h5" gutterBottom>
                  รายงานข้อมูลการจับปลา
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  วันที่พิมพ์: {printDate}
                </Typography>
              </Box>

              {/* Summary Stats */}
              <Grid container spacing={2} sx={{ mb: 3 }}>
                <Grid item xs={4}>
                  <Card variant="outlined">
                    <CardContent>
                      <Typography variant="body2" color="text.secondary">
                        จำนวนรายการทั้งหมด
                      </Typography>
                      <Typography variant="h6">
                        {filteredRecords.length} รายการ
                      </Typography>
                    </CardContent>
                  </Card>
                </Grid>
                <Grid item xs={4}>
                  <Card variant="outlined">
                    <CardContent>
                      <Typography variant="body2" color="text.secondary">
                        น้ำหนักรวม
                      </Typography>
                      <Typography variant="h6">
                        {filteredRecords.reduce((sum, r) => sum + (r.totalWeight || 0), 0).toFixed(1)} กก.
                      </Typography>
                    </CardContent>
                  </Card>
                </Grid>
                <Grid item xs={4}>
                  <Card variant="outlined">
                    <CardContent>
                      <Typography variant="body2" color="text.secondary">
                        มูลค่ารวม
                      </Typography>
                      <Typography variant="h6">
                        {filteredRecords.reduce((sum, r) => sum + (r.totalValue || 0), 0).toLocaleString('th-TH')} บาท
                      </Typography>
                    </CardContent>
                  </Card>
                </Grid>
              </Grid>

              {canManageRecords && <Box sx={{ mb: 2 }}><Button variant="outlined" onClick={() => setOpenTrash(true)}>ถังขยะ</Button></Box>}
        {canManageRecords && <RecordsTrashDialog open={openTrash} onClose={() => setOpenTrash(false)} onRestored={() => { fetchRecords(); fetchStats(); }} />}

        {/* Records Table */}
              <TableContainer>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell><strong>ลำดับ</strong></TableCell>
                      <TableCell><strong>ชื่อชาวประมง</strong></TableCell>
                      <TableCell><strong>วันที่จับ</strong></TableCell>
                      <TableCell><strong>จังหวัด</strong></TableCell>
                      <TableCell><strong>แหล่งน้ำ</strong></TableCell>
                      <TableCell align="right"><strong>น้ำหนัก (กก.)</strong></TableCell>
                      <TableCell align="right"><strong>มูลค่า (บาท)</strong></TableCell>
                      <TableCell><strong>ผู้บันทึก</strong></TableCell>
                      <TableCell><strong>สถานะ</strong></TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {[...filteredRecords]
                      .sort((a, b) => (a.fisherName || '').localeCompare(b.fisherName || '', 'th'))
                      .map((record, index) => {
                        const catchDate = typeof record.catchDate === 'string'
                          ? new Date(record.catchDate)
                          : record.catchDate;

                        return (
                          <TableRow key={record.id}>
                            <TableCell>{index + 1}</TableCell>
                            <TableCell>{record.fisherName || '-'}</TableCell>
                            <TableCell>
                              {catchDate ? formatDateTime(catchDate) : '-'}
                            </TableCell>
                            <TableCell>{record.location?.province || '-'}</TableCell>
                            <TableCell>{record.location?.waterSource || '-'}</TableCell>
                            <TableCell align="right">{parseFloat((record.totalWeight || 0).toFixed(2))}</TableCell>
                            <TableCell align="right">
                              {(record.totalValue || 0).toLocaleString('th-TH')}
                            </TableCell>
                            <TableCell>{record.recordedBy?.name || '-'}</TableCell>
                            <TableCell>
                              {record.verified ? 'ยืนยันแล้ว' : 'รอยืนยัน'}
                            </TableCell>
                          </TableRow>
                        );
                      })}
                  </TableBody>
                </Table>
              </TableContainer>
            </Box>
          </DialogContent>
          <DialogActions className="no-print">
            <Button onClick={handleClosePrintView}>ปิด</Button>
            <Button
              variant="contained"
              startIcon={<Print />}
              onClick={handlePrint}
            >
              พิมพ์
            </Button>
          </DialogActions>
        </Dialog>

        {/* Print Styles */}
        <style jsx global>{`
          @media print {
            .no-print {
              display: none !important;
            }
            .print-only {
              display: block !important;
            }
            @page {
              size: A4 landscape;
              margin: 1cm;
            }
          }
          @media screen {
            .print-only {
              display: none;
            }
          }
        `}</style>
      </Box>
    </DashboardLayout>
  );
};

export default FishingRecordsPage;
