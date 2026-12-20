'use client';

import { createContext, useContext, useEffect, useState } from 'react';
import { 
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  createUserWithEmailAndPassword,
  sendEmailVerification
} from 'firebase/auth';
import { doc, getDoc, getDocFromServer, setDoc } from 'firebase/firestore';
import { auth, db } from '@/lib/firebase';
import { USER_ROLES } from '@/types';

const AuthContext = createContext({});

// รอ delay (ms) แล้ว resolve — ใช้สำหรับ retry backoff
const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));

// ระหว่าง createUser() กำลังสร้าง Auth + เขียน/retry/rollback doc อยู่
// onAuthStateChanged จะ fire (auto sign-in) แล้วเข้า branch no-doc พยายาม
// สร้าง default profile ให้เอง — ซึ่งจะแข่ง (race) กับ setDoc/rollback ของ
// createUser() flag นี้ให้ listener "หลบ" ไม่ self-provision ระหว่าง signup
// (self-healing ยังทำงานปกติสำหรับเคสอื่น เช่น login เก่าที่ไม่มี doc)
let signupInFlight = false;

// ดึง user doc จาก Firestore server โดยตรง (ไม่ใช้ local cache) พร้อม retry
// เผื่อกรณี doc เพิ่งถูกเขียนจาก createUser()/login() แต่ยังไม่ propagate ทัน
// (race condition ระหว่าง setDoc ของ createUser() กับ getDoc ของ onAuthStateChanged)
const getUserDocWithRetry = async (uid, retryDelays = [300, 600]) => {
  let userDoc = await getDocFromServer(doc(db, 'users', uid));
  for (const delay of retryDelays) {
    if (userDoc.exists()) break;
    await wait(delay);
    userDoc = await getDocFromServer(doc(db, 'users', uid));
  }
  return userDoc;
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [userProfile, setUserProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      try {
        if (user) {
          setUser(user);
          // ดึงข้อมูล profile จาก Firestore server ตรงๆ (ไม่ใช้ local cache)
          // พร้อม retry — กัน race กับ setDoc ที่เพิ่งเขียนจาก createUser()/login()
          const userDoc = await getUserDocWithRetry(user.uid);

          if (userDoc.exists()) {
            const userData = userDoc.data();

            // ถ้าไม่มี role: ห้าม auto-provision สิทธิ์ (โดยเฉพาะ ADMIN)
            // ปฏิเสธการเข้าถึงจนกว่า admin จะกำหนด role ให้ในระบบ
            if (!userData.role) {
              console.warn(
                `User ${user.uid} (${user.email}) มี profile แต่ไม่มี role — ปฏิเสธการเข้าถึงจนกว่า admin จะกำหนด role`
              );
              setUserProfile(null);
            } else {
              // แปลง Firestore timestamps เป็น Date objects
              const profile = {
                ...userData,
                createdAt: userData.createdAt?.toDate?.() || new Date(),
                lastLogin: userData.lastLogin?.toDate?.() || new Date(),
                lastActivity: userData.lastActivity ? new Date(userData.lastActivity) : new Date()
              };
              setUserProfile(profile);
            }
          } else if (signupInFlight) {
            // createUser() กำลังจัดการ setDoc/retry/rollback ของ user นี้อยู่
            // อย่า self-provision แทรกกลางคัน — ปล่อยให้ createUser() ตัดสินใจ
          } else {
            console.log('No user profile found, creating default profile');
            // ถ้าไม่มีข้อมูล profile ให้สร้างใหม่
            const now = new Date();
            // ผู้ใช้ใหม่ทุกคนเริ่มที่ MEMBER (ยังไม่มีสิทธิ์เข้าถึงระบบ)
            // จนกว่า admin จะอนุมัติและกำหนด role ให้ในภายหลัง
            // (เดิมให้ role ADMIN อัตโนมัติถ้าอีเมลเป็น admin@mekong.com — ถอดออกแล้ว
            // เพราะใครสมัครด้วยอีเมลนี้ก่อนก็ได้สิทธิ์ admin; กฎ Firestore ก็ไม่ยอมแล้ว)
            const defaultRole = USER_ROLES.MEMBER;

            const defaultProfile = {
              uid: user.uid,
              email: user.email,
              role: defaultRole,
              name: 'User',
              phone: '',
              village: '',
              district: '',
              province: '',
              isActive: true,
              createdAt: now,
              lastLogin: now,
              lastActivity: now.toISOString()
            };
            await setDoc(doc(db, 'users', user.uid), defaultProfile);
            setUserProfile(defaultProfile);
          }
        } else {
          setUser(null);
          setUserProfile(null);
        }
      } catch (err) {
        console.error('Auth state change error:', err);
        setError(err.message);
      } finally {
        setLoading(false);
      }
    });

    return () => unsubscribe();
  }, []);

  const login = async (email, password) => {
    try {
      setError(null);
      setLoading(true);
      const result = await signInWithEmailAndPassword(auth, email, password);

      // อัพเดท lastLogin + sync สถานะยืนยันอีเมลจาก Auth → Firestore
      // (ผู้ใช้อาจกดลิงก์ยืนยันหลังสมัคร แล้วค่อย login — ตรงนี้ทำให้ admin
      // เห็นสถานะล่าสุดในหน้า /users)
      if (result.user) {
        await setDoc(doc(db, 'users', result.user.uid), {
          lastLogin: new Date(),
          emailVerified: result.user.emailVerified || false
        }, { merge: true });
      }

      // ดึง profile แล้ว setUserProfile() ตรงนี้เลย — ไม่รอ onAuthStateChanged
      // เหตุผลเดียวกับ createUser(): ถ้าหน้าที่เรียก login() redirect ไปหน้าที่
      // gate ด้วย role ทันทีหลัง resolve (เช่น login page) userProfile อาจยัง
      // เป็นค่าเก่า (null) อยู่ ทำให้ ProtectedRoute เข้าใจผิดว่ายังไม่มีสิทธิ์
      // นอกจากนี้ยัง return profile กลับไปให้ caller ใช้ derive ปลายทาง redirect
      // ตาม role ได้ทันที (เช่น MEMBER → /landing, staff → /dashboard) โดยไม่ต้อง
      // พึ่ง userProfile จาก context ที่ React ยังไม่ re-render ให้ใน tick เดียวกัน
      let profile = null;
      if (result.user) {
        const userDoc = await getDoc(doc(db, 'users', result.user.uid));
        if (userDoc.exists()) {
          const userData = userDoc.data();
          if (userData.role) {
            profile = {
              ...userData,
              createdAt: userData.createdAt?.toDate?.() || new Date(),
              lastLogin: userData.lastLogin?.toDate?.() || new Date(),
              lastActivity: userData.lastActivity ? new Date(userData.lastActivity) : new Date()
            };
            setUser(result.user);
            setUserProfile(profile);
          } else {
            // มี profile แต่ไม่มี role — ปฏิเสธการเข้าถึง (สอดคล้องกับ
            // onAuthStateChanged listener ด้านบน) โยน error ที่สื่อความหมาย
            // แทนการปล่อยให้ profile เป็น null เงียบ ๆ แล้ว redirect ไป /dashboard
            const pendingErr = new Error(
              'บัญชีของคุณยังไม่ได้รับการอนุมัติสิทธิ์ใช้งาน กรุณาติดต่อผู้ดูแลระบบ'
            );
            pendingErr.code = 'auth/pending-approval';
            throw pendingErr;
          }
        }
      }

      return { result, profile };
    } catch (err) {
      setError(err.message);
      throw err;
    } finally {
      setLoading(false);
    }
  };

  const logout = async () => {
    try {
      setError(null);
      await signOut(auth);
    } catch (err) {
      setError(err.message);
      throw err;
    }
  };

  const createUser = async (email, password, profileData) => {
    setError(null);
    setLoading(true);
    signupInFlight = true; // กัน onAuthStateChanged self-provision แข่งกับ flow นี้
    try {
      // ── ชั้นนอก: สร้าง Auth account ──────────────────────────────
      // ถ้าขั้นนี้ล้ม ยังไม่มี Auth account ให้ rollback — throw ปกติ
      const result = await createUserWithEmailAndPassword(auth, email, password);

      // สร้าง profile ใน Firestore
      const now = new Date();
      const userProfile = {
        uid: result.user.uid,
        email: result.user.email,
        ...profileData,
        // สถานะยืนยันอีเมลจาก Firebase Auth (เพิ่งสมัครจึงยังเป็น false เสมอ)
        // ให้ admin เห็นในหน้า /users ว่าใครยืนยันอีเมลแล้ว — จะอัปเดตเป็น true
        // ตอน login ครั้งถัดไปหลังผู้ใช้กดลิงก์ยืนยัน (ดู login())
        emailVerified: result.user.emailVerified || false,
        createdAt: now,
        lastLogin: now
      };

      // ── ชั้นใน: เขียน profile doc พร้อม retry แล้วค่อย rollback ──
      // setDoc อาจล้มด้วยเหตุ non-permission (network/offline ชั่วคราว) —
      // retry ก่อน (delay ชุดเดียวกับ getUserDocWithRetry) ถ้ายังล้มทุกครั้ง
      // ให้ลบ Auth account ที่เพิ่งสร้าง (rollback) กันเกิด orphan account
      // ที่ login ได้แต่ไม่มี profile doc
      try {
        let lastErr = null;
        // ยิงครั้งแรก + retry ตาม delays → รวมสูงสุด 3 ครั้ง
        for (const delay of [0, 300, 600]) {
          if (delay) await wait(delay);
          try {
            await setDoc(doc(db, 'users', result.user.uid), userProfile);
            lastErr = null;
            break;
          } catch (setDocErr) {
            lastErr = setDocErr;
          }
        }
        if (lastErr) throw lastErr;
      } catch (setDocErr) {
        // เขียน doc ไม่สำเร็จหลัง retry — rollback Auth account
        console.error(
          `[auth-rollback] ${new Date().toISOString()} setDoc ล้มหลัง createUser ` +
          `uid=${result.user.uid} email=${result.user.email} → กำลังลบ Auth account`,
          setDocErr
        );
        try {
          await result.user.delete();
        } catch (delErr) {
          // ลบไม่สำเร็จด้วย → ยังเหลือ orphan account, log ให้รู้เพื่อ cleanup ภายหลัง
          console.error(
            `[auth-rollback-failed] ${new Date().toISOString()} ลบ Auth account ไม่สำเร็จ ` +
            `uid=${result.user.uid} email=${result.user.email} — เหลือ orphan account`,
            delErr
          );
        }
        throw new Error('สมัครสมาชิกไม่สำเร็จ (บันทึกข้อมูลผู้ใช้ไม่สำเร็จ) กรุณาลองใหม่');
      }

      // ส่งอีเมลยืนยันหลังสร้างบัญชี + เขียน doc สำเร็จแล้ว
      // ถ้าส่งล้ม (เช่น เกิน rate limit) อย่าทำให้ทั้ง flow ล้ม — บัญชีสมัครสำเร็จแล้ว
      // ผู้ใช้ยังขอส่งอีเมลยืนยันใหม่ได้ภายหลัง
      try {
        await sendEmailVerification(result.user);
      } catch (verifyErr) {
        console.warn(
          `[email-verify] ส่งอีเมลยืนยันไม่สำเร็จ uid=${result.user.uid} ` +
          `email=${result.user.email} — บัญชีสมัครสำเร็จแล้ว ผู้ใช้ขอส่งใหม่ได้`,
          verifyErr
        );
      }

      // Set user/userProfile state ตรงนี้เลย — ไม่รอ onAuthStateChanged
      // เพราะ listener นั้นทำงานแบบ async แยกต่างหาก ถ้าหน้าที่เรียก
      // createUser() redirect ไปหน้าที่ gate ด้วย role ทันทีหลัง resolve
      // (เช่น register page) userProfile อาจยังเป็นค่าเก่า (null) อยู่
      setUser(result.user);
      setUserProfile(userProfile);

      return result;
    } catch (err) {
      setError(err.message);
      throw err;
    } finally {
      signupInFlight = false;
      setLoading(false);
    }
  };

  const hasRole = (requiredRole) => {
    if (!userProfile) return false;
    
    // Admin มีสิทธิ์ทุกอย่าง
    if (userProfile.role === USER_ROLES.ADMIN) return true;
    
    // ตรวจสอบ role ที่เจาะจง
    return userProfile.role === requiredRole;
  };

  const hasAnyRole = (roles) => {
    if (!userProfile) return false;

    // Admin มีสิทธิ์ทุกอย่าง
    if (userProfile.role === USER_ROLES.ADMIN) return true;

    // ตรวจสอบว่ามี role ใดใน array หรือไม่
    return roles.includes(userProfile.role);
  };

  const value = {
    user,
    userProfile,
    loading,
    error,
    login,
    logout,
    createUser,
    hasRole,
    hasAnyRole,
    isAuthenticated: !!user,
    isAdmin: userProfile?.role === USER_ROLES.ADMIN,
    isResearcher: userProfile?.role === USER_ROLES.RESEARCHER,
    isGovernment: userProfile?.role === USER_ROLES.GOVERNMENT,
    isCommunityManager: userProfile?.role === USER_ROLES.COMMUNITY_MANAGER,
    isFisher: userProfile?.role === USER_ROLES.FISHER
  };

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
};