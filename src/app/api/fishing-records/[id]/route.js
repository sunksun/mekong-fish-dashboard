import { NextResponse } from 'next/server';
import { db, storage } from '@/lib/firebase';
import { adminDb, admin } from '@/lib/firebase-admin';
import { requireAuth, requireAdminOrResearcher } from '@/lib/api-auth';
// GET ยังใช้ Client SDK ได้ เพราะกฎ Firestore เปิดให้ read
// แต่ PUT/PATCH/DELETE ต้องใช้ Admin SDK — API route รันบนเซิร์ฟเวอร์ที่ไม่มีผู้ใช้
// ล็อกอิน (request.auth == null) เมื่อกฎ stage 1 เปลี่ยน update/delete เป็น
// isAdminOrResearcher() การเขียนผ่าน Client SDK จะถูกปฏิเสธทันที
// การตรวจสิทธิ์ผู้เรียกทำไปแล้วที่ requireAdminOrResearcher() ต้นแต่ละ handler
import { doc, getDoc } from 'firebase/firestore';
import { ref, deleteObject } from 'firebase/storage';
import { logger } from '@/lib/logger';

const Timestamp = admin.firestore.Timestamp;

function adminUnavailable() {
  return NextResponse.json(
    { success: false, error: 'Server not configured for database access' },
    { status: 500 }
  );
}
import { rateLimit, tooManyRequests, RATE_LIMITS } from '@/lib/rate-limit';
import { computeFishListTotals } from '@/lib/fish-value';
import { mergeExistingVerificationMetadataStrict } from '@/lib/fish-verification';

// Shared, ATOMIC commit for the generic PUT/PATCH writers. Runs read → merge →
// recompute → update inside a single transaction so a concurrent dedicated
// verification write can't be reverted (the merge always uses the snapshot read
// INSIDE the transaction, recomputed on every retry). `fieldUpdates` holds the
// non-fishList fields already assembled by the caller; `incomingFishList` (if
// present) is the client's fishList BEFORE verification merge.
//
// Returns the fresh record data on success, or throws an Error with .statusCode
// (404 record gone, 409 unsafe merge) which the caller maps to a response.
async function commitGenericUpdate(docRef, { fieldUpdates, incomingFishList, hasFishList }) {
  let freshData;
  await adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(docRef);
    if (!snap.exists) {
      const err = new Error('Record not found');
      err.statusCode = 404;
      throw err;
    }
    const current = snap.data();

    const updateData = { ...fieldUpdates, updatedAt: Timestamp.now() };

    if (hasFishList) {
      // Merge verification metadata from the IN-TRANSACTION snapshot (source of
      // truth), recomputed fresh on every retry. Strict: 409 on duplicate id or
      // an unsafe legacy match rather than risk moving/dropping reviewer history.
      const merge = mergeExistingVerificationMetadataStrict(current.fishList, incomingFishList);
      if (!merge.ok) {
        const err = new Error(merge.error);
        err.statusCode = merge.statusCode;
        throw err;
      }
      updateData.fishList = merge.fishList;
      // Totals must be computed from the POST-merge fishList.
      const { totalWeight, totalValue } = computeFishListTotals(merge.fishList);
      updateData.totalWeight = totalWeight;
      updateData.totalValue = totalValue;
    }

    tx.update(docRef, updateData);
    freshData = { ...current, ...updateData };
  });
  return freshData;
}

// GET - Fetch single fishing record by ID
export async function GET(request, { params }) {
  const rl = rateLimit(request, { ...RATE_LIMITS.AUTHENTICATED, key: 'fishing-record-get' });
  if (rl.limited) return tooManyRequests(rl);
  try {
    const { id } = await params;

    const docRef = doc(db, 'fishingRecords', id);
    const docSnap = await getDoc(docRef);

    if (!docSnap.exists()) {
      return NextResponse.json(
        {
          success: false,
          error: 'Record not found'
        },
        { status: 404 }
      );
    }

    const data = docSnap.data();
    const record = {
      id: docSnap.id,
      ...data,
      // Convert Firestore Timestamps to ISO strings
      catchDate: data.catchDate?.toDate?.()?.toISOString() || data.catchDate,
      createdAt: data.createdAt?.toDate?.()?.toISOString() || data.createdAt,
      updatedAt: data.updatedAt?.toDate?.()?.toISOString() || data.updatedAt,
    };

    return NextResponse.json({
      success: true,
      data: record
    });

  } catch (error) {
    console.error('Error fetching fishing record:', error);
    return NextResponse.json(
      {
        success: false,
        error: 'Failed to fetch fishing record',
        message: error.message
      },
      { status: 500 }
    );
  }
}

// PUT - Update fishing record (admin/researcher only)
export async function PUT(request, { params }) {
  const rl = rateLimit(request, { ...RATE_LIMITS.AUTHENTICATED, key: 'fishing-record-put' });
  if (rl.limited) return tooManyRequests(rl);
  const auth = await requireAdminOrResearcher(request);
  if (auth instanceof NextResponse) return auth;
  if (!adminDb) return adminUnavailable();
  try {
    const { id } = await params;
    const body = await request.json();

    const docRef = adminDb.collection('fishingRecords').doc(id);

    // Assemble the non-fishList field updates (validated/whitelisted).
    const fieldUpdates = {};

    // Convert catchDate first before validating allowed fields
    if (body.catchDate && typeof body.catchDate === 'string') {
      const newDate = Timestamp.fromDate(new Date(body.catchDate));
      fieldUpdates.catchDate = newDate;
      fieldUpdates.date = newDate; // Also update 'date' field for mobile app compatibility
    }

    // Update only the fields that are provided and allowed. totalWeight/
    // totalValue are excluded — always server-recomputed from the merged
    // fishList inside the transaction. fishList itself is handled separately.
    const allowedFields = ['verified', 'notes', 'weather', 'waterLevel', 'method', 'fishData'];
    allowedFields.forEach(field => {
      if (body.hasOwnProperty(field)) {
        fieldUpdates[field] = body[field];
      }
    });

    // Handle location object separately
    if (body.location && typeof body.location === 'object') {
      fieldUpdates.location = body.location;
    }

    const hasFishList = Array.isArray(body.fishList);

    // Atomic read → merge → recompute → update (see commitGenericUpdate).
    const data = await commitGenericUpdate(docRef, {
      fieldUpdates,
      incomingFishList: body.fishList,
      hasFishList,
    });

    const record = {
      id,
      ...data,
      catchDate: data.catchDate?.toDate?.()?.toISOString() || data.catchDate,
      createdAt: data.createdAt?.toDate?.()?.toISOString() || data.createdAt,
      updatedAt: data.updatedAt?.toDate?.()?.toISOString() || data.updatedAt,
    };

    return NextResponse.json({
      success: true,
      message: 'Record updated successfully',
      data: record
    });

  } catch (error) {
    if (error.statusCode) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.statusCode });
    }
    console.error('Error updating fishing record:', error);
    return NextResponse.json(
      {
        success: false,
        error: 'Failed to update fishing record',
        message: error.message
      },
      { status: 500 }
    );
  }
}

// PATCH - Partial update (e.g., verify record) — admin/researcher only + field whitelist
// totalWeight/totalValue are intentionally NOT whitelisted here — they're always
// server-recomputed from fishList (see computeFishListTotals below), never trusted
// from the client, to prevent them drifting from the fishList actually saved.
// NOTE: per-fish verification fields (verificationStatus/verifiedBy/verifiedAt)
// are intentionally NOT here — they live inside fishList[] items and are the sole
// province of the dedicated /fish-verification route. Record-level `verified`
// (a boolean flag) remains allowed; the record-level verifiedBy/verifiedAt were
// removed so a generic client can't forge reviewer identity.
const ALLOWED_PATCH_FIELDS = new Set([
  'verified', 'notes',
  'fishList', 'fishData', 'location',
  'weather', 'waterLevel', 'method', 'waterSource', 'fishingGear',
  'startTime', 'endTime'
]);

export async function PATCH(request, { params }) {
  const rl = rateLimit(request, { ...RATE_LIMITS.AUTHENTICATED, key: 'fishing-record-patch' });
  if (rl.limited) return tooManyRequests(rl);
  const auth = await requireAdminOrResearcher(request);
  if (auth instanceof NextResponse) return auth;
  if (!adminDb) return adminUnavailable();
  try {
    const { id } = await params;
    const rawBody = await request.json();
    // Whitelist allowed fields — reject unknown fields to prevent injection
    const body = {};
    for (const key of Object.keys(rawBody || {})) {
      if (ALLOWED_PATCH_FIELDS.has(key)) body[key] = rawBody[key];
    }

    // Convert catchDate before validating allowed fields (same as PUT handler)
    if (rawBody.catchDate && typeof rawBody.catchDate === 'string') {
      const newDate = Timestamp.fromDate(new Date(rawBody.catchDate));
      body.catchDate = newDate;
      body.date = newDate; // Also update 'date' field for mobile app compatibility
    }

    // If fishData is provided alongside fishList, they must describe the same
    // set of fish — reject mismatched lengths instead of silently dropping fishData
    if (body.fishData !== undefined) {
      if (!Array.isArray(body.fishData)) {
        return NextResponse.json(
          { success: false, error: 'fishData must be an array' },
          { status: 400 }
        );
      }
      if (Array.isArray(body.fishList) && body.fishList.length !== body.fishData.length) {
        return NextResponse.json(
          {
            success: false,
            error: `fishData length (${body.fishData.length}) must match fishList length (${body.fishList.length})`
          },
          { status: 400 }
        );
      }
    }

    const docRef = adminDb.collection('fishingRecords').doc(id);

    // Per-fish verification is never settable via this generic PATCH; the
    // fishList merge inside commitGenericUpdate strips client-supplied
    // verification fields and restores the stored metadata (from the
    // in-transaction snapshot). Separate the fishList from the other fields.
    const hasFishList = Array.isArray(body.fishList);
    const incomingFishList = body.fishList;
    const fieldUpdates = { ...body };
    delete fieldUpdates.fishList;

    const data = await commitGenericUpdate(docRef, {
      fieldUpdates,
      incomingFishList,
      hasFishList,
    });

    const record = {
      id,
      ...data,
      catchDate: data.catchDate?.toDate?.()?.toISOString() || data.catchDate,
      createdAt: data.createdAt?.toDate?.()?.toISOString() || data.createdAt,
      updatedAt: data.updatedAt?.toDate?.()?.toISOString() || data.updatedAt,
    };

    return NextResponse.json({
      success: true,
      message: 'Record updated successfully',
      data: record
    });

  } catch (error) {
    if (error.statusCode) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.statusCode });
    }
    console.error('Error updating fishing record:', error);
    return NextResponse.json(
      {
        success: false,
        error: 'Failed to update fishing record',
        message: error.message
      },
      { status: 500 }
    );
  }
}

// DELETE - Delete fishing record (admin/researcher only)
export async function DELETE(request, { params }) {
  const rl = rateLimit(request, { ...RATE_LIMITS.AUTHENTICATED, key: 'fishing-record-delete' });
  if (rl.limited) return tooManyRequests(rl);
  const auth = await requireAdminOrResearcher(request);
  if (auth instanceof NextResponse) return auth;
  if (!adminDb) return adminUnavailable();
  try {
    const { id } = await params;

    // Firestore ใช้ Admin SDK — ส่วน Storage ยังใช้ Client SDK เพราะกฎ Storage
    // แยกกันคนละชุดและไม่ได้ถูกแก้ในการ deploy ครั้งนี้
    const docRef = adminDb.collection('fishingRecords').doc(id);

    // Admin SDK: exists เป็น property ไม่ใช่ฟังก์ชัน
    const docSnap = await docRef.get();
    if (!docSnap.exists) {
      return NextResponse.json(
        {
          success: false,
          error: 'Record not found'
        },
        { status: 404 }
      );
    }

    // Get document data to find associated images
    const data = docSnap.data();
    const deletedImages = [];
    const failedImages = [];

    // Delete associated images from Storage
    if (data.fishList && Array.isArray(data.fishList)) {
      for (const fish of data.fishList) {
        if (fish.photo) {
          try {
            // Check if it's a Firebase Storage URL
            if (fish.photo.startsWith('gs://') || fish.photo.includes('firebasestorage.googleapis.com')) {
              let storagePath;

              if (fish.photo.startsWith('gs://')) {
                // Extract path from gs:// URL
                storagePath = fish.photo.replace(/^gs:\/\/[^/]+\//, '');
              } else if (fish.photo.includes('firebasestorage.googleapis.com')) {
                // Extract path from HTTPS URL
                const urlParts = fish.photo.split('/o/');
                if (urlParts.length > 1) {
                  storagePath = decodeURIComponent(urlParts[1].split('?')[0]);
                }
              }

              if (storagePath) {
                const imageRef = ref(storage, storagePath);
                await deleteObject(imageRef);
                deletedImages.push(storagePath);
                logger.debug('✓ Deleted image:', storagePath);
              }
            }
          } catch (imageError) {
            // Log error but continue (image might already be deleted or not exist)
            console.warn('Failed to delete image:', fish.photo, imageError.message);
            failedImages.push(fish.photo);
          }
        }
      }
    }

    // Delete document from Firestore using Admin SDK
    await docRef.delete();

    return NextResponse.json({
      success: true,
      message: 'Record deleted successfully',
      id,
      imagesDeleted: deletedImages.length,
      imagesFailed: failedImages.length,
      details: {
        deletedImages,
        failedImages
      }
    });

  } catch (error) {
    console.error('Error deleting fishing record:', error);
    return NextResponse.json(
      {
        success: false,
        error: 'Failed to delete fishing record',
        message: error.message
      },
      { status: 500 }
    );
  }
}
