# ที่มาและวิธีคำนวณข้อมูลหน้า วิเคราะห์เชิงพื้นที่ (`/maps/analysis`)

> เอกสารนี้บันทึกที่มา/วิธีคำนวณของทุกส่วนบนหน้า `/maps/analysis` แบบตรวจสอบย้อนได้
> พร้อม **ข้อสังเกตเรื่องความถูกต้อง** ท้ายเอกสาร
>
> หน้า: [src/app/(dashboard)/maps/analysis/page.js](../src/app/(dashboard)/maps/analysis/page.js)
> API: [src/app/api/maps/analysis/route.js](../src/app/api/maps/analysis/route.js) · core: [src/lib/maps-gis.js](../src/lib/maps-gis.js)
> อัปเดตล่าสุดเทียบกับโค้ด: snapshot 2026-09-23 · test ที่เกี่ยว 21/21 ผ่าน

---

## 0. ภาพรวม — หน้านี้มี "สองแหล่งข้อมูล"

| ส่วนบนหน้า | แหล่งข้อมูล | กรอง study-period? | กรอง simulated? |
|---|---|---|---|
| **การ์ดสรุป 3 ใบ** (Section 1) | อ่าน Firestore ตรง (client SDK) | ✅ ใช่ (แก้แล้ว) | ✅ ใช่ (แก้แล้ว) |
| **กราฟ flow + แผนที่ GIS** | `GET /api/maps/analysis` → [buildGisData](../src/lib/maps-gis.js#L14) | ✅ ใช่ | ✅ ใช่ |

หลังปรับปรุง (2026-09-23) การ์ดสรุปกรอง simulated + study-period ให้ **ตรงกับแผนที่** แล้ว ([page.js](../src/app/(dashboard)/maps/analysis/page.js) `isRealInStudyPeriod`)

**สิทธิ์:** GIS API = ADMIN/RESEARCHER เท่านั้น ([route.js:9](../src/app/api/maps/analysis/route.js#L9)); การ์ดสรุปอ่าน `waterLevels` ที่ `read:if true`

---

## 1. การ์ดสรุป 3 ใบ (Section 1) — อ่าน Firestore ตรง

query: `waterLevels` (orderBy `date` desc, limit 60) แล้ว **กรองด้วย `isRealInStudyPeriod`** (ตัด simulated/mock + จำกัดช่วงปีการศึกษา + ไม่เกินวันนี้) ให้เกณฑ์ตรงกับ [buildGisData](../src/lib/maps-gis.js#L103)

| การ์ด | สูตร |
|---|---|
| **ระดับน้ำล่าสุด** | `waterLevels[0].currentLevel ?? waterLevel` (แถวใหม่สุดที่ผ่านตัวกรอง); ถ้าไม่ finite → "—" |
| **ปริมาณน้ำฝนล่าสุด** | `waterLevels[0].rainfall`; ถ้าว่าง/ไม่ finite → "ไม่มีข้อมูล" |
| **รายการระดับน้ำที่โหลด (สูงสุด 60)** | นับแถวที่ผ่านตัวกรองและมี level เป็นตัวเลข finite (ไอคอนกลาง ไม่ใช่ alert) |

> การ์ด "ภูมิปัญญาท้องถิ่น" **ถูกลบออกแล้ว** (เลิกใช้งาน) — ลบทั้งการ์ดและ query `fishingWisdom` ที่ไม่ได้ใช้

---

## 2. แผนที่ GIS + กราฟ flow — `buildGisData()`

โค้ด: [maps-gis.js:14-127](../src/lib/maps-gis.js#L14) · อ่าน 4 collection ผ่าน Admin SDK: `fishingSpots`, `fishingRecords`, `waterLevels`, `fish_species` ([route.js:15-16](../src/app/api/maps/analysis/route.js#L15))

### 2.1 ตัวกรอง (query params)
- `month` (`all` หรือ `YYYY-MM`), `verified` (`all`/`verified`), `species` (id/`all`), `gear` (`all`/`gillnet`/`other`) — validate ที่ [route.js:13](../src/app/api/maps/analysis/route.js#L13)

### 2.2 การจับคู่ record → จุดจับปลา (fish features)
วน `fishingRecords` แต่ละรายการ ([maps-gis.js:24-83](../src/lib/maps-gis.js#L24)):
1. ต้องอยู่ใน **primary study dataset** ([recordMatchesResearchDataset](../src/lib/research-period.js#L42)) — ไม่งั้นข้าม
2. กรองตามเดือน / verified / กลุ่มเครื่องมือ (`getFishingGear().gearFamily`)
3. จับคู่จุด: `location.spotId` (byId) ก่อน → ถ้าไม่มีใช้ `location.spotName` (byName); ชื่อซ้ำ = null (นับ `unmatched`)
4. กรอง fishList: ตัด placeholder/กุ้ง + กรองตามชนิดที่เลือก (จับคู่ด้วย `speciesId` หรือชื่อ)

**ต่อจุดสะสม (per spot):**
| ค่า | สูตร |
|---|---|
| `records` | จำนวน record ที่เข้าเงื่อนไข |
| `count` | Σ จำนวนตัว (เฉพาะ count ≥ 0; ไม่รู้จำนวน → `unknownCount`) |
| `weight` | Σ น้ำหนัก (ค่าลบปัดเป็น 0) |
| `averageWeightKg` | `weight ÷ weighedCount` — **ตัวหารนับเฉพาะตัวที่ชั่งแล้ว** (ปลาไม่ได้ชั่งไม่เข้าตัวหาร) [maps-gis.js:90](../src/lib/maps-gis.js#L90) |
| `diversity` | จำนวนชนิดปลาไม่ซ้ำ |
| `minLength`/`maxLength` | ช่วงความยาว เฉพาะ entry ที่ min>0 และ max≥min |
| `rare` | ปลาสถานะ IUCN ∈ CR/EN/VU/NT |
| `topFish` | 3 ชนิดที่จำนวนมากสุด |

### 2.3 สถานีน้ำ (water features)
วน `waterLevels` ([maps-gis.js:101-125](../src/lib/maps-gis.js#L101)):
- **ตัด** record ที่ `isSimulated === true` หรือ source มี "simulated/mock" ([maps-gis.js:103](../src/lib/maps-gis.js#L103))
- **จำกัดช่วง** primary study period + ไม่เกินวันนี้ ([maps-gis.js:106](../src/lib/maps-gis.js#L106))
- พิกัดสถานี: จากพิกัด record → ถ้าไม่มีและชื่อคือเชียงคาน/CKH ใช้พิกัดเอกสาร `[101.6619, 17.9031]`
- ต่อวัน: `level` = ค่าเฉลี่ยของ readings วันนั้น; `rainfall` = **เฉพาะวันที่มี reading เดียว** (หลาย reading = ambiguous → null, นับ `ambiguousRainDays`)
- ต่อสถานี: `average/min/max` ของ level, `rainfall` = Σ ของวันที่ไม่ ambiguous

### 2.4 รายงานคุณภาพข้อมูล (`quality`)
[maps-gis.js:126](../src/lib/maps-gis.js#L126): `unmatched` (record จับคู่จุดไม่ได้), `invalidDate`, `missingCoordinates`, `unlocatedStations`, `gillnetRecords`, `gillnetMissingLengthRecords`, `nonGillnetRecords`

### 2.5 การเรียงจุดบนกราฟ flow
[orderMekongFlowSpots](../src/lib/maps-analysis.js#L30): เรียงตามลำดับน้ำไหลจริง `MEKONG_FLOW_SPOT_ORDER` (บ้านหาดเบี้ย → บ้านคกมาด); จุดที่ไม่อยู่ในลิสต์วางก่อนจุดสุดท้าย

---

## 3. ข้อสังเกต — สถานะหลังปรับปรุง (snapshot 2026-09-23)

| ข้อ | เดิม | ที่ปรับปรุง |
|---|---|---|
| 1 | การ์ดน้ำ/ฝน ไม่กรอง simulated + ไม่จำกัด study-period → ต่างจากแผนที่ | ✅ **แก้แล้ว**: เพิ่ม `isRealInStudyPeriod` กรองให้ตรงกับ buildGisData (ดึงเผื่อ limit 60 แล้วกรอง) |
| 2 | ไอคอน Warning สีส้ม ชวนเข้าใจผิดว่าเป็น alert | ✅ **แก้แล้ว**: เปลี่ยนเป็น `FormatListNumbered` สี info (เป็นแค่จำนวนแถว ไม่ใช่เตือนภัย) |
| 3 | การ์ดภูมิปัญญา (เพดาน 100) | ✅ **ลบออก** (เลิกใช้งาน) — ลบทั้งการ์ด + query `fishingWisdom` + import ที่ไม่ใช้ |

### ✅ ส่วนที่ยืนยันว่าถูกต้อง
- **แผนที่ GIS**: กรอง primary dataset + simulated + study-period ครบ, จับคู่จุดด้วย spotId ก่อนชื่อ, นับ unmatched/invalidDate เป็น quality report
- **`averageWeightKg`** หารด้วย `weighedCount` (เฉพาะตัวที่ชั่ง) — ไม่เอาปลาที่ไม่ได้ชั่งมาเจือจางค่าเฉลี่ย ✓
- **rainfall** ตัดวันที่ ambiguous (หลาย reading) ออกจากผลรวม + รายงาน `ambiguousRainDays` ✓
- **count** แยกปลาที่ไม่รู้จำนวน (`unknownCount`) ออกจากตัวนับ ✓
- ขอบวัน/เดือนใช้ Bangkok ([bangkokDateKey](../src/lib/fishing-analytics.js#L12)); เขต IUCN, gear classification มี unit test
- auth gate 401/403 ก่อน validate; ตัวกรอง validate ด้วย regex
- การเรียงจุด flow ตามลำดับน้ำไหลจริง มี test ครอบคลุม
