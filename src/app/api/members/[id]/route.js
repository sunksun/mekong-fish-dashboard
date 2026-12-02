import { ensureFirebaseReady } from '@/lib/firebase-ready';
import { NextResponse } from 'next/server';
import { adminDb, admin } from '@/lib/firebase-admin';
import { requireAdmin } from '@/lib/api-auth';
import { rateLimit, tooManyRequests, RATE_LIMITS } from '@/lib/rate-limit';

const Timestamp = admin.firestore.Timestamp;

const EMAIL_RE = /\S+@\S+\.\S+/;
const VALID_STATUSES = ['active', 'suspended'];

// แปลง error code ของ Firebase Admin Auth เป็นข้อความไทย
function mapAuthError(code) {
  switch (code) {
    case 'auth/email-already-exists':
      return 'อีเมลนี้ถูกใช้งานแล้วโดยผู้ใช้อื่น';
    case 'auth/invalid-email':
      return 'รูปแบบอีเมลไม่ถูกต้อง';
    case 'auth/user-not-found':
      return 'ไม่พบบัญชีผู้ใช้ในระบบยืนยันตัวตน';
    case 'auth/invalid-uid':
      return 'รหัสผู้ใช้ไม่ถูกต้อง';
    default:
      return 'เกิดข้อผิดพลาดในระบบยืนยันตัวตน กรุณาลองใหม่';
  }
}

// PATCH - แก้ไข MEMBER (admin only)
// รองรับ 2 อย่างใน request เดียว:
//   1. แก้ name / email  (email เปลี่ยน = sync Auth + Firestore พร้อม rollback)
//   2. เปลี่ยน accountStatus ('active'/'suspended') — soft delete
//      หมายเหตุ: suspended ยัง "ไม่" enforce ที่ login — user ยังล็อกอินได้ปกติ
//      แค่ถูกซ่อน/กรองจาก UI เท่านั้น (ตามที่ตัดสินใจไว้)
export async function PATCH(request, { params }) {
  await ensureFirebaseReady();
  const rl = rateLimit(request, { ...RATE_LIMITS.ADMIN, key: 'members-patch' });
  if (rl.limited) return tooManyRequests(rl);

  const auth = await requireAdmin(request);
  if (auth instanceof NextResponse) return auth;

  if (!adminDb) {
    return NextResponse.json(
      { success: false, error: 'Server not configured for database access' },
      { status: 500 }
    );
  }

  try {
    const { id } = params;
    const body = await request.json();

    const userRef = adminDb.collection('users').doc(id);
    const userDoc = await userRef.get();

    if (!userDoc.exists) {
      return NextResponse.json(
        { success: false, error: 'ไม่พบสมาชิก' },
        { status: 404 }
      );
    }

    const current = userDoc.data();

    // ป้องกันการแก้ผู้ใช้ที่ไม่ใช่ MEMBER ผ่าน endpoint นี้
    if (current.role !== 'member') {
      return NextResponse.json(
        { success: false, error: 'ผู้ใช้นี้ไม่ใช่สมาชิก (MEMBER)' },
        { status: 400 }
      );
    }

    // ── กรณี: เปลี่ยน accountStatus ──────────────────────────────
    if (body.accountStatus !== undefined) {
      if (!VALID_STATUSES.includes(body.accountStatus)) {
        return NextResponse.json(
          { success: false, error: 'สถานะไม่ถูกต้อง' },
          { status: 400 }
        );
      }
      await userRef.update({
        accountStatus: body.accountStatus,
        updatedAt: Timestamp.now(),
        updatedBy: auth.email || auth.uid,
      });
      return NextResponse.json({
        success: true,
        message:
          body.accountStatus === 'suspended'
            ? 'ระงับการแสดงผลสมาชิกแล้ว (ผู้ใช้ยังเข้าสู่ระบบได้ตามปกติ)'
            : 'เปิดใช้งานสมาชิกแล้ว',
        data: { accountStatus: body.accountStatus },
      });
    }

    // ── กรณี: แก้ name / email ────────────────────────────────────
    const newName = typeof body.name === 'string' ? body.name.trim() : undefined;
    const rawEmail = typeof body.email === 'string' ? body.email.trim() : undefined;

    if (newName === undefined && rawEmail === undefined) {
      return NextResponse.json(
        { success: false, error: 'ไม่มีข้อมูลที่ต้องแก้ไข' },
        { status: 400 }
      );
    }

    if (newName !== undefined && !newName) {
      return NextResponse.json(
        { success: false, error: 'กรุณากรอกชื่อ' },
        { status: 400 }
      );
    }

    const oldEmail = current.email || '';
    const emailChanged = rawEmail !== undefined && rawEmail !== oldEmail;

    if (emailChanged && !EMAIL_RE.test(rawEmail)) {
      return NextResponse.json(
        { success: false, error: 'รูปแบบอีเมลไม่ถูกต้อง' },
        { status: 400 }
      );
    }

    // uid สำหรับ map ไป Firebase Auth (doc เก็บ uid ไว้; fallback เป็น doc id)
    const uid = current.uid || id;

    const firestoreUpdate = {
      updatedAt: Timestamp.now(),
      updatedBy: auth.email || auth.uid,
    };
    if (newName !== undefined) firestoreUpdate.name = newName;
    if (emailChanged) firestoreUpdate.email = rawEmail;

    // ถ้า email เปลี่ยน: แก้ Auth ก่อน (validation/uniqueness เข้มกว่า) แล้วค่อย Firestore
    if (emailChanged) {
      try {
        await admin.auth().updateUser(uid, { email: rawEmail });
      } catch (authErr) {
        console.error(
          `[members-patch] admin.auth().updateUser ล้ม uid=${uid} email=${rawEmail}`,
          authErr
        );
        return NextResponse.json(
          { success: false, error: mapAuthError(authErr.code), code: authErr.code },
          { status: 400 }
        );
      }

      // Auth สำเร็จแล้ว — เขียน Firestore; ถ้าล้ม rollback Auth กลับ oldEmail
      try {
        await userRef.update(firestoreUpdate);
      } catch (fsErr) {
        console.error(
          `[members-patch] Firestore update ล้มหลังแก้ Auth uid=${uid} → กำลัง rollback Auth กลับ ${oldEmail}`,
          fsErr
        );
        try {
          await admin.auth().updateUser(uid, { email: oldEmail });
        } catch (rollbackErr) {
          // rollback เองล้ม → Auth กับ Firestore ไม่ตรงกัน (Auth=newEmail, Firestore=oldEmail)
          console.error(
            `[members-rollback-failed] ${new Date().toISOString()} rollback Auth ` +
              `ไม่สำเร็จ uid=${uid} — Auth=${rawEmail} แต่ Firestore=${oldEmail} ไม่ตรงกัน`,
            rollbackErr
          );
          return NextResponse.json(
            {
              success: false,
              error:
                'แก้ไขอีเมลไม่สำเร็จ และไม่สามารถย้อนกลับได้ ข้อมูลอาจไม่ตรงกัน กรุณาติดต่อผู้ดูแลระบบ',
            },
            { status: 500 }
          );
        }
        return NextResponse.json(
          { success: false, error: 'แก้ไขข้อมูลไม่สำเร็จ กรุณาลองใหม่' },
          { status: 500 }
        );
      }
    } else {
      // email ไม่เปลี่ยน — แก้แค่ Firestore (ไม่แตะ Auth)
      await userRef.update(firestoreUpdate);
    }

    return NextResponse.json({
      success: true,
      message: 'อัปเดตข้อมูลสมาชิกสำเร็จ',
      data: {
        name: firestoreUpdate.name ?? current.name,
        email: emailChanged ? rawEmail : oldEmail,
      },
    });
  } catch (error) {
    console.error('Error updating member:', error);
    return NextResponse.json(
      {
        success: false,
        error: 'Failed to update member',
        message: error.message,
      },
      { status: 500 }
    );
  }
}
