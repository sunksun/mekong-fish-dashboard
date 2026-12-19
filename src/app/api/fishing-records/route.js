import { ensureFirebaseReady } from '@/lib/firebase-ready';
import { NextResponse } from 'next/server';
import { admin, adminDb } from '@/lib/firebase-admin';
import { rateLimit, tooManyRequests, RATE_LIMITS } from '@/lib/rate-limit';
import { requireAdminOrResearcher, requireAuth, canReadAllRecords, forbidden } from '@/lib/api-auth';
import { queryFishingRecords } from '@/lib/fishing-records-query';
import {
  FISHING_RECORD_WATER_SOURCES,
  parseFishLengthRange,
  parseThailandCatchDate,
  validateFishingRecordDataset,
} from '@/lib/fishing-record-create';

const Timestamp = admin.firestore.Timestamp;
const FIRESTORE_AUTO_ID = /^[A-Za-z0-9]{20}$/;

// แหล่งที่มาตัวอย่างปลาที่รับได้จากฟอร์มบันทึกการจับปลาบน web dashboard
// map → field `source` ใน fishingRecords (prefix web_ เพื่อแยกจาก mobile_app)
const WEB_SOURCE_MAP = {
  field: 'web_field',           // จับได้เอง (ภาคสนาม)
  market: 'web_market',         // ซื้อจากตลาดปลาในชุมชน
  restaurant: 'web_restaurant', // รวบรวมจากร้านอาหารในท้องถิ่น
  facebook: 'web_facebook',     // เพจ Facebook
};

const ALLOWED_WATER_SOURCES = new Set(FISHING_RECORD_WATER_SOURCES);

// POST - Create a fishing record from the web dashboard (admin/researcher only).
// ใช้บันทึกข้อมูลจากแหล่งที่ไม่ใช่การจับภาคสนามผ่านมือถือ (ตลาด/ร้านอาหาร/Facebook)
// เขียนเข้า collection `fishingRecords` ให้ตรง schema จริงที่ downstream อ่าน:
//   - date (Timestamp) — orderBy หลายจุด + หน้าต่าง 30 วันของกระดิ่งปลาหายาก
//   - fishList[] {name,count,weight,price} — charts/stats/caught-species/rare-fish
//   - verified:false — ยังไม่ผ่านการตรวจสอบ
export async function POST(request) {
  await ensureFirebaseReady();
  const rl = rateLimit(request, { ...RATE_LIMITS.AUTHENTICATED, key: 'fishing-record-create' });
  if (rl.limited) return tooManyRequests(rl);

  const auth = await requireAdminOrResearcher(request);
  if (auth instanceof NextResponse) return auth;
  if (!adminDb) {
    return NextResponse.json(
      { success: false, error: 'Server not configured for database access' },
      { status: 500 }
    );
  }

  try {
    const body = await request.json();

    if (!FIRESTORE_AUTO_ID.test(body.recordId || '')) {
      return NextResponse.json(
        { success: false, error: 'รหัสรายการไม่ถูกต้อง' },
        { status: 400 }
      );
    }

    // --- Validate: วันที่จับ ---
    if (!body.date) {
      return NextResponse.json(
        { success: false, error: 'กรุณาระบุวันที่จับปลา (date)' },
        { status: 400 }
      );
    }
    const parsedDate = parseThailandCatchDate(body.date);
    if (!parsedDate.ok) {
      return NextResponse.json(
        { success: false, error: parsedDate.error },
        { status: 400 }
      );
    }
    const catchDate = parsedDate.date;
    const datasetValidation = validateFishingRecordDataset(body.date, body.studyDataset);
    if (!datasetValidation.ok) {
      return NextResponse.json({ success: false, error: datasetValidation.error }, { status: 400 });
    }

    // --- Validate: แหล่งที่มา ---
    const source = WEB_SOURCE_MAP[body.sampleSource];
    if (!source) {
      return NextResponse.json(
        { success: false, error: 'แหล่งที่มาไม่ถูกต้อง (field/market/restaurant/facebook)' },
        { status: 400 }
      );
    }

    // --- Validate: fishList ต้องมีอย่างน้อย 1 ตัว ที่มีชื่อ + (จำนวนหรือน้ำหนัก) ---
    if (!Array.isArray(body.fishList) || body.fishList.length === 0) {
      return NextResponse.json(
        { success: false, error: 'ต้องมีรายการปลาอย่างน้อย 1 รายการ' },
        { status: 400 }
      );
    }

    const speciesSnapshot = await adminDb.collection('fish_species').get();
    const speciesById = new Map();
    speciesSnapshot.forEach((speciesDoc) => {
      const data = speciesDoc.data();
      const thaiName = String(data.thai_name || data.common_name_thai || '').trim();
      const localName = String(data.local_name || '').trim();
      if (thaiName || localName) {
        speciesById.set(speciesDoc.id, { thaiName: thaiName || localName, localName });
      }
    });

    const fishList = [];
    for (const raw of body.fishList) {
      const speciesId = String(raw?.speciesId || '').trim();
      const catalogSpecies = speciesById.get(speciesId);
      if (!catalogSpecies) {
        return NextResponse.json(
          { success: false, error: 'กรุณาเลือกชื่อปลาจากฐานข้อมูล' },
          { status: 400 }
        );
      }
      const name = catalogSpecies.thaiName;
      const count = parseInt(raw?.count) || 0;
      const weight = parseFloat(raw?.weight) || 0;
      const price = parseFloat(raw?.price) || 0;
      const lengthRange = parseFishLengthRange(raw?.minLength, raw?.maxLength);
      if (!lengthRange.ok) {
        return NextResponse.json(
          { success: false, error: `รายการ "${name}": ${lengthRange.error}` },
          { status: 400 }
        );
      }
      // ห้ามค่าติดลบ (จะทำให้ charts/stats เพี้ยน) และต้องมี count หรือ weight > 0
      if (count < 0 || weight < 0 || price < 0) {
        return NextResponse.json(
          { success: false, error: `รายการ "${name}" มีค่าติดลบไม่ได้` },
          { status: 400 }
        );
      }
      if (count <= 0 && weight <= 0) {
        return NextResponse.json(
          { success: false, error: `รายการ "${name}" ต้องระบุจำนวนหรือน้ำหนัก` },
          { status: 400 }
        );
      }
      const item = { id: crypto.randomUUID(), speciesId, name, count, weight, price };
      if (lengthRange.minLength !== null) item.minLength = lengthRange.minLength;
      if (lengthRange.maxLength !== null) item.maxLength = lengthRange.maxLength;
      if (catalogSpecies.localName) item.localName = catalogSpecies.localName;
      if (raw?.photo) {
        const photo = String(raw.photo);
        const expectedPath = `web-fishing-records%2F${body.recordId}%2F`;
        if (!photo.startsWith('https://firebasestorage.googleapis.com/') || !photo.includes(expectedPath)) {
          return NextResponse.json(
            { success: false, error: 'URL รูปปลาไม่ถูกต้อง' },
            { status: 400 }
          );
        }
        item.photo = photo;
      }
      fishList.push(item);
    }

    // --- คำนวณ totals server-side จาก fishList (ไม่เชื่อค่าที่ client ส่งมา) ---
    const totalWeight = parseFloat(
      fishList.reduce((sum, f) => sum + (f.weight || 0), 0).toFixed(2)
    );
    const totalValue = parseFloat(
      fishList.reduce((sum, f) => sum + (f.weight || 0) * (f.price || 0), 0).toFixed(2)
    );

    // --- ประกอบเอกสาร เขียนเฉพาะ field ที่จำเป็น/มีค่าจริง ---
    const now = Timestamp.now();
    const record = {
      date: Timestamp.fromDate(catchDate),
      fishList,
      totalWeight,
      totalValue,
      verified: false,
      source,
      studyDataset: body.studyDataset,
      provenance: {
        origin: source,
        enteredByResearcher: true,
      },
      version: 'web-1',
      // ผูกกับ admin/researcher คนบันทึก — GET join users จาก userId เพื่อได้ชื่อผู้บันทึก
      userId: auth.uid,
      recordedBy: { uid: auth.uid, email: auth.email || '', role: auth.role || '' },
      createdAt: now,
      updatedAt: now,
    };

    // --- Validate: แหล่งน้ำต้องเลือก 1 ค่าจากแบบฟอร์ม ---
    if (!body.waterSource || !ALLOWED_WATER_SOURCES.has(body.waterSource.toString())) {
      return NextResponse.json(
        { success: false, error: 'กรุณาเลือกแหล่งน้ำ' },
        { status: 400 }
      );
    }

    // Optional fields — ใส่เมื่อมีค่าเท่านั้น
    record.waterSource = body.waterSource.toString();
    if (body.weather) record.weather = body.weather.toString();
    if (body.notes) record.notes = body.notes.toString();
    if (body.fishingGear?.name) {
      record.fishingGear = { name: body.fishingGear.name.toString() };
    }
    // ชื่อแหล่งจริง (ตลาด/ร้าน/ผู้ให้ข้อมูล) — ไม่ใช่ชาวประมงในระบบ
    if (body.fisherInfo?.name) {
      record.fisherInfo = { name: body.fisherInfo.name.toString().trim() };
    }
    // จุดจับปลาจาก dropdown fishingSpots — เก็บ shape ที่ GET อ่าน (location.spotName)
    if (body.fishingSpotName) {
      record.location = {
        spotName: body.fishingSpotName.toString(),
        ...(body.fishingSpotId ? { spotId: body.fishingSpotId.toString() } : {}),
      };
    }

    const docRef = adminDb.collection('fishingRecords').doc(body.recordId);
    await docRef.create(record);

    return NextResponse.json(
      // คืน fishList ที่ normalize แล้ว ซึ่งรวม species identity และ photo URL แล้ว
      { success: true, message: 'บันทึกการจับปลาสำเร็จ', id: docRef.id, fishList },
      { status: 201 }
    );
  } catch (error) {
    console.error('Error creating fishing record:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to create fishing record', message: error.message },
      { status: 500 }
    );
  }
}

// GET - Fetch fishing records with filters and pagination
export async function GET(request) {
  await ensureFirebaseReady();
  const rl = rateLimit(request, { ...RATE_LIMITS.AUTHENTICATED, key: 'fishing-records' });
  if (rl.limited) return tooManyRequests(rl);
  // Records carry fisher name, phone, village and GPS: staff see all,
  // anyone else only their own (?userId=<own uid>).
  const auth = await requireAuth(request);
  if (auth instanceof NextResponse) return auth;
  try {
    const { searchParams } = new URL(request.url);
    if (!canReadAllRecords(auth.role) && searchParams.get('userId') !== auth.uid) {
      return forbidden();
    }

    // Extract query parameters
    const searchTerm = searchParams.get('search') || '';
    const province = searchParams.get('province') || 'all';
    const verifiedStatus = searchParams.get('verifiedStatus') || searchParams.get('verified') || 'all';
    const dateFilter = searchParams.get('dateFilter') || 'all';
    const userId = searchParams.get('userId') || null;
    const pageSize = parseInt(searchParams.get('limit') || '10');
    const page = parseInt(searchParams.get('page') || '0');
    const minDate = searchParams.get('minDate'); // Year Filter (e.g., '2025-01-01')
    const dataset = searchParams.get('dataset') || 'primary';
    const recordId = searchParams.get('recordId') || null;

    // Query + transform + filter is shared with the PDF export route so both
    // stay in sync — see src/lib/fishing-records-query.js.
    const { records: paginatedRecords, stats, totalFilteredRecords } =
      await queryFishingRecords({
        search: searchTerm,
        province,
        verifiedStatus,
        dateFilter,
        minDate,
        dataset,
        userId,
        page,
        pageSize,
        recordId,
      });

    const endIndex = page * pageSize + pageSize;
    return NextResponse.json({
      success: true,
      data: paginatedRecords,
      stats,
      pagination: {
        page,
        pageSize,
        totalRecords: totalFilteredRecords,
        hasMore: endIndex < totalFilteredRecords,
      },
    });
  } catch (error) {
    console.error('Error fetching fishing records:', error);
    return NextResponse.json(
      {
        success: false,
        error: 'Failed to fetch fishing records',
        message: error.message,
      },
      { status: 500 }
    );
  }
}
