import { NextResponse } from 'next/server';
import { db } from '@/lib/firebase';
import {
  collection,
  getDocs,
  getDoc,
  doc,
  addDoc,
  query,
  where,
  orderBy,
  limit,
  Timestamp
} from 'firebase/firestore';
import { rateLimit, tooManyRequests, RATE_LIMITS } from '@/lib/rate-limit';
import { requireAdminOrResearcher } from '@/lib/api-auth';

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

    // console.log('📋 API Query Parameters:', {
    //   userId,
    //   verifiedStatus,
    //   searchTerm,
    //   province,
    //   dateFilter,
    //   limit: pageSize
    // });

    // Build Firestore query
    let constraints = [];

    // Filter by userId (for user-specific stats)
    if (userId) {
      // console.log('🔍 Filtering by userId:', userId);
      constraints.push(where('userId', '==', userId));
    }

    // Note: We can't filter by province directly because the structure varies
    // (location.address.province or location.spotName)
    // We'll do client-side filtering instead

    // Filter by verification status
    if (verifiedStatus === 'verified') {
      // console.log('✅ Adding verified filter: verified == true');
      constraints.push(where('verified', '==', true));
    } else if (verifiedStatus === 'unverified') {
      // ไม่ใส่ where constraint — กรอง client-side หลัง query เพราะ records ที่ไม่มี field 'verified' จะไม่ถูก match โดย verified==false
    } else {
      // console.log('ℹ️ No verified filter applied (showing all records)');
    }

    // Filter by minimum date (Year Filter from client)
    if (minDate) {
      const minDateObj = new Date(minDate);
      constraints.push(where('date', '>=', Timestamp.fromDate(minDateObj)));
    }

    // Filter by date range - mobile app uses 'date' field
    if (dateFilter !== 'all') {
      const now = new Date();
      let startDate;

      switch (dateFilter) {
        case 'today':
          startDate = new Date(now.setHours(0, 0, 0, 0));
          break;
        case 'week':
          startDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
          break;
        case 'month':
          startDate = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
          break;
      }

      if (startDate) {
        constraints.push(where('date', '>=', Timestamp.fromDate(startDate)));
      }
    }

    // Add ordering - mobile app uses 'date' field
    // NOTE: Composite index required for userId + date ordering
    // Index: userId (Ascending) + date (Descending)
    constraints.push(orderBy('date', 'desc'));

    // Create query
    const recordsRef = collection(db, 'fishingRecords');

    // For pagination: fetch all records then slice client-side
    // (Firestore doesn't support offset, only startAfter cursor)
    const q = query(recordsRef, ...constraints);

    // Execute query
    const querySnapshot = await getDocs(q);

    // console.log(`📊 Query returned ${querySnapshot.size} records`);
    // if (userId) {
    //   console.log(`   (filtered for userId: ${userId})`);
    // }

    // Collect all unique user IDs from ALL docs (before pagination)
    const allDocs = querySnapshot.docs;
    const userIds = new Set();
    allDocs.forEach((docSnapshot) => {
      const data = docSnapshot.data();
      if (data.userId) {
        userIds.add(data.userId);
      }
    });

    // Fetch user data for all unique user IDs
    const usersMap = new Map();
    await Promise.all(
      Array.from(userIds).map(async (userId) => {
        try {
          const userDoc = await getDoc(doc(db, 'users', userId));
          if (userDoc.exists()) {
            usersMap.set(userId, userDoc.data());
          }
        } catch (error) {
          console.error(`Error fetching user ${userId}:`, error);
        }
      })
    );

    // Fetch fish_species data for local_name enrichment
    const fishSpeciesSnapshot = await getDocs(collection(db, 'fish_species'));
    const fishSpeciesMap = new Map();
    fishSpeciesSnapshot.forEach(speciesDoc => {
      const speciesData = speciesDoc.data();
      // Map by common_name_thai (primary)
      if (speciesData.common_name_thai) {
        fishSpeciesMap.set(speciesData.common_name_thai, speciesData);
      }
      // Map by thai_name (secondary)
      if (speciesData.thai_name && !fishSpeciesMap.has(speciesData.thai_name)) {
        fishSpeciesMap.set(speciesData.thai_name, speciesData);
      }
    });

    // Process results and transform ALL docs to match dashboard format (before pagination)
    let records = [];
    allDocs.forEach((docSnapshot) => {
      const data = docSnapshot.data();

      // Get user data
      const userData = usersMap.get(data.userId);

      // Transform mobile app data structure to dashboard format
      const transformed = {
        id: docSnapshot.id,

        // Fisher info - fetch from users collection
        fisherId: data.userId || '',
        fisherName: userData?.name || 'ไม่ระบุชื่อ',
        fisherEmail: userData?.email || '',
        fisherPhone: userData?.phone || '',
        fisherProvince: userData?.province || '',
        fisherDistrict: userData?.district || '',
        fisherVillage: userData?.village || '',

        // Fisher profile with photo
        fisherProfile: {
          profilePhoto: userData?.fisherProfile?.profilePhoto || null,
          nickname: userData?.fisherProfile?.nickname || null,
          age: userData?.fisherProfile?.age || null,
          experience: userData?.fisherProfile?.experience || null
        },

        // Recorded by info - from recordedBy field or fallback to fisher data
        recordedBy: {
          name: data.recordedBy?.name || userData?.name || 'ไม่ระบุ',
          role: data.recordedBy?.role || userData?.role || 'ไม่ระบุ'
        },

        // Date handling - mobile app uses 'date' field
        catchDate: data.date?.toDate?.()?.toISOString() || data.date,
        createdAt: data.createdAt?.toDate?.()?.toISOString() || data.createdAt,

        // Location handling - mobile app has different structure
        location: {
          province: data.location?.address?.province || data.location?.spotName || 'ไม่ระบุ',
          district: data.location?.address?.district || '',
          subDistrict: data.location?.address?.village || '',
          waterSource: data.waterSource || '',
          latitude: data.location?.coordinates?.latitude || data.location?.latitude,
          longitude: data.location?.coordinates?.longitude || data.location?.longitude,
          spotName: data.location?.spotName
        },

        // Fish data - mobile app uses 'fishList' instead of 'fishData'
        fishList: data.fishList || [], // Preserve original fishList from mobile app
        fishData: (data.fishList || []).map(fish => {
          const speciesName = fish.name || '';
          const speciesInfo = fishSpeciesMap.get(speciesName);
          return {
            species: speciesName,
            localName: speciesInfo?.local_name || '', // Add local_name from fish_species
            category: 'MEDIUM', // We don't have category in mobile data
            quantity: parseInt(fish.count) || 0,
            weight: parseFloat(fish.weight) || 0,
            estimatedValue: parseFloat(fish.price) * parseInt(fish.count) || 0,
            minLength: fish.minLength,
            maxLength: fish.maxLength,
            photo: fish.photo
          };
        }),

        // Fishing details
        method: data.fishingGear?.name || '',
        fishingGear: {
          name: data.fishingGear?.name || '',
          details: data.fishingGear?.details || ''
        },
        weather: data.weather || '',
        waterLevel: data.waterLevel || '',
        startTime: data.startTime || '',
        endTime: data.endTime || '',

        // Calculated totals
        // Calculate from fishList first
        totalWeight: (() => {
          const fishListWeight = (data.fishList || []).reduce((sum, fish) => {
            return sum + (parseFloat(fish.weight) || 0);
          }, 0);
          const storedWeight = parseFloat(data.totalWeight) || 0;

          // Use fishList calculation if:
          // 1. fishList has data and calculated weight > 0
          // 2. Stored weight is 0 or significantly different
          if (fishListWeight > 0) {
            const diff = Math.abs(storedWeight - fishListWeight);
            // If difference is more than 10% or > 10kg, use calculated
            if (diff > 10 || (diff / Math.max(fishListWeight, 0.1)) > 0.1) {
              return fishListWeight;
            }
          }

          // Otherwise use stored weight
          return storedWeight || fishListWeight;
        })(),
        totalValue: (data.fishList || []).reduce((sum, fish) => {
          const weight = parseFloat(fish.weight) || 0;
          const price = parseFloat(fish.price) || 0;
          return sum + (weight * price);
        }, 0),

        // Additional fields from mobile app
        sampleWeight: data.sampleWeight,
        noFishing: data.noFishing || false,
        usage: data.usage,

        // Verification status - mobile app doesn't have this, default to false
        verified: data.verified || false,

        // Payment status
        isPaid: data.isPaid || false,
        paymentId: data.paymentId || null,
        paymentDate: data.paymentDate?.toDate?.()?.toISOString() || data.paymentDate || null,
        paymentAmount: data.paymentAmount || null,

        // Source tracking
        source: data.source || 'mobile_app',
        version: data.version
      };

      records.push(transformed);
    });

    // Apply client-side filters (for fields not indexed in Firestore)
    // Filter unverified: records ที่ verified != true (รวม undefined/null/false)
    if (verifiedStatus === 'unverified') {
      records = records.filter(record => record.verified !== true);
    }

    // Filter by province
    if (province !== 'all') {
      records = records.filter(record => {
        const recordProvince = record.location?.province || '';
        return recordProvince.includes(province);
      });
    }

    // Filter by search term
    if (searchTerm) {
      const searchLower = searchTerm.toLowerCase();
      records = records.filter(record => {
        const matchesName = record.fisherName?.toLowerCase().includes(searchLower);
        const matchesProvince = record.location?.province?.toLowerCase().includes(searchLower);
        const matchesSpotName = record.location?.spotName?.toLowerCase().includes(searchLower);
        const matchesSpecies = record.fishData?.some(fish =>
          fish.species?.toLowerCase().includes(searchLower)
        );
        return matchesName || matchesProvince || matchesSpotName || matchesSpecies;
      });
    }

    // Calculate statistics from filtered records (before pagination)
    const totalFilteredRecords = records.length;
    const stats = {
      totalRecords: totalFilteredRecords,
      totalWeight: records.reduce((sum, r) => sum + (r.totalWeight || 0), 0),
      totalValue: records.reduce((sum, r) => sum + (r.totalValue || 0), 0),
      verifiedCount: records.filter(r => r.verified).length,
    };

    // Apply pagination AFTER filtering (unless userId is specified)
    const startIndex = page * pageSize;
    const endIndex = startIndex + pageSize;
    const paginatedRecords = userId ? records : records.slice(startIndex, endIndex);

    return NextResponse.json({
      success: true,
      data: paginatedRecords,
      stats,
      pagination: {
        page,
        pageSize,
        totalRecords: totalFilteredRecords,
        hasMore: endIndex < totalFilteredRecords
      }
    });

  } catch (error) {
    console.error('Error fetching fishing records:', error);
    return NextResponse.json(
      {
        success: false,
        error: 'Failed to fetch fishing records',
        message: error.message
      },
      { status: 500 }
    );
  }
}
