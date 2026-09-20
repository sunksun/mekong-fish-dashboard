/**
 * check-mesh-sizes.mjs
 * ─────────────────────────────────────────────────────────────────────────────
 * ตรวจหาบันทึกที่ขนาดตามองหลุดช่วงที่เป็นไปได้จริง เพื่อให้แก้ที่ต้นทางได้
 *
 * ที่มา: 2026-09-19 หน้า /public-reports/spots แสดงชั้น "ตา 0.4 ซม." ซึ่งเป็นตากว้าง
 *        4 มม. เล็กกว่าค่าต่ำสุดที่บันทึกจริง (2 ซม.) ถึง 5 เท่า และเล็กเกินกว่าจะจับ
 *        ปลาในชุดข้อมูลนี้ได้ — ผู้ดูแลยืนยันว่าหน่วยเป็นเซนติเมตรเสมอ จึงเป็นการ
 *        ตกจุดทศนิยมจาก "4" ไม่ใช่ปัญหาการแปลงหน่วย
 *
 * สคริปต์นี้ "อ่านอย่างเดียว" ไม่แก้ข้อมูลให้ เพราะการเดาค่าที่ถูกต้องแทนผู้บันทึก
 * อันตรายกว่าการปล่อยให้คนตรวจเอง — ผลลัพธ์เอาไปแก้ในหน้าแก้ไขบันทึกของแดชบอร์ด
 *
 * รัน:  node --env-file=.env.local scripts/check-mesh-sizes.mjs
 *       --min 1 --max 50   ปรับช่วงที่ยอมรับ (ค่าเริ่มต้นมาจาก PLAUSIBLE_MESH_CM)
 */
import { initializeApp } from 'firebase/app';
import { getFirestore, collection, getDocs } from 'firebase/firestore';
import { PLAUSIBLE_NET_DEPTH_M, getFishingGear } from '../src/lib/fishing-gear.js';
import { PLAUSIBLE_MESH_CM, meshStratumKey } from '../src/lib/mesh-stratification.js';

const argValue = (name) => { const i = process.argv.indexOf(name); return i > -1 ? process.argv[i + 1] : null; };
const min = Number(argValue('--min') ?? PLAUSIBLE_MESH_CM.min);
const max = Number(argValue('--max') ?? PLAUSIBLE_MESH_CM.max);

const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
if (!apiKey) { console.error('Missing NEXT_PUBLIC_FIREBASE_API_KEY — run with: node --env-file=.env.local …'); process.exit(1); }
const db = getFirestore(initializeApp({ apiKey, projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'tracking-fish-app' }));

const toDate = (d) => (d?.toDate ? d.toDate() : d ? new Date(d) : null);
const dayKey = (date) => (date && !Number.isNaN(date.getTime())
  ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date)
  : '—');

const snap = await getDocs(collection(db, 'fishingRecords'));

const suspicious = [];
const nonCmUnits = new Map();
const histogram = new Map();
const panelSuspects = [];
const badDepthRows = [];
const lengthByQuantity = new Map();
let gillnetRecords = 0;
let withLength = 0;
let withDepth = 0;
const depths = [];

snap.forEach((docSnap) => {
  const data = docSnap.data();
  const gear = getFishingGear(data);
  if (gear.gearFamily !== 'gillnet') return;
  gillnetRecords += 1;

  // ตรวจ unit ที่เก็บไว้จริง — parseMeshSizes อ่านแต่ค่าตัวเลข ถ้ามี unit อื่นปนจะไม่มีใครรู้
  const raw = data?.fishingGear?.details?.meshSizes;
  if (Array.isArray(raw)) {
    raw.forEach((item) => {
      const unit = item && typeof item === 'object' ? item.unit : null;
      if (unit && String(unit).toLowerCase() !== 'cm') {
        nonCmUnits.set(String(unit), (nonCmUnits.get(String(unit)) || 0) + 1);
      }
    });
  }

  const key = meshStratumKey(gear.meshSizesCm);
  histogram.set(key, (histogram.get(key) || 0) + 1);

  // ความครบของ "ความลึก" ตัดสินว่าดัชนีต่อพื้นที่ใช้ได้จริงแค่ไหน
  if (gear.totalDeployedLengthMeters !== null) withLength += 1;
  if (gear.netDepthMeters !== null) {
    withDepth += 1;
    depths.push(gear.netDepthMeters);
    if (gear.netDepthPlausible === false) {
      badDepthRows.push({
        id: docSnap.id,
        date: dayKey(toDate(data?.catchDate || data?.date || data?.timestamp)),
        length: gear.totalDeployedLengthMeters,
        depth: gear.netDepthMeters,
      });
    }
  }

  // ฟอร์มมือถือมีช่อง "ความยาว (ม.)" กับ "จำนวน (ผืน)" แยกกันโดยไม่บอกว่าความยาว
  // เป็นยาวรวมหรือยาวต่อผืน แต่ FISHING_EFFORT_METHOD.md สมมติว่าเป็นยาวรวม
  // ถ้ามีคนกรอกเป็นยาวต่อผืน ตัวหารจะต่ำกว่าจริง → ดัชนีสูงเกินจริงอย่างเป็นระบบ
  const quantity = Number(data?.fishingGear?.details?.quantity);
  if (Number.isFinite(quantity) && quantity >= 1 && gear.totalDeployedLengthMeters !== null) {
    if (!lengthByQuantity.has(quantity)) lengthByQuantity.set(quantity, []);
    lengthByQuantity.get(quantity).push(gear.totalDeployedLengthMeters);
  }
  if (Number.isFinite(quantity) && quantity > 1 && gear.totalDeployedLengthMeters !== null) {
    panelSuspects.push({
      id: docSnap.id,
      date: dayKey(toDate(data?.catchDate || data?.date || data?.timestamp)),
      length: gear.totalDeployedLengthMeters,
      quantity,
      perPanel: gear.totalDeployedLengthMeters / quantity,
    });
  }

  const offenders = gear.meshSizesCm.filter((value) => value < min || value > max);
  if (offenders.length === 0) return;

  suspicious.push({
    id: docSnap.id,
    date: dayKey(toDate(data?.catchDate || data?.date || data?.timestamp)),
    spot: data?.fishingSpot?.name || data?.spotName || data?.location?.spotName || '—',
    gear: gear.gearName,
    storedMesh: JSON.stringify(data?.fishingGear?.details?.meshSizes ?? data?.fishingGear?.details?.meshSize ?? null),
    parsed: gear.meshSizesCm.join(', '),
    offenders: offenders.join(', '),
    lengthM: gear.totalDeployedLengthMeters,
  });
});

console.log(`\nตรวจ ${snap.size} บันทึก · เป็นเครื่องมือมอง/อวนลอย ${gillnetRecords} บันทึก`);
console.log(`ช่วงขนาดตาที่ยอมรับ: ${min}–${max} ซม.\n`);

if (suspicious.length === 0) {
  console.log('✅ ไม่พบขนาดตาที่หลุดช่วง');
} else {
  console.log(`⚠️  พบ ${suspicious.length} บันทึกที่ขนาดตาหลุดช่วง — ต้องตรวจด้วยมือ:\n`);
  suspicious
    .sort((a, b) => a.date.localeCompare(b.date))
    .forEach((row) => {
      console.log(`  ${row.id}`);
      console.log(`    วันที่ ${row.date} · จุด ${row.spot} · ${row.gear} · ความยาวมอง ${row.lengthM ?? '—'} ม.`);
      console.log(`    ค่าที่เก็บไว้: ${row.storedMesh}  →  อ่านได้ ${row.parsed} ซม.  ค่าที่ผิดช่วง: ${row.offenders}`);
      console.log('');
    });
  console.log('แก้ที่หน้า "บันทึกการจับปลา" → เลือกบันทึก → แก้ไข → ช่อง "ขนาดตา (meshSize)"');
  console.log('แก้เสร็จแล้วต้องรัน `npm run embed:build -- --force` และ `npm run canon:all` ใหม่\n');
}

if (nonCmUnits.size > 0) {
  console.log('⚠️  พบ meshSizes ที่ unit ไม่ใช่ "cm" — parseMeshSizes() อ่านแต่ค่าตัวเลข จะตีเป็นเซนติเมตรทั้งหมด:');
  [...nonCmUnits.entries()].forEach(([unit, count]) => console.log(`    unit="${unit}" ${count} รายการ`));
  console.log('');
}

// ── ความครบของความลึกมอง (ดัชนีต่อพื้นที่) ──
const coverage = withLength > 0 ? (withDepth / withLength) * 100 : 0;
console.log('── ความครบของ "ความลึก (ม.)" — ใช้คำนวณดัชนีต่อพื้นที่มอง ──');
console.log(`  มีความยาว          ${withLength} บันทึก`);
console.log(`  มีความลึกด้วย       ${withDepth} บันทึก  (${coverage.toFixed(1)}%)`);
if (depths.length > 0) {
  const sorted = [...depths].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  console.log(`  ช่วงความลึก        ${sorted[0]} – ${sorted[sorted.length - 1]} ม. · มัธยฐาน ${median} ม.`);
  const odd = sorted.filter(d => d < PLAUSIBLE_NET_DEPTH_M.min || d > PLAUSIBLE_NET_DEPTH_M.max);
  if (odd.length > 0) {
    console.log(`  ⚠️  ความลึกหลุดช่วง ${PLAUSIBLE_NET_DEPTH_M.min}–${PLAUSIBLE_NET_DEPTH_M.max} ม.: ${odd.length} บันทึก — ${[...new Set(odd)].join(', ')}`);
    console.log('      ค่าเหล่านี้อยู่ระดับ "ความยาว" ของมอง น่าจะกรอกสลับช่อง — ถูกกันออกจากดัชนีต่อพื้นที่แล้ว');
    console.log('      (ไม่กระทบดัชนีต่อความยาว) รายการที่ต้องแก้:');
    badDepthRows.sort((a, b) => b.depth - a.depth).forEach(r => console.log(`        ${r.id}  ${r.date}  ยาว ${r.length} ม. · ลึก ${r.depth} ม.`));
  }
}
console.log(coverage >= 50
  ? '  → ครอบคลุมเกินครึ่ง ใช้ดัชนีต่อพื้นที่เป็นผลเสริมได้'
  : '  → ยังไม่ถึงครึ่ง ดัชนีต่อพื้นที่ใช้ดูแนวโน้มได้ แต่ยังไม่ควรอ้างเป็นผลหลัก');
console.log('');

// ── ความกำกวมระหว่าง "ความยาว" กับ "จำนวน (ผืน)" ──
//
// การทดสอบที่ชี้ขาด: ถ้า "ความยาว" คือยาวรวม ค่ามัธยฐานต้องโตตามจำนวนผืน
// (1 ผืน ~100 ม. · 2 ผืน ~200 ม. · 4 ผืน ~400 ม.)
// ถ้าเป็นยาวต่อผืน ค่ามัธยฐานจะทรงตัวใกล้เดิมไม่ว่าจะกี่ผืน
const median = (arr) => { const a = [...arr].sort((x, y) => x - y); return a[Math.floor(a.length / 2)]; };
const qRows = [...lengthByQuantity.entries()]
  .filter(([, lengths]) => lengths.length >= 5)
  .sort((a, b) => a[0] - b[0]);
if (qRows.length >= 2) {
  console.log('── "ความยาว" เป็นยาวรวม หรือ ยาวต่อผืน? ──');
  console.log('  อ่านอย่างไร: ถ้าเป็น "ยาวรวม" กลุ่ม 2 ผืนต้องมีความยาวราวสองเท่าของกลุ่ม 1 ผืน');
  console.log('              ถ้าเป็น "ยาวต่อผืน" ความยาวจะเท่า ๆ เดิมไม่ว่าจะกี่ผืน\n');

  qRows.forEach(([q, lengths]) => {
    const counts = new Map();
    lengths.forEach(v => counts.set(v, (counts.get(v) || 0) + 1));
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5)
      .map(([v, c]) => `${v} ม.(${c})`).join('  ');
    console.log(`  ${String(q).padStart(3)} ผืน · ${String(lengths.length).padStart(4)} บันทึก · มัธยฐาน ${String(median(lengths)).padStart(5)} ม.`);
    console.log(`         ค่าที่พบบ่อย: ${top}`);
  });

  // เทียบมัธยฐานดิบของกลุ่มแรกกับกลุ่มสุดท้าย โดยไม่หารด้วยจำนวนผืน
  const first = qRows[0];
  const last = qRows[qRows.length - 1];
  const expectedIfTotal = median(first[1]) * (last[0] / first[0]);
  const observed = median(last[1]);
  const ratio = observed / expectedIfTotal;
  console.log(`\n  กลุ่ม ${last[0]} ผืน: ถ้าเป็น "ยาวรวม" ควรได้ราว ${expectedIfTotal} ม. · ที่พบจริง ${observed} ม. (${(ratio * 100).toFixed(0)}% ของที่คาด)`);
  if (ratio >= 0.75) {
    console.log('  → ✅ ความยาวโตตามจำนวนผืน แปลว่าเป็น "ยาวรวม" ตรงกับที่ FISHING_EFFORT_METHOD.md สมมติไว้');
  } else if (ratio <= 0.65) {
    console.log('  → 🔴 ความยาวไม่โตตามจำนวนผืน — แทบเท่าเดิม แปลว่าน่าจะกรอกเป็น "ยาวต่อผืน"');
    console.log(`     ถ้าใช่ ${last[1].length} บันทึกในกลุ่มนี้มีตัวหารต่ำกว่าจริง ${last[0]} เท่า → ดัชนีสูงเกินจริง ${last[0]} เท่า`);
    console.log('     ⚠️ ต้องยืนยันกับผู้เก็บข้อมูลก่อนแก้ — ตัวเลขอย่างเดียวชี้ขาดไม่ได้ 100%');
  } else {
    console.log('  → ⚠️ ก้ำกึ่ง ตัวเลขอย่างเดียวตัดสินไม่ได้ ต้องถามผู้เก็บข้อมูล');
  }
  console.log('');
}

if (panelSuspects.length > 0) {
  const tooShort = panelSuspects.filter(r => r.perPanel < 20);
  console.log(`── บันทึกหลายผืนที่ยาวต่อผืนสั้นผิดปกติ (<20 ม./ผืน): ${tooShort.length} จาก ${panelSuspects.length} บันทึก ──`);
  console.log('  มองผืนหนึ่งสั้นกว่า 20 เมตรแทบไม่มี — ค่าพวกนี้น่าจะกรอกจำนวนผืนผิดหรือกรอกความยาวผิด');
  tooShort
    .sort((a, b) => a.perPanel - b.perPanel)
    .slice(0, 20)
    .forEach(row => console.log(`  ${row.id}  ${row.date}  ยาว ${row.length} ม. / ${row.quantity} ผืน = ${row.perPanel.toFixed(1)} ม.ต่อผืน`));
  if (tooShort.length > 20) console.log(`  … และอีก ${tooShort.length - 20} บันทึก`);
  if (tooShort.length === 0) console.log('  ✅ ไม่พบ');
  console.log('');
}

console.log('── การกระจายของขนาดตา (บันทึก) ──');
[...histogram.entries()]
  .sort((a, b) => b[1] - a[1])
  .forEach(([key, count]) => {
    const flag = key !== 'unknown' && key.split('+').map(Number).some(v => v < min || v > max) ? '  ⚠️' : '';
    console.log(`  ${key.padEnd(12)} ${String(count).padStart(4)} บันทึก${flag}`);
  });
console.log('');
process.exit(0);
