'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { USER_ROLES } from '@/types';
import {
  Box,
  CircularProgress,
  Typography
} from '@mui/material';

export default function HomePage() {
  const { isAuthenticated, userProfile, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading) {
      if (isAuthenticated) {
        // MEMBER เข้า dashboard ไม่ได้ (guard ไม่รวม MEMBER) → ส่งไป /landing
        // staff role (และเคส role ผิดปกติ/null) → /dashboard ให้ guard กรองต่อ
        // ปลอดภัยจาก race: useEffect นี้รันหลัง !loading = onAuthStateChanged
        // resolve แล้ว userProfile ถูก set ครบ
        router.push(userProfile?.role === USER_ROLES.MEMBER ? '/landing' : '/dashboard');
      } else {
        router.push('/landing');
      }
    }
  }, [isAuthenticated, userProfile, loading, router]);

  return (
    <Box
      display="flex"
      flexDirection="column"
      justifyContent="center"
      alignItems="center"
      minHeight="100vh"
      gap={2}
    >
      <CircularProgress size={40} />
      <Typography variant="body2" color="text.secondary">
        กำลังตรวจสอบสถานะการเข้าสู่ระบบ...
      </Typography>
    </Box>
  );
}