import { db } from '@/lib/firebase';
import { fishItemValue } from '@/lib/fish-value';
import { matchesFishingRecordSearch } from '@/lib/fishing-record-search';
import {
  collection,
  getDocs,
  getDoc,
  doc,
  query,
  where,
  orderBy,
  Timestamp,
} from 'firebase/firestore';
import { normalizeResearchDataset, recordMatchesResearchDataset } from '@/lib/research-period';

export { matchesFishingRecordSearch };

// Shared query + transform + client-side filter logic for the fishingRecords
// collection. Extracted verbatim from the GET /api/fishing-records route so
// that the CSV/table view AND the PDF export apply the SAME filtering and
// produce the SAME rows/totals (no drift between the two).
//
// Params (all optional, same names/semantics as the GET query string):
//   search, province, verifiedStatus, dateFilter, minDate, userId
//   page, pageSize  — pagination. Pass page = null to get the FULL filtered
//                     set (used by PDF export). userId also bypasses paging,
//                     matching the original route behavior.
//
// Returns { records, stats, totalFilteredRecords }.
export async function queryFishingRecords({
  search = '',
  province = 'all',
  verifiedStatus = 'all',
  dateFilter = 'all',
  minDate = null,
  dataset = 'primary',
  userId = null,
  page = 0,
  pageSize = 10,
  // recordId: คืนเฉพาะ record นี้ (ในรูปแบบ dashboard เดียวกับรายการปกติ) — ใช้โดย
  // /fishing/records?edit=<id> เพื่อเปิด modal แก้ไขจากหน้าอื่น เช่น /fish-prices
  // ไม่ผ่านตัวกรอง dataset/ค้นหา เพราะผู้ใช้ระบุตัว record มาแล้ว
  recordId = null,
} = {}) {
  const searchTerm = search || '';

  // Build Firestore query
  let constraints = [];

  // Filter by userId (for user-specific stats)
  if (userId) {
    constraints.push(where('userId', '==', userId));
  }

  // Note: province is filtered client-side because the structure varies
  // (location.address.province or location.spotName).

  // Filter by verification status
  if (verifiedStatus === 'verified') {
    constraints.push(where('verified', '==', true));
  }
  // 'unverified' is filtered client-side after query, because records without
  // a 'verified' field won't match verified == false.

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
  constraints.push(orderBy('date', 'desc'));

  const recordsRef = collection(db, 'fishingRecords');
  const q = query(recordsRef, ...constraints);
  const querySnapshot = await getDocs(q);

  // Collect all unique user IDs from ALL docs (before pagination)
  const normalizedDataset = normalizeResearchDataset(dataset);
  const allDocs = recordId
    ? querySnapshot.docs.filter((docSnapshot) => docSnapshot.id === recordId)
    : querySnapshot.docs.filter((docSnapshot) =>
      recordMatchesResearchDataset(docSnapshot.data(), normalizedDataset)
    );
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
    Array.from(userIds).map(async (uid) => {
      try {
        const userDoc = await getDoc(doc(db, 'users', uid));
        if (userDoc.exists()) {
          usersMap.set(uid, userDoc.data());
        }
      } catch (error) {
        console.error(`Error fetching user ${uid}:`, error);
      }
    })
  );

  // Fetch fish_species data for local_name enrichment
  const fishSpeciesSnapshot = await getDocs(collection(db, 'fish_species'));
  const fishSpeciesMap = new Map();
  fishSpeciesSnapshot.forEach((speciesDoc) => {
    const speciesData = speciesDoc.data();
    if (speciesData.common_name_thai) {
      fishSpeciesMap.set(speciesData.common_name_thai, speciesData);
    }
    if (speciesData.thai_name && !fishSpeciesMap.has(speciesData.thai_name)) {
      fishSpeciesMap.set(speciesData.thai_name, speciesData);
    }
  });

  // Process results and transform ALL docs to dashboard format (before pagination)
  let records = [];
  allDocs.forEach((docSnapshot) => {
    const data = docSnapshot.data();
    const userData = usersMap.get(data.userId);

    const transformed = {
      id: docSnapshot.id,

      fisherId: data.userId || '',
      fisherName: userData?.name || 'ไม่ระบุชื่อ',
      fisherEmail: userData?.email || '',
      fisherPhone: userData?.phone || '',
      fisherProvince: userData?.province || '',
      fisherDistrict: userData?.district || '',
      fisherVillage: userData?.village || '',

      fisherProfile: {
        profilePhoto: userData?.fisherProfile?.profilePhoto || null,
        nickname: userData?.fisherProfile?.nickname || null,
        age: userData?.fisherProfile?.age || null,
        experience: userData?.fisherProfile?.experience || null,
      },

      recordedBy: {
        name: data.recordedBy?.name || userData?.name || 'ไม่ระบุ',
        role: data.recordedBy?.role || userData?.role || 'ไม่ระบุ',
      },

      catchDate: data.date?.toDate?.()?.toISOString() || data.date,
      createdAt: data.createdAt?.toDate?.()?.toISOString() || data.createdAt,

      location: {
        province: data.location?.address?.province || data.location?.spotName || 'ไม่ระบุ',
        district: data.location?.address?.district || '',
        subDistrict: data.location?.address?.village || '',
        waterSource: data.waterSource || '',
        latitude: data.location?.coordinates?.latitude || data.location?.latitude,
        longitude: data.location?.coordinates?.longitude || data.location?.longitude,
        spotName: data.location?.spotName,
      },

      fishList: data.fishList || [],
      fishData: (data.fishList || []).map((fish) => {
        const speciesName = fish.name || '';
        const speciesInfo = fishSpeciesMap.get(speciesName);
        return {
          species: speciesName,
          localName: speciesInfo?.local_name || '',
          category: 'MEDIUM',
          quantity: parseInt(fish.count) || 0,
          weight: parseFloat(fish.weight) || 0,
          estimatedValue: fishItemValue(fish.price, fish.weight),
          minLength: fish.minLength,
          maxLength: fish.maxLength,
          photo: fish.photo,
        };
      }),

      method: data.fishingGear?.name || '',
      fishingGear: {
        name: data.fishingGear?.name || '',
        details: data.fishingGear?.details || '',
      },
      weather: data.weather || '',
      waterLevel: data.waterLevel || '',
      startTime: data.startTime || '',
      endTime: data.endTime || '',

      totalWeight: (() => {
        const fishListWeight = (data.fishList || []).reduce((sum, fish) => {
          return sum + (parseFloat(fish.weight) || 0);
        }, 0);
        const storedWeight = parseFloat(data.totalWeight) || 0;

        if (fishListWeight > 0) {
          const diff = Math.abs(storedWeight - fishListWeight);
          if (diff > 10 || diff / Math.max(fishListWeight, 0.1) > 0.1) {
            return fishListWeight;
          }
        }

        return storedWeight || fishListWeight;
      })(),
      totalValue: (data.fishList || []).reduce((sum, fish) => {
        const weight = parseFloat(fish.weight) || 0;
        const price = parseFloat(fish.price) || 0;
        return sum + weight * price;
      }, 0),

      sampleWeight: data.sampleWeight,
      noFishing: data.noFishing || false,
      usage: data.usage,

      verified: data.verified || false,

      isPaid: data.isPaid || false,
      paymentId: data.paymentId || null,
      paymentDate: data.paymentDate?.toDate?.()?.toISOString() || data.paymentDate || null,
      paymentAmount: data.paymentAmount || null,

      source: data.source || 'mobile_app',
      version: data.version,
    };

    records.push(transformed);
  });

  // Client-side filters (for fields not indexed in Firestore)
  if (verifiedStatus === 'unverified') {
    records = records.filter((record) => record.verified !== true);
  }

  if (province !== 'all') {
    records = records.filter((record) => {
      const recordProvince = record.location?.province || '';
      return recordProvince.includes(province);
    });
  }

  if (searchTerm.trim()) {
    records = records.filter((record) => matchesFishingRecordSearch(record, searchTerm));
  }

  // Statistics from filtered records (before pagination)
  const totalFilteredRecords = records.length;
  const stats = {
    totalRecords: totalFilteredRecords,
    totalWeight: records.reduce((sum, r) => sum + (r.totalWeight || 0), 0),
    totalValue: records.reduce((sum, r) => sum + (r.totalValue || 0), 0),
    verifiedCount: records.filter((r) => r.verified).length,
  };

  // Pagination AFTER filtering. page = null (or userId) => full set.
  let outRecords;
  if (userId || page === null) {
    outRecords = records;
  } else {
    const startIndex = page * pageSize;
    const endIndex = startIndex + pageSize;
    outRecords = records.slice(startIndex, endIndex);
  }

  return { records: outRecords, stats, totalFilteredRecords };
}
