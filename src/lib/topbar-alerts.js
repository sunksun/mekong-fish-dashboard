/**
 * รวบรวมการแจ้งเตือนสำหรับ TopBar
 * ดึงข้อมูลครั้งเดียวตอน mount จาก 3 แหล่ง:
 *  1. waterLevels — ระดับน้ำสูงวิกฤต (>=16 ม.)
 *  2. waterLevels — ฝนตกหนัก (>50 มม.)
 *  3. fishingRecords + fish_species — ปลาหายาก (CR/EN/VU)
 */

import { db } from './firebase';
import { collection, getDocs, query, orderBy, limit } from 'firebase/firestore';
import { formatThaiShort } from './date-format';
import { getCachedFishingRecordsDocs } from './fishing-records-cache';
import { buildWaterAlerts } from './water-alerts';

const RARE_STATUSES = new Set(['CR', 'EN', 'VU']);
const STATUS_THAI = { CR: 'ใกล้สูญพันธุ์อย่างยิ่ง', EN: 'ใกล้สูญพันธุ์', VU: 'เสี่ยงต่อการสูญพันธุ์' };

function toDate(raw) {
  if (!raw) return null;
  if (typeof raw.toDate === 'function') return raw.toDate();
  const d = new Date(raw);
  return isNaN(d.getTime()) ? null : d;
}

async function loadWaterAlerts() {
  // ดึง 14 records ล่าสุดเพื่อ detect trend (2 สัปดาห์)
  const q = query(collection(db, 'waterLevels'), orderBy('date', 'desc'), limit(14));
  const snap = await getDocs(q);
  const records = [];
  snap.forEach(doc => {
    const d = doc.data();
    const dt = toDate(d.date);
    if (!dt) return;
    records.push({
      id: doc.id,
      date: dt,
      dateLabel: formatThaiShort(dt),
      level: parseFloat(d.currentLevel),
      rain: parseFloat(d.rainfall),
      station: d.station || d.location || 'เชียงคาน',
    });
  });
  records.sort((a, b) => b.date - a.date); // ใหม่สุดก่อน

  // water alert logic ใช้ helper กลาง (src/lib/water-alerts.js) ร่วมกับ landing-data API
  return buildWaterAlerts(records);
}

async function loadRareFishAlerts() {
  const alerts = [];
  // Map ชื่อปลาหายาก
  const speciesSnap = await getDocs(collection(db, 'fish_species'));
  const rareMap = new Map();
  speciesSnap.forEach(doc => {
    const data = doc.data();
    const status = data.iucn_status || data.conservation_status;
    if (!RARE_STATUSES.has(status)) return;
    const names = [data.thai_name, data.common_name_thai, data.scientific_name, data.local_name]
      .filter(Boolean)
      .map(n => n.toString().trim().toLowerCase());
    names.forEach(n => rareMap.set(n, { status, displayName: data.thai_name || data.common_name_thai || data.scientific_name }));
  });

  if (rareMap.size === 0) return alerts;

  // Full-collection scan (cached 15 นาที ผ่าน fishing-records-cache.js) แทน
  // orderBy('createdAt').limit(50) เดิม — เรคคอร์ดที่จับปลาจริงในช่วง 30 วัน
  // แต่บันทึกเข้าระบบ (createdAt) ช้ากว่านั้นมาก (backfill) จะหลุด limit(50)
  // ไปได้ ทำให้พลาดปลาหายากที่ยังอยู่ในช่วง 30 วันตามวันจับจริง (d.date)
  const recSnapDocs = await getCachedFishingRecordsDocs();
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  recSnapDocs.forEach(doc => {
    const d = doc.data();
    const dt = toDate(d.date) || toDate(d.createdAt);
    if (!dt || dt < thirtyDaysAgo) return;
    if (!Array.isArray(d.fishList)) return;

    d.fishList.forEach((fish, idx) => {
      const fishName = (fish.name || fish.commonName || '').toString().trim().toLowerCase();
      if (!fishName) return;
      const hit = rareMap.get(fishName);
      if (!hit) return;
      const count = parseInt(fish.count) || 1;
      const fisher = d.fisherInfo?.name || 'ไม่ระบุ';
      alerts.push({
        id: `rare-${doc.id}-${idx}`,
        type: 'rare-fish',
        severity: hit.status === 'CR' ? 'critical' : 'warning',
        title: `ตรวจพบปลาหายาก: ${hit.displayName} (${STATUS_THAI[hit.status]})`,
        detail: `${count} ตัว โดย ${fisher} · ${formatThaiShort(dt)}`,
        timestamp: dt,
      });
    });
  });
  return alerts;
}

export async function loadTopBarAlerts() {
  const results = await Promise.allSettled([
    loadWaterAlerts(),
    loadRareFishAlerts(),
  ]);

  const all = [];
  results.forEach(r => {
    if (r.status === 'fulfilled') all.push(...r.value);
    else console.error('TopBar alert source failed:', r.reason);
  });

  all.sort((a, b) => b.timestamp - a.timestamp);
  return all.slice(0, 10);
}
