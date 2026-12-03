import { ensureFirebaseReady } from '@/lib/firebase-ready';
import { NextResponse } from 'next/server';
import { db } from '@/lib/firebase';
import { collection, getDocs, getDoc, doc, query, orderBy } from 'firebase/firestore';
import { rateLimit, tooManyRequests, RATE_LIMITS } from '@/lib/rate-limit';
import { withCors, corsPreflightResponse } from '@/lib/cors';
import { requireAdminOrResearcher } from '@/lib/api-auth';

export async function OPTIONS() {
  return corsPreflightResponse();
}

export async function GET(request) {
  await ensureFirebaseReady();
  const rl = rateLimit(request, { ...RATE_LIMITS.AUTHENTICATED, key: 'fish-verification' });
  if (rl.limited) return tooManyRequests(rl);
  const { searchParams } = new URL(request.url);
  const fishName = searchParams.get('fishName');

  // Detail mode: return all records that contain a specific fish name
  if (fishName) {
    // Detail mode returns fisher names per record → staff only.
    const auth = await requireAdminOrResearcher(request);
    if (auth instanceof NextResponse) return auth;
    try {
      const q = query(collection(db, 'fishingRecords'), orderBy('date', 'desc'));
      const snapshot = await getDocs(q);
      const matchedDocs = [];

      snapshot.forEach((docSnapshot) => {
        const data = docSnapshot.data();
        const fishList = data.fishList || [];
        fishList.forEach((fish, index) => {
          const name = fish.name || fish.commonName || 'ไม่ระบุ';
          if (name === fishName) {
            matchedDocs.push({ docSnapshot, data, fish, index });
          }
        });
      });

      // Fetch user names for matched records
      const userIds = new Set(matchedDocs.map(m => m.data.userId).filter(Boolean));
      const usersMap = new Map();
      await Promise.all(Array.from(userIds).map(async (uid) => {
        try {
          const userDoc = await getDoc(doc(db, 'users', uid));
          if (userDoc.exists()) usersMap.set(uid, userDoc.data());
        } catch (_) {}
      }));

      const records = matchedDocs.map(({ docSnapshot, data, fish, index }) => {
        const dateVal = data.date;
        let catchDate = null;
        if (dateVal && typeof dateVal === 'object' && dateVal.seconds) {
          catchDate = new Date(dateVal.seconds * 1000).toISOString().split('T')[0];
        } else if (typeof dateVal === 'string') {
          catchDate = dateVal;
        }
        const userData = usersMap.get(data.userId);
        return {
          recordId: docSnapshot.id,
          catchDate,
          location: data.location?.address?.province || data.location?.province || data.location?.district || data.location?.spotName || '',
          fisherName: userData?.name || 'ไม่ระบุ',
          fishIndex: index,
          // Stable per-fish id (present on ~most records). Legacy items have no
          // id; the client sends a fingerprint instead so the server can confirm
          // identity before writing.
          fishId: fish.id != null ? fish.id : null,
          currentName: fish.name || fish.commonName || 'ไม่ระบุ',
          localName: fish.localName || '',
          photo: fish.photo || null,
          weight: fish.weight || '',
          count: fish.count || '',
          // Per-fish verification status (legacy items have none → treated as
          // 'pending' by the client via getVerificationStatus). verifiedAt may be
          // a Firestore Timestamp; convert to ISO for the client.
          verificationStatus: fish.verificationStatus || null,
          verifiedBy: fish.verifiedBy || null,
          verifiedAt:
            fish.verifiedAt && typeof fish.verifiedAt === 'object' && fish.verifiedAt.seconds
              ? new Date(fish.verifiedAt.seconds * 1000).toISOString()
              : (fish.verifiedAt || null),
          fullFishList: data.fishList || [],
          fullFishData: data.fishData || null
        };
      });

      return withCors(NextResponse.json({ success: true, fishName, records }));
    } catch (error) {
      console.error('Error fetching fish records:', error);
      return withCors(NextResponse.json({ success: false, error: error.message }, { status: 500 }));
    }
  }

  // Default mode: aggregated list of all fish
  try {
    const q = query(collection(db, 'fishingRecords'), orderBy('date', 'desc'));
    const snapshot = await getDocs(q);

    const fishMap = new Map();

    snapshot.forEach((docSnapshot) => {
      const data = docSnapshot.data();
      const fishList = data.fishList || [];

      fishList.forEach((fish) => {
        const name = fish.name || fish.commonName || 'ไม่ระบุ';

        if (!fishMap.has(name)) {
          fishMap.set(name, {
            name,
            localName: '',
            photo: null,
            allPhotos: new Set(),
            recordCount: 0,
            verifiedCount: 0,
            uncertainCount: 0,
            pendingCount: 0
          });
        }

        const entry = fishMap.get(name);
        if (!entry.localName && fish.localName) {
          entry.localName = fish.localName;
        }
        if (!entry.photo && fish.photo) {
          entry.photo = fish.photo;
        }
        if (fish.photo) {
          entry.allPhotos.add(fish.photo);
        }
        entry.recordCount += 1;
        // Tally per-fish verification status (legacy items = pending)
        const vs = fish.verificationStatus;
        if (vs === 'verified') entry.verifiedCount += 1;
        else if (vs === 'uncertain') entry.uncertainCount += 1;
        else entry.pendingCount += 1;
      });
    });

    const results = [];
    fishMap.forEach((entry) => {
      results.push({
        name: entry.name,
        localName: entry.localName || '',
        photo: entry.photo || null,
        allPhotos: Array.from(entry.allPhotos),
        recordCount: entry.recordCount,
        hasPhoto: entry.photo !== null,
        verifiedCount: entry.verifiedCount,
        uncertainCount: entry.uncertainCount,
        pendingCount: entry.pendingCount
      });
    });

    results.sort((a, b) => a.name.localeCompare(b.name, 'th'));

    const withPhoto = results.filter(r => r.hasPhoto).length;

    return withCors(NextResponse.json({
      success: true,
      total: results.length,
      withPhoto,
      withoutPhoto: results.length - withPhoto,
      data: results
    }));
  } catch (error) {
    console.error('Error fetching fish verification data:', error);
    return withCors(NextResponse.json({ success: false, error: error.message }, { status: 500 }));
  }
}

