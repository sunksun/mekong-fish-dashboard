import { NextResponse } from 'next/server';
import { db } from '@/lib/firebase';
import {
  collection,
  addDoc,
  Timestamp
} from 'firebase/firestore';
import { rateLimit, tooManyRequests, RATE_LIMITS } from '@/lib/rate-limit';
import { requireAdminOrResearcher } from '@/lib/api-auth';
import { queryFishingRecords } from '@/lib/fishing-records-query';

// แหล่งที่มาตัวอย่างปลาที่รับได้จากฟอร์มบันทึกการจับปลาบน web dashboard
// map → field `source` ใน fishingRecords (prefix web_ เพื่อแยกจาก mobile_app)
const WEB_SOURCE_MAP = {
  field: 'web_field',           // จับได้เอง (ภาคสนาม)
  market: 'web_market',         // ซื้อจากตลาดปลาในชุมชน
  restaurant: 'web_restaurant', // รวบรวมจากร้านอาหารในท้องถิ่น
  facebook: 'web_facebook',     // เพจ Facebook
};

// แหล่งน้ำที่รับได้ — ตรงกับ WATER_SOURCES enum (src/types) ที่ charts จัดกลุ่มใช้
const ALLOWED_WATER_SOURCES = new Set(['main_river', 'tributary', 'pond', 'lake']);

// POST - Create a fishing record from the web dashboard (admin/researcher only).
// ใช้บันทึกข้อมูลจากแหล่งที่ไม่ใช่การจับภาคสนามผ่านมือถือ (ตลาด/ร้านอาหาร/Facebook)
// เขียนเข้า collection `fishingRecords` ให้ตรง schema จริงที่ downstream อ่าน:
//   - date (Timestamp) — orderBy หลายจุด + หน้าต่าง 30 วันของกระดิ่งปลาหายาก
//   - fishList[] {name,count,weight,price} — charts/stats/caught-species/rare-fish
//   - verified:false — ยังไม่ผ่านการตรวจสอบ
export async function POST(request) {
  const rl = rateLimit(request, { ...RATE_LIMITS.AUTHENTICATED, key: 'fishing-record-create' });
  if (rl.limited) return tooManyRequests(rl);

  const auth = await requireAdminOrResearcher(request);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await request.json();

    // --- Validate: วันที่จับ ---
    if (!body.date) {
      return NextResponse.json(
        { success: false, error: 'กรุณาระบุวันที่จับปลา (date)' },
        { status: 400 }
      );
    }
    const catchDate = new Date(body.date);
    if (isNaN(catchDate.getTime())) {
      return NextResponse.json(
        { success: false, error: 'รูปแบบวันที่ไม่ถูกต้อง' },
        { status: 400 }
      );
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

    const fishList = [];
    for (const raw of body.fishList) {
      const name = (raw?.name || '').toString().trim();
      const count = parseInt(raw?.count) || 0;
      const weight = parseFloat(raw?.weight) || 0;
      const price = parseFloat(raw?.price) || 0;
      if (!name) {
        return NextResponse.json(
          { success: false, error: 'ทุกรายการปลาต้องมีชื่อปลา' },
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
      const item = { name, count, weight, price };
      if (raw?.localName) item.localName = raw.localName.toString().trim();
      if (raw?.photo) item.photo = raw.photo;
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
      version: 'web-1',
      // ผูกกับ admin/researcher คนบันทึก — GET join users จาก userId เพื่อได้ชื่อผู้บันทึก
      userId: auth.uid,
      recordedBy: { uid: auth.uid, email: auth.email || '', role: auth.role || '' },
      createdAt: now,
      updatedAt: now,
    };

    // --- Validate: แหล่งน้ำ (ถ้าระบุ) ต้องอยู่ใน enum ---
    if (body.waterSource && !ALLOWED_WATER_SOURCES.has(body.waterSource.toString())) {
      return NextResponse.json(
        { success: false, error: 'แหล่งน้ำไม่ถูกต้อง (main_river/tributary/pond/lake)' },
        { status: 400 }
      );
    }

    // Optional fields — ใส่เมื่อมีค่าเท่านั้น
    if (body.waterSource) record.waterSource = body.waterSource.toString();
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

    const docRef = await addDoc(collection(db, 'fishingRecords'), record);

    return NextResponse.json(
      // คืน fishList ที่ normalize แล้วให้ client ใช้เป็นฐานสำหรับ PATCH แนบรูป
      // (source of truth — กัน drift ถ้า server เพิ่ม normalize ในอนาคต)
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
  const rl = rateLimit(request, { ...RATE_LIMITS.PUBLIC, key: 'fishing-records' });
  if (rl.limited) return tooManyRequests(rl);
  try {
    const { searchParams } = new URL(request.url);

    // Extract query parameters
    const searchTerm = searchParams.get('search') || '';
    const province = searchParams.get('province') || 'all';
    const verifiedStatus = searchParams.get('verifiedStatus') || searchParams.get('verified') || 'all';
    const dateFilter = searchParams.get('dateFilter') || 'all';
    const userId = searchParams.get('userId') || null;
    const pageSize = parseInt(searchParams.get('limit') || '10');
    const page = parseInt(searchParams.get('page') || '0');
    const minDate = searchParams.get('minDate'); // Year Filter (e.g., '2025-01-01')

    // Query + transform + filter is shared with the PDF export route so both
    // stay in sync — see src/lib/fishing-records-query.js.
    const { records: paginatedRecords, stats, totalFilteredRecords } =
      await queryFishingRecords({
        search: searchTerm,
        province,
        verifiedStatus,
        dateFilter,
        minDate,
        userId,
        page,
        pageSize,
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

