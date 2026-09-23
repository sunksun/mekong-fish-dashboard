# ที่มาและโครงสร้างข้อมูลหน้า จุดจับปลา (`/maps/fishing`) + การเชื่อมกับแผนที่

> ต่างจากหน้า dashboard/analytics/fish-prices — หน้านี้**ไม่มีข้อมูลที่คำนวณ/derive**
> เป็นหน้า **CRUD จัดการ collection `fishingSpots`** โดยตรง เอกสารนี้จึงบันทึก
> โครงสร้างข้อมูล, เส้นทางการอ่าน/เขียน, กติกาความถูกต้อง และการเชื่อมไปหน้าแผนที่
>
> ไฟล์: [src/app/(dashboard)/maps/fishing/page.js](../src/app/(dashboard)/maps/fishing/page.js)
> อัปเดตล่าสุดเทียบกับโค้ด: snapshot 2026-09-23

---

## 0. ภาพรวม

| ส่วน | ทำอะไร | เส้นทางข้อมูล |
|---|---|---|
| หน้า `/maps/fishing` (หน้านี้) | ตาราง + CRUD จุดจับปลา | **เขียน Firestore ตรง** (client SDK) + **อ่านตรง** (getDocs) |
| หน้า `/maps/fishing/view` | แสดงหมุดบนแผนที่ | อ่านผ่าน **`GET /api/fishing-spots?status=active`** |

**สิทธิ์เข้าถึง:** เฉพาะ **ADMIN / RESEARCHER** ทั้งฝั่ง UI (`canManageSpots`) และ [firestore.rules:91-96](../firestore.rules#L91) (`isAdminOrResearcher()` สำหรับ create/update/delete; read เปิด public)

---

## 1. โครงสร้าง document `fishingSpots/{id}`

```
fishingSpots/{id}
├── spotName: string      ← ชื่อจุดจับปลา (บังคับ)
├── location: string      ← ตำแหน่งที่ตั้ง (ข้อความอิสระ, ไม่บังคับ)
│                            ⚠️ เป็น "string" — คนละความหมายกับ fishingRecords.location (object)
├── description: string   ← คำอธิบาย (ไม่บังคับ)
├── latitude: number      ← ละติจูด (บังคับ; parseFloat ตอนบันทึก)
├── longitude: number     ← ลองติจูด (บังคับ)
├── status: 'active'|'inactive'  ← ใช้งาน/ไม่ใช้งาน (default 'active')
├── createdAt: Timestamp  ← สร้างเป็น new Date() ตอน create
├── createdBy: string     ← email ผู้สร้าง (userProfile.email)
└── updatedAt: Timestamp  ← เพิ่มตอน update เท่านั้น
```

การแปลงตอนอ่าน: [transformFirestoreFishingSpot()](../src/app/(dashboard)/maps/fishing/page.js#L51)

---

## 2. เส้นทางการอ่าน (หน้านี้)

- Query: `collection('fishingSpots')` + `orderBy('createdAt','desc')` + **`limit(200)`** (ลด Firestore reads)
  ([page.js:114-119](../src/app/(dashboard)/maps/fishing/page.js#L119))
- แปลงทุก doc ผ่าน `transformFirestoreFishingSpot` → ตั้ง `fishingSpots` + `filteredSpots`
- **ค้นหา** (client-side): filter จาก `spotName`/`location`/`description` แบบ case-insensitive
  ([page.js:139-152](../src/app/(dashboard)/maps/fishing/page.js#L152))
- `createdAt` แสดงเฉพาะวันที่จริง — ถ้า parse ไม่ได้แสดง `'-'` (เดิม fallback เป็น "วันนี้" ทำให้จุดเก่าดูเหมือนเพิ่งสร้าง)

---

## 3. เส้นทางการเขียน (create / update / delete)

ทั้งหมดเขียน **Firestore ตรงด้วย client SDK** (ไม่ผ่าน API) — กฎ security บังคับ role เอง:

| การกระทำ | ฟังก์ชัน | เขียนอะไร |
|---|---|---|
| สร้าง | [handleCreateSpot](../src/app/(dashboard)/maps/fishing/page.js#L198) | `addDoc` — trim ข้อความ, `parseFloat` พิกัด, `createdAt`, `createdBy` |
| แก้ไข | [handleEditSpot](../src/app/(dashboard)/maps/fishing/page.js#L232) | `updateDoc` — เหมือน create + `updatedAt` (ไม่แตะ createdAt/createdBy) |
| ลบ | [handleDeleteSpot](../src/app/(dashboard)/maps/fishing/page.js#L266) | `deleteDoc` — **ลบถาวร** (ไม่มี soft-delete/ถังขยะ ต่างจาก fishingRecords) |

ทุกการกระทำเรียก `loadFishingSpots()` ใหม่หลังเสร็จ เพื่อ refresh ตาราง

> **หมายเหตุ pattern:** หน้านี้อ่าน/เขียนตรง client SDK แต่หน้า view อ่านผ่าน API
> ([/api/fishing-spots](../src/app/api/fishing-spots/route.js) เหลือแค่ GET; POST เดิมถูกลบไปแล้ว)
> — เป็น inconsistency ที่ทราบอยู่ ไม่ใช่บั๊ก เพราะ security rules คุ้มการเขียนตรงอยู่แล้ว

---

## 4. กติกาความถูกต้องของพิกัด (ปรับปรุงแล้ว)

ย้ายมาไว้ใน helper ร่วม [src/lib/fishing-spot-validation.js](../src/lib/fishing-spot-validation.js) (มี unit test)

| กรณี | ผล |
|---|---|
| เว้นว่าง | "กรุณากรอกค่าละติจูด/ลองติจูด" |
| ไม่ใช่ตัวเลข / นอกช่วงโลก (lat ±90, lng ±180) | เตือนช่วง |
| **เป็น 0 พอดี** | ❌ "ต้องไม่เป็น 0 (จุดจะไม่แสดงบนแผนที่)" |
| **อยู่นอกกรอบแม่น้ำโขง** (lat 14–21, lng 100–106) | ⚠️ เตือน "อยู่นอกพื้นที่แม่น้ำโขง — ตรวจสอบว่าไม่สลับ lat/lng" |

**ทำไมต้องกัน 0,0:** หน้าแผนที่ ([view/page.js:84-86](../src/app/(dashboard)/maps/fishing/view/page.js#L84)) กรอง `spot.latitude && spot.longitude` ทิ้ง — พิกัด 0 เป็น falsy จึง**หายจากแผนที่เงียบ ๆ** เดิม validation ยอมรับ 0,0 (อยู่ในช่วง -90..90) ทำให้บันทึกได้แต่ไม่ขึ้นแผนที่ · กรอบแม่น้ำโขงช่วยจับกรณีสลับ lat/lng หรือพิมพ์ตกหลัก (map center อยู่ อ.เชียงคาน ~17.9°N, 101.65°E)

---

## 5. การเชื่อมไปหน้าแผนที่ (`/maps/fishing/view`)

- ดึงเฉพาะ `status=active` ผ่าน API ([view/page.js:79](../src/app/(dashboard)/maps/fishing/view/page.js#L79))
- กรองซ้ำเอาเฉพาะพิกัดที่ valid (ไม่ falsy, ไม่ NaN) — จุดที่พิกัดผิดจะไม่ขึ้น (ตอนนี้กันตั้งแต่ตอนกรอกแล้ว)
- center แผนที่ = ค่าเฉลี่ยพิกัดหมุดทั้งหมด, ถ้าไม่มี → default อ.เชียงคาน ([view/page.js:51-67](../src/app/(dashboard)/maps/fishing/view/page.js#L51))
- API คืน `stats: { active, inactive, withCoordinates }` ([route.js:50-54](../src/app/api/fishing-spots/route.js#L50))

---

## 6. สรุปการปรับปรุง (snapshot 2026-09-23)

| ข้อ | เดิม | ที่ปรับปรุง |
|---|---|---|
| 1 | พิกัด 0,0 ผ่าน validation แต่หายจากแผนที่ | ✅ helper กัน 0 + เตือนนอกกรอบแม่น้ำโขง ([fishing-spot-validation.js](../src/lib/fishing-spot-validation.js)) + test 7 เคส |
| 4 | ตัวแปร `query` ชนกับ Firestore `query` | ✅ เปลี่ยนเป็น `searchTerm` |
| 5 | `createdAt` เพี้ยน fallback เป็น "วันนี้" | ✅ แสดง `'-'` เมื่อ parse ไม่ได้ |
| 2 | อ่านผ่าน API แต่เขียนตรง client SDK | บันทึกไว้ (ไม่ใช่บั๊ก — rules คุ้มการเขียนอยู่แล้ว) |
| 3 | ใช้ `alert()` แจ้งผล | คงไว้ — เป็น pattern เดียวกับทั้งโปรเจกต์ (fish-prices/records ก็ใช้ alert); เปลี่ยนควรทำทั้งระบบพร้อมกัน |

### ✅ ส่วนที่ยืนยันว่าถูกต้อง (ไม่เปลี่ยน)
- สิทธิ์ UI ตรงกับ firestore.rules (admin/researcher)
- `limit(200)` + orderBy ลด reads
- refresh หลัง CRUD ทุกครั้ง
- validation ช่วงพิกัดโลกเดิมยังอยู่ + เพิ่มกติกาแม่น้ำโขง
