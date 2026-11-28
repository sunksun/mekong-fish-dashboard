'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Box,
  Card,
  CardContent,
  TextField,
  Button,
  Typography,
  Alert,
  InputAdornment,
  IconButton,
  Link as MuiLink
} from '@mui/material';
import {
  Email,
  Lock,
  Visibility,
  VisibilityOff
} from '@mui/icons-material';
import Image from 'next/image';
import { useAuth } from '@/contexts/AuthContext';
import { USER_ROLES } from '@/types';
import Link from 'next/link';

// แปลง Firebase Auth error code เป็นข้อความภาษาไทยที่สื่อสาเหตุจริง
// (เดิมเคย catch ทุก error แล้วโชว์ "อีเมลหรือรหัสผ่านไม่ถูกต้อง" แบบเดียว
// ทำให้แยกไม่ออกว่าเป็นรหัสผ่านผิดจริง หรือปัญหาอื่น เช่น เครือข่าย/บัญชีถูกระงับ/
// API key ถูกบล็อกจาก referrer — err เต็ม ๆ ยัง log ไว้ใน console เพื่อ debug ต่อ)
const mapLoginError = (err) => {
  const code = err?.code || '';

  // Firebase SDK รายงาน 403 "API_KEY_HTTP_REFERRER_BLOCKED" (API key ถูกจำกัด
  // HTTP referrer ฝั่ง Google Cloud) มาเป็น code 'auth/network-request-failed'
  // เหมือนตอนเน็ตหลุดจริง — แยกไม่ได้จาก code เพียงอย่างเดียว ต้องดู serverResponse
  // เพื่อไม่ให้ขึ้นข้อความโทษอินเทอร์เน็ตผู้ใช้ทั้งที่เป็นปัญหาตั้งค่าฝั่งเรา
  const serverResponse = JSON.stringify(err?.customData?.serverResponse || '');
  if (
    code === 'auth/network-request-failed' &&
    /REFERRER_BLOCKED|PERMISSION_DENIED|blocked/i.test(serverResponse)
  ) {
    return 'ระบบเข้าสู่ระบบขัดข้องชั่วคราว กรุณาลองใหม่อีกครั้งในอีกสักครู่ หากยังไม่ได้กรุณาติดต่อผู้ดูแลระบบ';
  }

  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'อีเมลหรือรหัสผ่านไม่ถูกต้อง';
    case 'auth/invalid-email':
      return 'รูปแบบอีเมลไม่ถูกต้อง';
    case 'auth/user-disabled':
      return 'บัญชีนี้ถูกระงับการใช้งาน กรุณาติดต่อผู้ดูแลระบบ';
    case 'auth/too-many-requests':
      return 'พยายามเข้าสู่ระบบผิดหลายครั้งเกินไป กรุณารอสักครู่แล้วลองใหม่';
    case 'auth/network-request-failed':
      return 'เชื่อมต่อเครือข่ายไม่ได้ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่';
    case 'auth/pending-approval':
      return err.message || 'บัญชีของคุณยังไม่ได้รับการอนุมัติสิทธิ์ใช้งาน กรุณาติดต่อผู้ดูแลระบบ';
    default:
      return 'เข้าสู่ระบบไม่สำเร็จ กรุณาลองใหม่อีกครั้ง หากยังไม่ได้กรุณาติดต่อผู้ดูแลระบบ';
  }
};

export default function LoginPage() {
  const [formData, setFormData] = useState({
    email: '',
    password: ''
  });
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const { login } = useAuth();
  const router = useRouter();

  const handleChange = (e) => {
    setFormData({
      ...formData,
      [e.target.name]: e.target.value
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const { profile } = await login(formData.email, formData.password);
      // MEMBER ยังไม่ได้รับสิทธิ์เข้าระบบ (dashboard guard ไม่รวม MEMBER) → ส่งไป /landing
      // staff role ทั้งหมด (และเคส role ผิดปกติ/null) → /dashboard ให้ guard กรองต่อ
      router.push(profile?.role === USER_ROLES.MEMBER ? '/landing' : '/dashboard');
    } catch (err) {
      console.error('[login] sign-in failed:', err?.code, err?.message, err?.customData?.serverResponse);
      setError(mapLoginError(err));
    } finally {
      setLoading(false);
    }
  };

  const togglePasswordVisibility = () => {
    setShowPassword(!showPassword);
  };

  return (
    <Box
      sx={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
        p: 3
      }}
    >
      <Card sx={{ maxWidth: 400, width: '100%' }}>
        <CardContent sx={{ p: 4 }}>
          {/* Header */}
          <Box textAlign="center" mb={3}>
            <Box sx={{ mb: 2, display: 'flex', justifyContent: 'center' }}>
              <Image
                src="/icons/fishing-spot-marker.svg"
                alt="Fishing Spot Marker"
                width={60}
                height={60}
              />
            </Box>
            <Typography variant="h4" component="h1" gutterBottom>
              Mekong Fish Dashboard
            </Typography>
            <Typography variant="body2" color="text.secondary">
              เข้าสู่ระบบเพื่อจัดการข้อมูลการประมงแม่น้ำโขง
            </Typography>
          </Box>

          {/* Error Alert */}
          {error && (
            <Alert severity="error" sx={{ mb: 3 }}>
              {error}
            </Alert>
          )}

          {/* Login Form */}
          <Box component="form" onSubmit={handleSubmit}>
            <TextField
              fullWidth
              label="อีเมล"
              name="email"
              type="email"
              value={formData.email}
              onChange={handleChange}
              required
              margin="normal"
              InputProps={{
                startAdornment: (
                  <InputAdornment position="start">
                    <Email />
                  </InputAdornment>
                ),
              }}
            />

            <TextField
              fullWidth
              label="รหัสผ่าน"
              name="password"
              type={showPassword ? 'text' : 'password'}
              value={formData.password}
              onChange={handleChange}
              required
              margin="normal"
              InputProps={{
                startAdornment: (
                  <InputAdornment position="start">
                    <Lock />
                  </InputAdornment>
                ),
                endAdornment: (
                  <InputAdornment position="end">
                    <IconButton
                      onClick={togglePasswordVisibility}
                      edge="end"
                    >
                      {showPassword ? <VisibilityOff /> : <Visibility />}
                    </IconButton>
                  </InputAdornment>
                ),
              }}
            />

            <Button
              type="submit"
              fullWidth
              variant="contained"
              size="large"
              disabled={loading}
              sx={{ mt: 3, mb: 2 }}
            >
              {loading ? 'กำลังเข้าสู่ระบบ...' : 'เข้าสู่ระบบ'}
            </Button>

            {/* Footer Links */}
            <Box textAlign="center" mt={3}>
              <Typography variant="body2" color="text.secondary">
                ยังไม่มีบัญชี?{' '}
                <MuiLink component={Link} href="/register">
                  สมัครสมาชิก
                </MuiLink>
              </Typography>
              <Typography variant="body2" color="text.secondary" mt={1}>
                ต้องการความช่วยเหลือ?{' '}
                <MuiLink component={Link} href="/support">
                  ติดต่อเรา
                </MuiLink>
              </Typography>
            </Box>
          </Box>
        </CardContent>
      </Card>
    </Box>
  );
}