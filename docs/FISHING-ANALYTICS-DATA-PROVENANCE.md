# ที่มาและวิธีคำนวณข้อมูลทั้งหมดบนหน้า วิเคราะห์ข้อมูลการจับปลา (`/fishing/analytics`)

> เอกสารนี้บันทึกว่า **ทุกตัวเลข/ทุกกราฟ** บนหน้า `/fishing/analytics` ดึงมาจากไหน
> และคำนวณอย่างไร แบบตรวจสอบย้อนได้ พร้อม **ข้อสังเกตเรื่องความถูกต้อง** ท้ายเอกสาร
>
> ไฟล์หน้าเพจ: [src/app/(dashboard)/fishing/analytics/page.js](../src/app/(dashboard)/fishing/analytics/page.js)
> อัปเดตล่าสุดเทียบกับโค้ด: snapshot 2026-09-22 · ชุดทดสอบ [fishing-analytics.test.js](../src/lib/fishing-analytics.test.js) ผ่าน 7/7

---

## 0. หลักการรวม (อ่านก่อน)

หน้านี้ **ไม่ได้อ่าน Firestore ตรง** แต่เรียกผ่าน API 2 ตัว (ต่างจากหน้า dashboard ที่อ่าน client-side):

| ส่วนบนหน้า | API | Collection ที่อ่าน |
|---|---|---|
| การ์ด KPI 4 ใบ + เทรนด์ | `GET /api/fishing-records/stats` | `fishingRecords` |
| กราฟทั้ง 5 กราฟ | `GET /api/fishing-records/charts` | `fishingRecords` + `fish_species` |

**หลักการสำคัญ:**

1. **`fishList[]` เป็น source of truth** — `totalWeight`/`totalValue` คำนวณสดจาก `fishList` ทุกครั้งผ่าน [computeFishListTotals()](../src/lib/fish-value.js#L46) เหมือนหน้า dashboard ไม่เชื่อค่าที่เก็บระดับ record

2. **กรอง 2 ชั้นเสมอ:**
   - ชั้นชุดข้อมูล: [recordMatchesResearchDataset(data, dataset)](../src/lib/research-period.js#L42) — default `primary` = ปีการศึกษา พ.ศ. 2569 (ค.ศ. 2026)
   - ชั้นช่วงวันที่: [recordMatchesAnalyticsRange(data, minDate, maxDate)](../src/lib/fishing-analytics.js#L48) ตามเดือน/ปีที่เลือก (ขอบบน **exclusive**)
   - ช่วงวันที่ถูก **intersect กับช่วงปีการศึกษา** ด้วย [intersectWithPrimaryStudyRange()](../src/lib/research-period.js#L60) — client ขอช่วงไหนก็ไม่หลุดออกนอกปี 2026

3. **สิทธิ์เข้าถึง:** เฉพาะ ADMIN และ RESEARCHER ([page.js:174](../src/app/(dashboard)/fishing/analytics/page.js#L174))

4. **เขตเวลา Asia/Bangkok** ทุกการแปลงวัน/เดือน ผ่าน [bangkokDateKey()](../src/lib/fishing-analytics.js#L12) / [bangkokYearMonthParts()](../src/lib/fishing-analytics.js#L19)

---

## 1. ตัวกรองช่วงเวลา (เดือน/ปี)

- ปีให้เลือกปีเดียว: **พ.ศ. 2569** (`ANALYTICS_START_BE_YEAR`, [page.js:161-163](../src/app/(dashboard)/fishing/analytics/page.js#L161-L163))
- เดือน: "แสดงทั้งหมด" (ทั้งปี) หรือเลือก 1 เดือน
- แปลงเป็นช่วงวันที่ ค.ศ. ด้วย [getAnalyticsDateRange(month, beYear)](../src/lib/fishing-analytics.js#L26):
  - ทั้งปี → `2026-01-01` ถึงก่อน `2027-01-01`
  - รายเดือน เช่น ก.ย. → `2026-09-01` ถึงก่อน `2026-10-01` (ขอบบน exclusive, ข้ามปีถูกต้อง)
- ช่วง "ก่อนหน้า" สำหรับคำนวณเทรนด์ [getPreviousAnalyticsDateRange()](../src/lib/fishing-analytics.js#L41):
  - ทั้งปี → ปีก่อนหน้า (พ.ศ. 2568) · รายเดือน → เดือนก่อนหน้า (ข้ามปีถูกต้อง)

---

## 2. การ์ด KPI 4 ใบ — จาก `/api/fishing-records/stats`

โค้ด API: [stats/route.js:58-87](../src/app/api/fishing-records/stats/route.js#L58-L87) · โค้ดหน้า: [page.js:210-231](../src/app/(dashboard)/fishing/analytics/page.js#L210-L231)

| การ์ด | ตัวแปร | สูตร |
|---|---|---|
| การจับปลาทั้งหมด (ครั้ง) | `totalCatches` | นับ record ที่ผ่านตัวกรอง 2 ชั้น = `totalRecords` |
| น้ำหนักรวม (กก.) | `totalWeight` | `Σ over records ( Σ over fishList parseFloat(weight)||0 )` (ไม่กรองชนิด) |
| มูลค่ารวม (บาท) | `totalValue` | `Σ over records ( Σ fishItemValue(price,weight) )` — price×weight เฉพาะเมื่อทั้งคู่ >0 |
| เฉลี่ยต่อครั้ง (กก./ครั้ง) | `averagePerCatch` | `totalWeight ÷ totalRecords` (คำนวณฝั่ง client [page.js:213](../src/app/(dashboard)/fishing/analytics/page.js#L213)) |

- `totalWeight`/`totalValue` ปัดทศนิยม 2 ตำแหน่งฝั่ง API, การ์ดแสดง 1 ตำแหน่ง (น้ำหนัก) / จำนวนเต็ม (มูลค่า)
- [fishItemValue()](../src/lib/fish-value.js#L24): `price` = บาท/กก. คูณ `weight` (ไม่ใช่ count); ปลาที่ไม่ได้ขาย (price 0/ว่าง) → มูลค่า 0 แต่ยังนับน้ำหนัก

### 2.1 เทรนด์ (% เทียบช่วงก่อน)
- ยิง request ที่สองด้วยช่วง "ก่อนหน้า" แล้วคำนวณ [calcTrend()](../src/app/(dashboard)/fishing/analytics/page.js#L176): `(current − previous) / previous × 100`
- ถ้า previous = 0 หรือไม่มี → คืน `null` → **ซ่อนป้ายเทรนด์** (ไม่แสดง +∞% หลอกตา)
- `averagePerCatch` เทรนด์เทียบกับ `prevAvg = prevWeight / prevRecords`

---

## 3. กราฟทั้ง 5 — จาก `/api/fishing-records/charts`

โค้ด API: [charts/route.js](../src/app/api/fishing-records/charts/route.js) · loop เดียวสร้างทุก map ([charts/route.js:65-113](../src/app/api/fishing-records/charts/route.js#L65-L113))

### 3.1 แนวโน้มรายเดือน (`monthlyTrends`)
- จัดกลุ่มตาม **ปี-เดือน (Bangkok)** ([charts/route.js:70-82](../src/app/api/fishing-records/charts/route.js#L70-L82))
- ต่อเดือนเก็บ: `catches` (นับ record), `weight` + `value` (จาก `computeFishListTotals`)
- เรียงตามวันที่ แสดง 3 เส้น: ครั้ง / น้ำหนัก (แกนซ้าย) · มูลค่า (แกนขวา)
- คำอธิบายใต้กราฟ [describeMonthlyTrends()](../src/lib/fishing-analytics.js#L66): บอกเดือนที่ครั้ง/น้ำหนัก/มูลค่า **สูงสุด**

### 3.2 การกระจายตัวของชนิดปลา (`speciesDistribution`)
- จาก `fishList` จัดกลุ่มตามชื่อชนิด ([charts/route.js:84-104](../src/app/api/fishing-records/charts/route.js#L84-L104))
- **`count` = Σ จำนวนตัว** ([getFishCount](../src/lib/firestore-helpers.js#L49)) · เก็บ `totalWeight` ด้วยแต่กราฟใช้ `count`
- **ตัดกุ้ง/placeholder ออก** ([isExcludedOrPlaceholder](../src/lib/firestore-helpers.js#L131))
- เอา **15 ชนิดแรก** เรียง count มากไปน้อย ([charts/route.js:126-133](../src/app/api/fishing-records/charts/route.js#L126-L133))
- คำอธิบาย % คิดจาก **เฉพาะชนิดที่แสดงบนกราฟ** (ระบุชัดในข้อความ) [describeSpeciesDistribution()](../src/lib/fishing-analytics.js#L93)

### 3.3 วิธีการจับปลา (`catchByMethod`)
- **`count` = จำนวน record (ครั้ง)** ไม่ใช่จำนวนตัวปลา ([charts/route.js:107-108](../src/app/api/fishing-records/charts/route.js#L107-L108))
- แหล่งชื่อวิธี: `fishingGear.name || method || 'ไม่ระบุ'`
- เรียงมากไปน้อย (ไม่ตัด top-N)

### 3.4 แหล่งน้ำที่จับปลา (`catchByWaterSource`)
- **`count` = จำนวน record (ครั้ง)** ([charts/route.js:111-112](../src/app/api/fishing-records/charts/route.js#L111-L112))
- แหล่งชื่อ: `waterSource || location.waterSource || 'ไม่ระบุ'`

### 3.5 ปลาหายาก IUCN ที่จับได้น้อยที่สุด (`rareFishByYear`)
- อ่าน `fish_species` เพื่อ map ชื่อ → `iucn_status` + `local_name` ([charts/route.js:37-52](../src/app/api/fishing-records/charts/route.js#L37-L52))
- เกณฑ์หายาก = IUCN ∈ **{CR, EN, VU, NT}** ([charts/route.js:55, 148-151](../src/app/api/fishing-records/charts/route.js#L148-L151))
- เอา **10 ชนิดที่ count น้อยที่สุด** (เรียงน้อย→มาก) ([charts/route.js:152-153](../src/app/api/fishing-records/charts/route.js#L152-L153))
- แกน X = ปี พ.ศ. (`yearData[beYear] += cnt`) · Tooltip โชว์ `[สถานะ IUCN]` + ชื่อท้องถิ่น
- คำอธิบาย [describeRareFish()](../src/lib/fishing-analytics.js#L129): บอกชนิดที่มีจำนวนรวมน้อยที่สุด

---

## 4. สรุปตารางตรวจสอบย้อนได้

| องค์ประกอบ | หน่วยนับ | กรองชนิด? | ไฟล์คำนวณ |
|---|---|---|---|
| การจับปลาทั้งหมด | record (ครั้ง) | ไม่ | stats/route.js:63 |
| น้ำหนักรวม | กก. (Σ fishList) | **ไม่** (รวมกุ้ง) | fish-value.js:46 |
| มูลค่ารวม | บาท (price×weight) | ไม่ | fish-value.js:24 |
| เฉลี่ยต่อครั้ง | กก./ครั้ง | — | page.js:213 |
| แนวโน้มรายเดือน | ครั้ง/กก./บาท | ไม่ | charts/route.js:70 |
| กระจายชนิดปลา | **ตัว** | **ใช่** (ตัดกุ้ง) | charts/route.js:84 |
| วิธีการจับปลา | **ครั้ง** | — | charts/route.js:107 |
| แหล่งน้ำ | **ครั้ง** | — | charts/route.js:111 |
| ปลาหายาก IUCN | ตัว/ปี | เฉพาะ CR/EN/VU/NT | charts/route.js:145 |

**ทุกตัวเลข ← `fishingRecords.fishList[]` (คำนวณสด) + กรอง primary dataset (พ.ศ.2569) + ช่วงวันที่ Asia/Bangkok**

---

## 5. ข้อสังเกต 6 ข้อ — สถานะหลังปรับปรุง (snapshot 2026-09-22)

ข้อ 1–4 และ 6 ไม่เคยเป็นบั๊กตัวเลข แต่เป็นเรื่องการสื่อสารให้ผู้ใช้เข้าใจถูก — ปรับปรุงด้วยการ **เพิ่มคำอธิบาย** ส่วนข้อ 5 เป็นบั๊กคุณภาพข้อมูลจริง — **แก้โค้ดแล้ว**

| ข้อ | เดิม | ที่ปรับปรุง |
|---|---|---|
| 1 | น้ำหนักรวมรวมกุ้ง แต่กราฟชนิดปลาไม่รวม (สับสนได้) | ✅ subtitle การ์ดน้ำหนักรวม = "รวมทุกชนิด รวมกุ้ง" ([page.js](../src/app/(dashboard)/fishing/analytics/page.js)) + คำอธิบายใต้กราฟชนิดปลาระบุว่านับตัว/ไม่รวมกุ้ง จึงไม่เท่ากับการ์ด |
| 2 | หน่วยต่างกัน (ตัว vs ครั้ง) ไม่บอกผู้ใช้ | ✅ คำอธิบายใต้กราฟวิธีจับ/แหล่งน้ำ = "1 บันทึก = 1 ครั้ง ไม่ใช่จำนวนตัวปลา" ([fishing-analytics.js](../src/lib/fishing-analytics.js#L105-L127)) |
| 3 | เทรนด์ทั้งปีเป็น null → ป้าย % หายเงียบ ๆ | ✅ เพิ่ม Alert อธิบายว่า "ยังไม่มีข้อมูลปี/เดือนก่อนหน้าให้เปรียบเทียบ" เมื่อ `trends === null` ([page.js](../src/app/(dashboard)/fishing/analytics/page.js)) |
| 4 | กราฟปลาหายากมีแกนปีเดียวโดยไม่อธิบาย | ✅ [describeRareFish()](../src/lib/fishing-analytics.js#L129) ตรวจจำนวนปีจริง ถ้าปีเดียวเติมหมายเหตุ "ช่วงที่เลือกมีข้อมูลปีเดียว แกนปีจึงแสดงปีเดียว" |
| 5 | **map IUCN พลาดเมื่อ `local_name` มีหลายชื่อคั่น comma** | ✅ **แก้บั๊ก**: split `local_name` ด้วย comma ให้แต่ละชื่อพ้อง map เข้า species เดียวกัน ([charts/route.js:47-52](../src/app/api/fishing-records/charts/route.js#L47-L52)) สอดคล้องกับ [caught-species](../src/app/api/fishing-records/caught-species/route.js) และ [fishNameMatch.js](../src/lib/fishNameMatch.js) |
| 6 | stats/charts อ่าน collection คนละ request | ไม่ต้องแก้ — ใช้ตัวกรอง+สูตรชุดเดียวกันจึงสอดคล้องกัน (บันทึกไว้เพื่อความเข้าใจ) |

### รายละเอียดบั๊กข้อ 5 (แก้แล้ว)
- **อาการเดิม:** ถ้า `fish_species` เก็บ `local_name: "สวาย, เผาะ"` โค้ดเดิมนำสตริงทั้งก้อนไปเป็น key เดียว → record ที่ตั้งชื่อว่า `"สวาย"` หรือ `"เผาะ"` จะหาไม่เจอใน `fishSpeciesMap` → ไม่ถูกจัดเป็นปลาหายากแม้ IUCN จะเป็น CR/EN/VU/NT
- **หลังแก้:** split comma แล้ว map ทีละชื่อ (thai_name, common_name_thai, และทุกชื่อใน local_name) → ครอบคลุมชื่อพ้องครบ
- **ทดสอบ:** ครอบคลุมข้อ 1/2/4 ใน [fishing-analytics.test.js](../src/lib/fishing-analytics.test.js) (ผ่าน 8/8); ข้อ 5 เป็น logic ใน route handler (ตรวจด้วยการอ่านโค้ดให้ตรงกับ pattern ที่พิสูจน์แล้วใน caught-species/fishNameMatch)

### ✅ ส่วนที่ยืนยันว่าถูกต้อง (ไม่เปลี่ยน)
- ขอบวันที่ทั้งหมดใช้ Bangkok + ขอบบน exclusive (มี test ยืนยันที่ month boundary และข้ามปี)
- `computeFishListTotals` = สูตรเดียวกับหน้า dashboard และตอน POST/PATCH record → ตัวเลขข้ามหน้าไม่ขัดกัน
- เทรนด์กัน div-by-zero และซ่อนเมื่อไม่มีฐานเปรียบเทียบ (ตอนนี้มี Alert อธิบายเพิ่ม)
- คำอธิบายใต้กราฟ generate จากข้อมูลจริงที่แสดง (ไม่ hardcode) และระบุขอบเขต % ตามจริง
