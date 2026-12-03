import { ensureFirebaseReady } from '@/lib/firebase-ready';
import { NextResponse } from 'next/server';
import { requireAdminOrResearcher } from '@/lib/api-auth';
import { adminDb } from '@/lib/firebase-admin';
import { buildGisData } from '@/lib/maps-gis';
import { rateLimit, tooManyRequests, RATE_LIMITS } from '@/lib/rate-limit';
export async function GET(request) {
  await ensureFirebaseReady();
  const rl=rateLimit(request,{...RATE_LIMITS.AUTHENTICATED,key:'maps-analysis'});
  if(rl.limited) return tooManyRequests(rl);
  const auth=await requireAdminOrResearcher(request);
  if(auth instanceof NextResponse) return auth;
  const params=new URL(request.url).searchParams;
  const month=params.get('month') || 'all', verified=params.get('verified') || 'verified', gearFamily=params.get('gear') || 'all';
  if((month!=='all' && !/^20\d{2}-(0[1-9]|1[0-2])$/.test(month)) || !['all','verified'].includes(verified) || !['all','gillnet','other'].includes(gearFamily)) return NextResponse.json({error:'ตัวกรองไม่ถูกต้อง'},{status:400});
  try {
    const snapshots=await Promise.all(['fishingSpots','fishingRecords','waterLevels','fish_species'].map(name=>adminDb.collection(name).get()));
    const [spots,records,water,species]=snapshots.map(s=>s.docs.map(d=>({...d.data(),id:d.id})));
    return NextResponse.json({success:true,...buildGisData({spots,records,water,species,month,verified,speciesId:params.get('species') || 'all',gearFamily})});
  } catch(error) { console.error('GIS load failed',error); return NextResponse.json({error:'โหลดข้อมูล GIS ไม่สำเร็จ กรุณาลองใหม่'},{status:500}); }
}
