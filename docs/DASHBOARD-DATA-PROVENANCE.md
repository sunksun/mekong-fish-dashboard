# ที่มาและวิธีคำนวณข้อมูลทั้งหมดบนหน้า Dashboard

> เอกสารนี้บันทึกว่า **ข้อมูลทุกตัวเลข/ทุกกราฟ** บนหน้า `/dashboard` ดึงมาจากไหน
> และคำนวณอย่างไร แบบตรวจสอบย้อนได้ (traceable) ทีละส่วน
>
> ไฟล์หน้าเพจ: [src/app/(dashboard)/dashboard/page.js](../src/app/(dashboard)/dashboard/page.js)
> อัปเดตล่าสุดเทียบกับโค้ด: snapshot 2026-09-22

---

## 0. หลักการรวม (อ่านก่อน)

ทุกตัวเลขบนหน้านี้มีที่มาเพียง **2 collection ใน Firestore** เท่านั้น:

| แหล่งข้อมูล | ใช้ทำอะไร |
|---|---|
| `fishingRecords` (ทั้ง collection) | ทุก KPI, ทุกกราฟ (ยกเว้นจำนวนผู้ใช้) |
| `users` (ทั้ง collection) | นับจำนวนผู้ใช้อย่างเดียว (ปัจจุบันไม่ได้แสดงเป็นการ์ดหลักแล้ว) |

**หลักการสำคัญ 3 ข้อ:**

1. **`fishList[]` คือ source of truth เดียว** — ตัวเลข `totalWeight`/`totalValue` ที่เคยถูกเก็บไว้ระดับ record **ไม่ถูกเชื่อถือ** เพราะอาจเป็นข้อมูลเก่า/คลาดเคลื่อน หน้า dashboard คำนวณใหม่จาก `fishList[]` ทุกครั้งผ่าน [computeFishListTotals()](../src/lib/fish-value.js#L46)
   ([dashboard/page.js:150-153](../src/app/(dashboard)/dashboard/page.js#L150-L153))

2. **กรองด้วยชุดข้อมูลหลัก (primary study dataset)** — นับเฉพาะ record ที่อยู่ในปีการศึกษา พ.ศ. 2569 (ค.ศ. 2026, `2026-01-01` ถึงก่อน `2027-01-01`, เขต Asia/Bangkok) ผ่าน [recordMatchesResearchDataset()](../src/lib/research-period.js#L42)
   ([dashboard/page.js:147](../src/app/(dashboard)/dashboard/page.js#L147))

3. **ทุกการ์ดใช้ชุด record ชุดเดียวกัน** — ไม่มีการ์ดใดกรอง `verified` เฉพาะใบตัวเอง (เพื่อไม่ให้ตัวเลขบนหน้าเดียวกันมาจากคนละเกณฑ์) การ์ด "คิวตรวจสอบ" คือตัวเดียวที่แยกดู verified/unverified

**การอ่านข้อมูลเกิดเพียงครั้งเดียว** — หน้าเพจอ่าน `fishingRecords` ทั้ง collection รอบเดียว (`getDocs`) แล้ว aggregate ทั้งหมดใน memory ([dashboard/page.js:134-137](../src/app/(dashboard)/dashboard/page.js#L134-L137))
ส่วนกราฟราคา (2 กราฟล่าง) เรียกผ่าน API `/api/fish-prices` ซึ่งอ่านจาก cache ร่วม 15 นาที ([fishing-records-cache.js](../src/lib/fishing-records-cache.js))

---

## 1. ฟิลด์ดิบใน Firestore ที่ใช้

โครงสร้าง 1 document ของ `fishingRecords` (ที่หน้านี้อ่าน):

```
fishingRecords/{id}
├── catchDate | date | timestamp   ← วันที่จับ (fallback ตามลำดับนี้; รองรับ Firestore Timestamp / ISO string / Date)
├── verified: boolean              ← ตรวจสอบแล้วหรือยัง (true = verified; ขาด/false = รอตรวจ)
├── studyDataset: 'primary'|'historical'  ← ถ้าไม่มี ระบบจัดกลุ่มจากวันที่ให้อัตโนมัติ
├── userId | fisherInfo.id         ← ตัวระบุชาวประมง (ใช้ fisherInfo.id ก่อน แล้วค่อย userId)
├── fisherInfo.name | fisherName   ← ชื่อชาวประมง (ใช้ในโหมด above ของ fish-prices)
└── fishList: [                    ← ★ SOURCE OF TRUTH ★
      { name | commonName,         ← ชื่อชนิด (ใช้ name ก่อน แล้ว commonName)
        weight,                    ← น้ำหนักรวมของชนิดนั้นในรายการ (กก.) — string/number
        price,                     ← ราคา บาท/กก. (ไม่ใช่ต่อตัว) — string/number
        count | quantity,          ← จำนวนตัว (count มือถือ / quantity เว็บ)
        localName, photo }
    ]
```

**หมายเหตุการ parse (สำคัญต่อความถูกต้อง):**
- `weight`, `price` เก็บเป็น string ได้ → ใช้ `parseFloat`; ค่าที่ parse ไม่ได้/ติดลบ ถือเป็น 0
- `count`/`quantity` ผ่าน [getFishCount()](../src/lib/firestore-helpers.js#L49): ใช้ `count ?? quantity ?? 1` (ถ้าไม่กรอกเลย ถือว่า 1 ตัว)
- `price` มีค่าเข้าเงื่อนไข "ราคา" ก็ต่อเมื่อ `> 0` และ finite เท่านั้น

---

## 2. การ์ด KPI แถวบน (4 ใบ)

โค้ด aggregation: [dashboard/page.js:139-231](../src/app/(dashboard)/dashboard/page.js#L139-L231)

### 2.1 การจับปลาทั้งหมด (ครั้ง) — `totalCatch`
- **สูตร:** จำนวน document ในชุดข้อมูลหลัก = `primaryRecordDocs.length`
  ([page.js:205](../src/app/(dashboard)/dashboard/page.js#L205))
- **ที่มา:** นับ 1 ต่อ 1 record (1 ครั้งการจับ) หลังกรอง primary dataset แล้ว
- **หมายเหตุ:** เป็นจำนวน "ครั้ง/รายการ" ไม่ใช่จำนวนตัวปลา

### 2.2 น้ำหนักรวม (กก.) — `totalWeight`
- **สูตร:** `Σ over records ( Σ over fishList ( parseFloat(weight) || 0 ) )`
  ([page.js:152-153](../src/app/(dashboard)/dashboard/page.js#L152-L153) → [computeFishListTotals](../src/lib/fish-value.js#L46-L55))
- น้ำหนักบวก**ทุกชนิดแบบไม่กรอง** (รวมกุ้ง, รวมชื่อ placeholder) — ตรงกับตอน POST สร้าง record
- แสดงผลปัดทศนิยม 1 ตำแหน่ง (`toFixed(1)`) ([page.js:224](../src/app/(dashboard)/dashboard/page.js#L224))

### 2.3 คิวตรวจสอบข้อมูล — `verificationStats.pending`
- **สูตร:** นับ record ที่ `verified !== true` ในชุดข้อมูลหลัก
  ([page.js:157](../src/app/(dashboard)/dashboard/page.js#L157), [page.js:231](../src/app/(dashboard)/dashboard/page.js#L231))
- ใช้ [isVerified()](../src/lib/firestore-helpers.js#L109): record ที่ไม่มี field `verified` ถือว่า **ยังไม่ verify**

### 2.4 เฉลี่ยต่อชาวประมงที่มีบันทึก (กก.) — `avgPerFisher`
- **สูตร:** `totalWeight ÷ จำนวนชาวประมงไม่ซ้ำที่มีบันทึก`
  ([page.js:208-209](../src/app/(dashboard)/dashboard/page.js#L208-L209))
- **ตัวหาร** = จำนวน `fisherInfo.id || userId` ที่ไม่ซ้ำ (`activeFisherIds.size`) — **ไม่ใช่** จำนวน users ทั้งหมด (จึงไม่รวม admin/researcher ที่ไม่เคยบันทึก)
- ถ้าไม่มีชาวประมงเลย → 0 (กัน div-by-zero)

---

## 3. การ์ด "มูลค่าการจับปลา" (2 ใบ)

### 3.1 มูลค่ารวมทั้งหมด — `totalValue`
- **สูตร:** `Σ over records ( Σ over fishList ( fishItemValue(price, weight) ) )`
  ([page.js:152-153](../src/app/(dashboard)/dashboard/page.js#L152-L153) → [computeFishListTotals](../src/lib/fish-value.js#L46-L55))
- [fishItemValue()](../src/lib/fish-value.js#L24-L31): `price × weight` **เฉพาะเมื่อทั้งคู่ finite และ > 0** มิฉะนั้น = 0
  - ⇒ ปลาที่กินเอง/ไม่ได้ขาย (price ว่างหรือ 0) จะ **ไม่ถูกนับมูลค่า** (แต่ยังนับน้ำหนักใน 2.2)
  - `price` คือ **บาท/กก.** จึงคูณด้วย `weight` ไม่ใช่ `count` (นี่คือจุดที่เคยคำนวณผิดในอดีต)
- แสดงเป็นจำนวนเต็ม (`Math.round`) หน่วยบาท ([page.js:225](../src/app/(dashboard)/dashboard/page.js#L225))

### 3.2 รายได้เฉลี่ยต่อชาวประมง — `avgIncomePerFisherPreviousMonth`
- **ขอบเขต:** เฉพาะ **เดือนก่อนหน้าเดือนปัจจุบัน** (Asia/Bangkok) เท่านั้น ไม่สะสม ไม่รวมเดือนปัจจุบัน
  ([computeAvgIncomePerFisherForPreviousMonth](../src/lib/avg-income-per-fisher.js#L93-L126))
- **สูตร:** `Σ รายได้ของ record ในเดือนก่อนหน้า ÷ จำนวนชาวประมงไม่ซ้ำในเดือนนั้น`
  - รายได้ต่อ record = `Σ fishItemValue(price, weight)` ของ `fishList`
  - ชาวประมง = `fisherInfo.id || userId`; record ที่ระบุตัวไม่ได้ → **ตัดออกทั้งตัวเศษและตัวหาร**
- **เกณฑ์ verified:** หน้า dashboard ส่ง `verifiedOnly: false` ([page.js:216-217](../src/app/(dashboard)/dashboard/page.js#L216-L217)) → นับชุดเดียวกับการ์ดอื่นทุกใบ (ค่า default ของฟังก์ชันคือ `true` แต่หน้านี้ override)
- ป้ายกำกับเดือน (พ.ศ.) มาจาก [formatThaiYearMonthFull()](../src/lib/avg-income-per-fisher.js#L51)
- คำอธิบายใต้การ์ด: "ราคาขาย × น้ำหนัก ÷ จำนวนชาวประมงที่มีบันทึกในเดือนนั้น" ([page.js:409](../src/app/(dashboard)/dashboard/page.js#L409))

---

## 4. กราฟ "ชนิดปลาที่จับได้มากที่สุด" (Top 8)

- **source:** `speciesAgg` สร้างตอน loop record เดียวกัน ([page.js:163-182](../src/app/(dashboard)/dashboard/page.js#L163-L182))
- **สูตรต่อชนิด:** `Σ getFishCount(fish)` (จำนวน**ตัว**) จัดกลุ่มตามชื่อชนิด
- **การกรอง:** ตัดชื่อที่เป็นกุ้ง/placeholder ออกด้วย [isExcludedOrPlaceholder()](../src/lib/firestore-helpers.js#L131)
  - ตัดออก: `กุ้งจ่ม`, `กุ้งฝอย`, `กุ้งก้ามกราม`, `กุ้งขาว`, `ไม่ทราบชื่อปลา`, `ไม่ทราบ`, `ไม่ระบุ`, ชื่อว่าง
- **จัดอันดับ:** เรียงจากมากไปน้อย เอา 8 อันดับแรก ([page.js:234-237](../src/app/(dashboard)/dashboard/page.js#L234-L237))
- **หน่วยแกน:** จำนวน**ตัว** (ไม่ใช่ น้ำหนักหรือมูลค่า)

---

## 5. กราฟ "ราคาปลาเฉลี่ย — 10 ชนิดราคาสูงสุด"

- **แหล่ง:** `GET /api/fish-prices?month=YYYY-MM&fishOnly=1` ([page.js:286](../src/app/(dashboard)/dashboard/page.js#L286)) → เอา 10 ตัวแรก
- **ฝั่ง API:** [fish-prices/route.js:175-248](../src/app/api/fish-prices/route.js#L175-L248)
  - กรอง primary dataset + กรองตามเดือนที่เลือก (เขต Asia/Bangkok)
  - `fishOnly=1` → ตัดกุ้ง/placeholder ออก
  - จัดกลุ่มตามชื่อชนิด เก็บเฉพาะราคาที่ `> 0`
- **avgPrice ต่อชนิด:** ค่าเฉลี่ยเลขคณิตของราคาที่บันทึก **แบบไม่ถ่วงน้ำหนักด้วยปริมาณ**
  = `Σ price ÷ priceSampleCount` ([route.js:224](../src/app/api/fish-prices/route.js#L224))
- **`priceSampleCount`** = จำนวนรายการที่มีราคา (ตัวหารของ avg) ([route.js:241](../src/app/api/fish-prices/route.js#L241))
- **จัดอันดับ:** เรียงตาม **ราคาเฉลี่ยสูงสุด** (ไม่ใช่ปริมาณ) เอา 10 อันดับ ([route.js:246](../src/app/api/fish-prices/route.js#L246), [page.js:288](../src/app/(dashboard)/dashboard/page.js#L288))
- Tooltip แสดงช่วง min–max และจำนวนรายการด้วย ([page.js:499-509](../src/app/(dashboard)/dashboard/page.js#L499-L509))

---

## 6. กราฟ "การจับกุ้งจ่มรายเดือน" (ย้อนหลัง 12 เดือน)

- **source:** `shrimpByMonth` สร้างระหว่าง loop record ([page.js:171-176](../src/app/(dashboard)/dashboard/page.js#L171-L176))
- **เงื่อนไข:** เฉพาะ `fishList` ที่ชื่อ = `'กุ้งจ่ม'` และ record มีวันที่
- **จัดกลุ่ม:** ตามเดือน key `bangkokYearMonth(recDate)` (Asia/Bangkok) — สำคัญเพื่อไม่ให้เดือนเลื่อนข้าม timezone
- **ต่อเดือนเก็บ:** `count` = Σ จำนวนตัว, `weight` = Σ น้ำหนัก (ปัดทศนิยม 1 ตำแหน่ง)
- **แกนแสดง:** น้ำหนัก (กก.) 12 เดือนล่าสุด (ปัจจุบัน−11 → ปัจจุบัน) ([page.js:189-203](../src/app/(dashboard)/dashboard/page.js#L189-L203))
- **`countIncomplete`:** ถ้ามี fishList กุ้งบางรายการไม่กรอกจำนวนตัว → tooltip เตือน "ข้อมูลจำนวนตัวไม่ครบ" ([page.js:176](../src/app/(dashboard)/dashboard/page.js#L176))

---

## 7. กราฟ "ราคาปลารายเดือน" (ค้นหาชนิด, ย้อนหลัง 6 เดือน)

- **แหล่ง:** `GET /api/fish-prices?series=6&name=<ชื่อปลา>` ([page.js:262](../src/app/(dashboard)/dashboard/page.js#L262))
- **ฝั่ง API (โหมด series):** [fish-prices/route.js:104-135](../src/app/api/fish-prices/route.js#L104-L135)
  - สร้าง key 6 เดือนล่าสุด (รวมเดือนปัจจุบัน) ด้วย `bangkokYearMonth`
  - เก็บเฉพาะราคา `> 0` ของชนิดที่ตรงชื่อ ในแต่ละเดือน
  - **avgPrice ต่อเดือน:** `Σ price ÷ sampleCount` (ไม่ถ่วงน้ำหนัก); เดือนที่ไม่มีข้อมูล → `null` (เส้นขาด ไม่ลากต่อ)
- **รายชื่อปลาในช่องค้นหา:** มาจาก `fishNameSet` ที่เก็บระหว่าง loop record หน้าเดียวกัน (ไม่ query เพิ่ม) ([page.js:180, 184](../src/app/(dashboard)/dashboard/page.js#L184))
- ชนิดเริ่มต้นที่เลือก: `'ตะกาก'` ([page.js:114](../src/app/(dashboard)/dashboard/page.js#L114))

---

## 8. เขตเวลา (Timezone) — จุดที่เคยพลาดบ่อย

ทุกการจัดกลุ่มตามวัน/เดือน ใช้ **Asia/Bangkok (UTC+7)** ผ่าน `Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' })`:
- [bangkokYearMonth()](../src/lib/avg-income-per-fisher.js#L17) — สำหรับ key รายเดือน
- [bangkokResearchDayKey()](../src/lib/research-period.js#L21) — สำหรับกรอง primary dataset รายวัน

⇒ ผู้ใช้ที่เบราว์เซอร์อยู่คนละ timezone ยังเห็นเดือน/วันตรงกัน ไม่เลื่อน

---

## 9. การจัดการ error

- ถ้า `getDocs` ล้มเหลว → `setError` แสดงข้อความ (ไม่กลืน error เป็น 0 เงียบ ๆ) ([page.js:240-247](../src/app/(dashboard)/dashboard/page.js#L240-L247))
  - `permission-denied` → เตือนเรื่องสิทธิ์/Firestore Rules
  - `unavailable` → เตือนเรื่องการเชื่อมต่อ
- กราฟราคา (API) ถ้า fetch ล้มเหลว → แสดงข้อมูลว่าง ไม่ทำทั้งหน้าพัง ([page.js:273, 290](../src/app/(dashboard)/dashboard/page.js#L273))

---

## 10. สรุปตารางตรวจสอบย้อนได้ (audit table)

| องค์ประกอบบนหน้า | ตัวแปร | สูตร | ไฟล์คำนวณ |
|---|---|---|---|
| การจับปลาทั้งหมด (ครั้ง) | `totalCatch` | นับ record (primary) | page.js:205 |
| น้ำหนักรวม (กก.) | `totalWeight` | Σ Σ parseFloat(weight) | fish-value.js:46 |
| คิวตรวจสอบ | `pending` | นับ verified≠true | page.js:157 |
| เฉลี่ยต่อชาวประมง (กก.) | `avgPerFisher` | totalWeight ÷ #fisher | page.js:208 |
| มูลค่ารวม (บาท) | `totalValue` | Σ Σ price×weight (>0) | fish-value.js:24 |
| รายได้เฉลี่ย/ชาวประมง | `avgIncome…` | มูลค่าเดือนก่อน ÷ #fisher เดือนนั้น | avg-income-per-fisher.js:93 |
| Top 8 ชนิดปลา | `topSpecies` | Σ count จัดกลุ่มชื่อ, ตัดกุ้ง/placeholder | page.js:234 |
| ราคาเฉลี่ย 10 สูงสุด | `fishPrices` | avg(price>0) ต่อชนิด/เดือน | fish-prices/route.js:224 |
| กุ้งจ่มรายเดือน | `shrimpMonthly` | Σ weight/count ต่อเดือน (BKK) | page.js:171 |
| ราคารายเดือน (6ด.) | `fishTrendData` | avg(price>0) ต่อเดือน (series) | fish-prices/route.js:129 |

**ทุกตัวเลข ← `fishingRecords.fishList[]` (คำนวณสด) + กรอง primary study dataset + เขต Asia/Bangkok**
