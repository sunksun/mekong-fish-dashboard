# ที่มาและวิธีคำนวณข้อมูลทั้งหมดบนหน้า ราคาปลา (`/fish-prices`)

> เอกสารนี้บันทึกว่า **ทุกตัวเลข/ทุกคอลัมน์** บนหน้า `/fish-prices` ดึงมาจากไหน
> และคำนวณอย่างไร แบบตรวจสอบย้อนได้ พร้อม **ข้อสังเกตเรื่องความถูกต้อง** ท้ายเอกสาร
>
> ไฟล์หน้าเพจ: [src/app/(dashboard)/fish-prices/page.js](../src/app/(dashboard)/fish-prices/page.js)
> API: [src/app/api/fish-prices/route.js](../src/app/api/fish-prices/route.js)
> อัปเดตล่าสุดเทียบกับโค้ด: snapshot 2026-09-22

---

## 0. หลักการรวม (อ่านก่อน)

หน้านี้มี **2 ส่วน** ซึ่งเรียก API ตัวเดียวกัน (`/api/fish-prices`) แต่คนละโหมด:

| ส่วนบนหน้า | เรียก | โหมด API |
|---|---|---|
| ตาราง "ราคาปลา (Top 30)" | `GET /api/fish-prices` (ไม่มี param) | โหมดรวมราคาเริ่มต้น → คืน top 30 เรียงตามราคาเฉลี่ย |
| กล่อง "ตรวจรายการที่ราคาสูงกว่าที่กำหนด" | `GET /api/fish-prices?above=<เพดาน>` | โหมด above → คืนราย fishList item ที่ราคา/กก. > เพดาน |

**แหล่งข้อมูล Firestore:**
- `fishingRecords` (ทั้ง collection) — ผ่าน cache ร่วม [getCachedFishingRecordsDocs()](../src/lib/fishing-records-cache.js) (TTL 15 นาที)
- `featuredFishPhotos` — รูปเด่นที่ admin เลือก ผ่าน [getCachedFeaturedFishPhotos()](../src/lib/featured-fish-photos-cache.js)

**หลักการสำคัญ:**
1. **กรอง primary study dataset เสมอ** — ทุกโหมดวิ่งบน `primaryDocs` = record ปีการศึกษา พ.ศ. 2569 (ค.ศ. 2026) ผ่าน [recordMatchesResearchDataset()](../src/lib/research-period.js#L42) ([route.js:63](../src/app/api/fish-prices/route.js#L63))
2. **`price` = บาท/กก.** (ไม่ใช่ต่อตัว); นับเป็น "ราคา" เฉพาะเมื่อ `> 0` และ finite
3. **ราคาเฉลี่ยเป็นค่าเฉลี่ยเลขคณิตแบบไม่ถ่วงน้ำหนัก** (ตัวหาร = จำนวนรายการที่มีราคา)
4. **โหมด above ใช้ข้อมูลสด** (`fresh: true` ข้าม cache) เพราะเป็นเครื่องมือ admin ต้องเห็นผลหลังแก้ทันที ([route.js:44-47](../src/app/api/fish-prices/route.js#L44-L47))

---

## 1. ตาราง "ราคาปลา (Top 30)" — โหมดรวมราคาเริ่มต้น

โค้ด aggregation: [route.js:176-248](../src/app/api/fish-prices/route.js#L176-L248)

### 1.1 การจัดกลุ่ม
- วน `primaryDocs` → ทุก `fishList` item จัดกลุ่มตามชื่อชนิด (`name || commonName || 'ไม่ระบุ'`, trim)
- **หมายเหตุ:** หน้านี้เรียกแบบ **ไม่มี `fishOnly`** ⇒ **รวมกุ้งและ "ไม่ระบุ"** เข้ามาด้วย (ดูข้อสังเกต #1)
- ต่อชนิดสะสม: `prices[]` (เฉพาะ price>0), `totalWeight`, `totalCount`, `recordCount`

### 1.2 สูตรแต่ละคอลัมน์

| คอลัมน์บนตาราง | ฟิลด์ API | สูตร | บรรทัด |
|---|---|---|---|
| ราคาเฉลี่ย (บาท/กก.) | `avgPrice` | `Σ price ÷ priceSampleCount` (ไม่ถ่วงน้ำหนัก) | [route.js:224](../src/app/api/fish-prices/route.js#L224) |
| ราคาต่ำสุด | `minPrice` | `min(prices)` | [route.js:226](../src/app/api/fish-prices/route.js#L226) |
| ราคาสูงสุด | `maxPrice` | `max(prices)` | [route.js:227](../src/app/api/fish-prices/route.js#L227) |
| น้ำหนักรวมเฉลี่ย (กก.) | `totalWeight`, `recordCount` | `round(totalWeight ÷ max(recordCount,1))` **คำนวณฝั่ง client** | [page.js:323-324](../src/app/(dashboard)/fish-prices/page.js#L323-L324) |
| จำนวนบันทึก | `recordCount` | นับ **fishList item** ของชนิดนั้น (+1 ต่อ item) | [route.js:215](../src/app/api/fish-prices/route.js#L215) |

- **การคัดออก:** ชนิดที่ไม่มีราคาเลย (`prices.length === 0`) จะถูกตัดทิ้ง ([route.js:222](../src/app/api/fish-prices/route.js#L222))
- **จัดอันดับ:** เรียง `avgPrice` มาก→น้อย เอา 30 อันดับแรก ([route.js:246-248](../src/app/api/fish-prices/route.js#L246-L248))
- **รูปภาพ:** featured photo (admin เลือก, exact match ชื่อ) มาก่อน → ไม่มีค่อย fallback รูปแรกที่เจอใน fishList ([route.js:229, 233](../src/app/api/fish-prices/route.js#L233))
- อันดับ 1-3 ไฮไลต์สี ทอง/เงิน/ทองแดง ([page.js:42-46](../src/app/(dashboard)/fish-prices/page.js#L42-L46))

---

## 2. กล่อง "ตรวจรายการที่ราคาสูงกว่าที่กำหนด" — โหมด above

โค้ด: [route.js:65-102](../src/app/api/fish-prices/route.js#L65-L102) · หน้า: [page.js:63-83, 153-227](../src/app/(dashboard)/fish-prices/page.js#L63-L83)

- **จุดประสงค์:** เครื่องมือ admin ไล่หาราคาที่กรอกผิด (เพดานจริงในพื้นที่ ≤ 500 บาท/กก. — `DEFAULT_PRICE_CEILING`)
- **เกณฑ์:** คืนทุก fishList item ที่ `price > เพดาน` ([route.js:81](../src/app/api/fish-prices/route.js#L81))
- **แต่ละแถวมี:**
  - `recordId` + `index` (ตำแหน่งใน fishList) → ใช้ลิงก์ไปแก้บันทึก `/fishing/records?edit=<recordId>` ([page.js:211](../src/app/(dashboard)/fish-prices/page.js#L211))
  - `date` (Bangkok day key), `fisherName`, `verified`
  - `price`, `weight`, `count`, `value = round(price × weight, 2)` ([route.js:95](../src/app/api/fish-prices/route.js#L95))
  - **`speciesMedianPrice`** = มัธยฐานราคาของชนิดนั้นจากรายการที่ราคา **≤ เพดาน** ([route.js:66-74](../src/app/api/fish-prices/route.js#L66-L74)) — ให้ผู้แก้เห็นว่าราคาปกติควรเป็นเท่าไร
- เรียงตาม `price` มาก→น้อย ([route.js:100](../src/app/api/fish-prices/route.js#L100))
- สรุปด้านบน: จำนวนรายการ + `Σ value` (คำนวณฝั่ง client [page.js:162](../src/app/(dashboard)/fish-prices/page.js#L162))
- **validation:** เพดานต้องเป็นตัวเลข ≥ 0 ทั้งฝั่ง client ([page.js:64-68](../src/app/(dashboard)/fish-prices/page.js#L64-L68)) และ server ([route.js:31-33](../src/app/api/fish-prices/route.js#L31-L33))

---

## 3. สรุปตารางตรวจสอบย้อนได้

| องค์ประกอบ | หน่วย | ที่มา/สูตร | ไฟล์ |
|---|---|---|---|
| ราคาเฉลี่ย | บาท/กก. | mean(price>0) ไม่ถ่วงน้ำหนัก | route.js:224 |
| ราคาต่ำสุด/สูงสุด | บาท/กก. | min/max(prices) | route.js:226-227 |
| น้ำหนักรวมเฉลี่ย | กก. | totalWeight ÷ recordCount | page.js:324 |
| จำนวนบันทึก | จำนวน fishList item | +1 ต่อ item | route.js:215 |
| (above) ราคา | บาท/กก. | ค่าดิบจาก fishList | route.js:83 |
| (above) มูลค่า | บาท | price × weight | route.js:95 |
| (above) ราคาปกติ | บาท/กก. | median(price ≤ เพดาน) ต่อชนิด | route.js:66-74 |

**ทุกตัวเลข ← `fishingRecords.fishList[]` + กรอง primary dataset (พ.ศ.2569) + เขต Asia/Bangkok**

---

## 4. ข้อสังเกต — สถานะหลังปรับปรุง (snapshot 2026-09-22)

| ข้อ | เดิม | ที่ปรับปรุง |
|---|---|---|
| 1 | ตาราง Top 30 รวมกุ้ง/"ไม่ระบุ" ทั้งที่หัวข้อว่า "ชนิดปลา" | ✅ **แก้แล้ว**: fetch ส่ง `fishOnly=1` → ตัดกุ้ง/placeholder ออก ตรงกับหัวข้อและสอดคล้องกับ dashboard ([page.js:88](../src/app/(dashboard)/fish-prices/page.js#L88)) |
| 2 | `recordCount` นับ fishList item ไม่ใช่ record; label กำกวม | ✅ **แก้แล้ว**: API นับ **record ไม่ซ้ำ** ด้วย `recordIds` Set ([route.js:200, 215, 241](../src/app/api/fish-prices/route.js#L241)) + เปลี่ยน label คอลัมน์น้ำหนักเป็น "น้ำหนักเฉลี่ยต่อบันทึก (กก.)" ([page.js](../src/app/(dashboard)/fish-prices/page.js)) |

### รายละเอียดข้อ 2 (แก้แล้ว)
- **เดิม:** `entry.recordCount += 1` ต่อ fishList item → record เดียวที่มีชนิดนั้นซ้ำ 2 แถวถูกนับเป็น 2; "น้ำหนักรวมเฉลี่ย" = น้ำหนักต่อ item ไม่ใช่ต่อบันทึก
- **หลังแก้:** `entry.recordIds.add(docSnapshot.id)` แล้วคืน `recordCount = recordIds.size` → เป็นจำนวน **record ไม่ซ้ำ** จริง ⇒ "น้ำหนักเฉลี่ยต่อบันทึก" = `totalWeight ÷ จำนวนบันทึก` ถูกต้องตามชื่อ
- **ผู้ใช้ field `recordCount` มีเพียงหน้า fish-prices เท่านั้น** (ตรวจแล้ว — dashboard ใช้ `series`/`month` mode ไม่แตะ `recordCount`) จึงไม่กระทบที่อื่น

### ✅ ส่วนที่ยืนยันว่าถูกต้อง
- ราคาเฉลี่ย/min/max ปลอดภัยจาก NaN และ empty (คัดชนิดไม่มีราคาออกก่อน)
- `value = price × weight` (price เป็นบาท/กก.) ถูกต้องตามนิยามทั้งระบบ
- โหมด above ใช้ข้อมูลสด (ไม่ติด cache) เหมาะกับงานตรวจแก้ของ admin
- median ราคาปกติคิดจากรายการที่ **ราคาไม่เกินเพดาน** จึงไม่ถูกค่าผิดปกติดึงเบี้ยว
- validation เพดานทั้ง client + server กันค่าติดลบ/ไม่ใช่ตัวเลข
- กรอง primary dataset + Bangkok day key สอดคล้องกับ dashboard/analytics