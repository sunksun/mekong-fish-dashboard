'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { USER_ROLES } from '@/types';

/**
 * ตัวจัดเส้นทางของหน้าแรก
 *
 * เดิมหน้าแรกเป็น client redirect ล้วน ๆ (เห็นแค่ spinner) ทำให้ Googlebot
 * มองว่า https://mekongfish.info/ เป็นหน้าว่าง จึงไม่มีอะไรให้จัดอันดับ
 * ตอนนี้หน้าแรกเรนเดอร์เนื้อหา landing จริงตั้งแต่ฝั่งเซิร์ฟเวอร์
 * คอมโพเนนต์นี้จึงเหลือหน้าที่เดียว คือพาเจ้าหน้าที่ที่ล็อกอินแล้วเข้า /dashboard
 * ส่วนผู้ใช้ทั่วไปและบอทจะได้เห็นเนื้อหาหน้าแรกตามปกติ
 */
export default function HomeGate() {
  const { isAuthenticated, userProfile, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (loading) return;
    if (!isAuthenticated) return;
    // MEMBER เข้า dashboard ไม่ได้ (guard ไม่รวม MEMBER) → ให้อยู่หน้าแรกต่อ
    if (userProfile?.role === USER_ROLES.MEMBER) return;
    router.replace('/dashboard');
  }, [isAuthenticated, userProfile, loading, router]);

  return null;
}
