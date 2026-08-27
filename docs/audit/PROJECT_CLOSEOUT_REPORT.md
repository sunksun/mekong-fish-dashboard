# Project Closeout Report — Mekong Fish Dashboard

**วันที่:** 2026-08-27
**ขอบเขต:** ปิดโครงการวิจัย — re-verify `findings.md` (25 ข้อ) + `data-flow.md` §7 (6 ข้อ), เคลียร์ debug code, ยืนยัน deploy, เช็ค config security, ตัดสินใจข้อมูลกำพร้า, smoke test, sync เอกสาร
**อ้างอิง:** `docs/audit/PROJECT_CLOSEOUT_REVIEW_PROMPT.md` (พรอมต์ต้นทาง), `docs/audit/findings.md`, `docs/audit/data-flow.md`

---

## 1. Finding ที่ปิดแล้วในรอบนี้

| # | เรื่อง | Commit |
|---|---|---|
| #14 | `EXCLUDED_SPECIES_IN_REPORTS` ขาด "กุ้งขาว" — เพิ่มแล้ว | `7a066c4` |
| Debug code | ลบ `[auth-diag]` console.warn ชั่วคราวใน `AuthContext.js` + TODO ที่ `firebase.js` | `5ed6943` |
| Debug code | migrate `console.log` → `logger.debug`/`logger.warn` ใน 5 API routes ฝั่ง server (mekong-water-level, rid-water-level, payments, fishing-records/[id], water-levels) | `4cf2c5b` |
| เอกสาร | ลบ ENSO Forecast references ที่เหลือค้างใน README.md/docs/API.md (ฟีเจอร์ถูกลบจริงตั้งแต่ 2026-08-04), แก้คำแนะนำสร้าง admin user ให้ตรงกับ path จริง, เพิ่มขั้นตอน deploy rules ใน DEPLOYMENT.md | `752de50` |
| เอกสาร | re-verify findings.md ทั้ง 25 ข้อ + ปิด data-flow.md §7 ทั้ง 6 ข้อ | `aa9fdac` |
| Deploy | deploy `firestore.rules` + `storage.rules` จริง (ดูหัวข้อ 4) | ไม่มี commit — เป็นการ deploy ไม่ใช่ commit โค้ด |
| Git hygiene | ลบ local branch ที่ merge แล้ว 41 อัน + remote branch ที่ merge แล้ว 4 อัน | ไม่มี commit — เป็นการลบ branch |

**Findings ที่ตรวจแล้วว่า "ปิดไปแล้วจากรอบก่อนหน้า" (ไม่ใช่รอบนี้ แต่ยืนยันซ้ำว่ายังปิดอยู่จริง):**

| # | สรุป | หลักฐานล่าสุด |
|---|---|---|
| #1 | AuthContext ไม่ promote role-less user เป็น ADMIN แล้ว | `AuthContext.js:70-89,158-181` — deny access แทน |
| #4 / #22 | `POST /api/fishing-spots` ถูกลบทั้ง handler | `fishing-spots/route.js` เหลือแค่ `GET`/`OPTIONS` |
| #9 (บางส่วน) | `users.update`/`fishingRecords.update`/`waterQuality.update`/`fish_species.update` ล็อกเป็น `isAdminOrResearcher()` แล้ว (Stage 1, 2026-08-21) | `firestore.rules:63,84,100,110` |
| #10 | API routes ที่เกี่ยวข้องย้ายไป Admin SDK หมด | `payments/route.js`, `fishing-records/[id]/route.js:83,220,294` ใช้ `adminDb` |
| #17 | role constant รวมเป็นชุดเดียวแล้ว | `api-auth.js:5` re-export `USER_ROLES as ROLES` จาก `types/index.js` |
| #21 | `news/generate` ย้ายไป Admin SDK แล้ว | `news/generate/route.js:2,31` ใช้ `adminDb` |
| #23 (บางส่วน) | `fishing-records/[id]` write path ทั้งหมดใช้ Admin SDK | เหมือน #10 |
| #25 | `siteVisitors` rate-limit ยืนยันทำงานจริง | ปิดจากรอบก่อน ไม่มีการเปลี่ยนแปลง |

---

## 2. Known-limitation / Accepted risk (ไม่แก้ตอนนี้ — พร้อมเหตุผลและผลกระทบ)

### Known-limitation (ผูกกับปัจจัยภายนอก หรือรอการตัดสินใจ)

| # | เรื่อง | เหตุผลที่ไม่แก้ตอนนี้ | ผลกระทบถ้าไม่มีคนดูแลต่อ |
|---|---|---|---|
| #9 (read) | `users`/`fishingRecords`/`waterQuality`/`fish_species` **read ยังเปิด `if true`** ทุก collection | mobile app (tracking-fish, คนละ repo) ยังไม่มี Firebase Auth — ปิด read ตอนนี้จะล็อกชาวประมงออกจากแอปภาคสนามทันที มี `firestore.rules.stage2` เตรียมไว้แล้ว รอ mobile ทำ auth ก่อน | ใครก็ query อ่านข้อมูลทั้งหมดได้โดยไม่ต้อง login (รวมพิกัด GPS แม่นยำใน `fishingRecords.actualLat/actualLng`) — เป็นความเสี่ยงความเป็นส่วนตัว ไม่ใช่ privilege escalation |
| #6 / #8 / data-flow #5 | Payment `recordIds` referential integrity — ลบ record ที่จ่ายเงินแล้วได้โดยไม่มี guard, `featuredFishPhotos` ไม่ล้าง URL ที่ชี้ไปรูปที่ถูกลบ | เป็นการตัดสินใจเชิง business logic (บล็อกการลบ vs. cascade ลบ) ตอบจากโค้ดอย่างเดียวไม่ได้ | ถ้ามีการลบ record ที่จ่ายเงินแล้วในอนาคต → payment เอกสารจะ reference recordId ที่หายไป, cancel-payment จะพังถ้าพยายาม update record ที่ไม่มีอยู่แล้ว |
| #7 | Storage orphan: ลบ wisdom/news/fish-species ไม่ลบไฟล์ Storage ตาม (`fishing-records` ทำถูกแล้ว เป็นโมเดลอ้างอิง) | เป็น pattern gap ที่รู้ชัดแล้ว แต่ไม่ใช่ Critical/Security และ**ปัจจุบันมี 0 ไฟล์กำพร้าจริง** (ยังไม่มีใครลบ record ที่มีรูป) — แก้ตอนนี้เสี่ยงเกินความจำเป็นสำหรับรอบปิดโครงการ | หลังจากนี้ทุกครั้งที่ลบ wisdom/news/fish-species ที่มีรูป จะมีไฟล์ค้างใน Storage สะสมไปเรื่อยๆ (กิน quota) |
| #11 / #12 | ไม่มี `revalidatePath`/`revalidateTag` หลัง write ใดๆ — landing page cache นานสุด 15 นาที (900s), water-quality-analysis 5 นาที | เป็น performance/staleness gap ไม่ใช่ correctness bug ข้อมูลจะ sync เองภายในเวลา cache | ผู้ใช้เห็นข้อมูลเก่าได้สูงสุด ~15 นาทีหลัง admin เขียนข้อมูลใหม่ (payment/ข่าว/ภูมิปัญญา/featured photo) |
| #13 | Dual-implementation: payment create/cancel มีทั้ง API (atomic, ปลอดภัยกว่า) และ client-side direct Firestore write (ไม่ atomic) | ต้อง sync logic 2 ที่ด้วยมือทุกครั้งที่แก้ — ความเสี่ยงคือ bug fix ฝั่งเดียวแล้วลืมอีกฝั่ง ไม่ใช่ security hole เดี่ยวๆ | ถ้าใครแก้ atomicity/validation logic ที่ API แต่ลืมแก้ client-side (หรือกลับกัน) — พฤติกรรมจะต่างกันตามช่องทางที่ user ใช้ |
| #15 / data-flow #6 | `totalWeight`/`totalValue`: list API reconcile (stored vs recomputed, threshold >10%/>10kg) แต่ landing/dashboard/charts อ่าน stored ตรงๆ ไม่ reconcile | ไม่มี comment อธิบาย design intent ที่เจอในโค้ด — ต้องถามเจ้าของระบบว่าตั้งใจหรือแค่ยังไม่ได้ port logic ไปทุกหน้า | ตัวเลขสรุปยอดอาจไม่ตรงกันระหว่างหน้า list กับหน้า landing/dashboard ถ้า record มีข้อมูลไม่ตรงกับที่คำนวณจริง (fishList vs stored totalWeight) |
| #18 | ไม่มี write-time validation ว่า `fishList[].name` ตรงกับ `fish_species` catalog — พึ่ง admin reconcile ด้วยมือผ่าน `admin/fix-species-name` | ต้องแก้ที่ mobile app (คนละ repo) ถ้าจะบังคับตอนเขียน — นอกขอบเขต repo นี้ | ถ้า mobile เขียนชื่อปลาไม่ตรง catalog → join scientific_name/iucn_status ไม่เจอ ต้อง reconcile มือ |
| #20 | Payment period-level duplicate race: dup-guard query อยู่นอก transaction + doc id เป็น random | ต้อง migrate เป็น deterministic doc id (`${userId}_${period}`) ซึ่งเป็น schema change ที่เสี่ยงเกินจะทำโค้ดสุดท้ายก่อนปิดโครงการ | โอกาสเกิดต่ำมาก (ต้อง 2 คนกดจ่ายเงิน fisher+period เดียวกันพร้อมกันเป๊ะๆ ด้วย recordIds คนละชุด) และตรวจพบ+แก้ไขได้ง่ายถ้าเกิด (cancel payment ซ้ำได้) |

### Accepted risk (ประเมินแล้วว่าไม่คุ้มแก้ก่อนปิด)

| # | เรื่อง | เหตุผล |
|---|---|---|
| #5 | ไม่มี `firestore.indexes.json` ใน repo — composite index ต้องสร้างมือ/auto-create ผ่าน error link | **ทดสอบแล้ว query composite (`verified` + `date range` + `orderBy`) ทำงานได้จริงตอนนี้** — แปลว่ามี index ถูกสร้างไว้ใน Firebase Console แล้ว (นอก repo) ความเสี่ยงเหลือแค่: ถ้าย้าย Firebase project ใหม่ในอนาคต จะไม่มี record ใน repo ว่าต้องสร้าง index อะไรบ้าง |
| #16 | ลบ record ที่ URL รูปผิดรูปแบบ → Storage ไฟล์ค้างเงียบๆ (fail ถูก swallow, เห็นแค่ `failedImages` ใน response) | severity ต่ำ, เป็น edge case ของ edge case (ต้องมี URL ที่ไม่ตรงรูปแบบที่ระบบ derive path ได้) |
| #26 | `admin@mekong.com` hardcode ใน client bundle | มีมาตั้งแต่ต้น ไม่ใช่ bug ใหม่ — การแก้ต้องย้ายไป seed script/Admin SDK ทำครั้งเดียวตอน provision ซึ่งเป็นงานแยกจาก scope "signup role fix" เดิม |

---

## 3. คำถามที่ต้องถามเจ้าของระบบก่อนปิดจริง

1. **`webUsers` collection ลบได้เลยไหม?** ยืนยันแล้วว่า `src/lib/seed-admin.js` เป็น dead code ไม่มี caller ในเว็บ repo นี้เลย และ auth จริงอ่าน role จาก `users` เท่านั้น — **แต่ผู้ใช้ตอบว่า "ไม่แน่ใจ เก็บไว้ก่อน"** เพราะไม่ชัวร์ว่ามีระบบอื่นนอก repo (เช่น landing page เวอร์ชันเก่า) เคยเขียน/อ่านมันไหม **→ ยังไม่ลบ** ทั้ง `firestore.rules:141-145` (`match /webUsers`) และ `src/lib/seed-admin.js`

2. **`fisherName` (top-level field บน `fishingRecords`) — mobile app เขียนจริงไหม?** grep ทั้ง web repo ไม่พบจุดเขียนฟิลด์นี้เลย (เจอแค่ `fisherInfo.name` ที่เขียนจริง และ `fisherName` ที่ derive ตอนอ่านใน `fishing-records-query.js:139`) ถ้ายืนยันได้ว่า mobile ไม่เคยเขียนฟิลด์นี้ตรง ก็ตัดความสงสัยออกจาก data-flow.md ได้เลยว่าเป็น derived-only field

3. **Payment `recordIds` referential integrity — ต้องการ behavior แบบไหน?** ลบ `fishingRecords` ที่ `isPaid: true` แล้วตอนนี้**ไม่มี guard เลย** — ต้องการให้ (ก) บล็อกการลบไปเลยถ้าจ่ายเงินแล้ว หรือ (ข) cascade ลบ recordId ออกจาก `payments.recordIds` และปรับยอด `totalAmount` อัตโนมัติ?

4. **`totalWeight`/`totalValue` stored vs recomputed — ตั้งใจไหม?** list API มี reconciliation logic (threshold >10%/>10kg) แต่ landing/dashboard/charts ไม่มี — ตั้งใจให้ reconcile แค่ที่ list (เพราะมี side-effect เขียนกลับที่หน้าอื่นไม่ควร trigger) หรือแค่ logic ที่ยังไม่ได้ port ไปให้ครบทุกหน้า?

5. **Firebase Web API key (`AIzaSyBqDCZidQSSGzhZu0hS1bZtxD4pJLYvIgY`) — HTTP referrer restriction ตั้งไว้ครบหรือยัง?** ผมไม่มีสิทธิ์เข้า Google Cloud Console/`gcloud` auth ในเซสชันนี้ ตรวจไม่ได้จากโค้ด — ต้องเข้า Console เช็คเอง (Console → APIs & Services → Credentials) ยืนยันว่ามีแค่โดเมน production (และ `localhost` ถ้ายังมีคน dev ต่อ) ไม่มี wildcard เปิดกว้างเกินจำเป็น

6. **`admin@mekong.com` — รหัสผ่านแข็งแรงพอไหม?** ผมตรวจสอบ/รีเซ็ตรหัสผ่านให้ไม่ได้ (เป็นข้อมูลที่มีแค่เจ้าของบัญชีรู้) — ควรยืนยันด้วยตัวเองว่าไม่ใช่ค่า default/ค่าง่ายเดาได้ (โค้ดใน `seed-admin.js` มี hardcode `admin123` ซึ่งถ้าเคยใช้จริงควรเปลี่ยนแล้ว)

7. **`storage.rules:15-16` — `get(/databases/(default)/documents/...)` compile warning** — firebase-tools แจ้ง `[W] Invalid function name: get.` ตอน deploy (2 จุด) ผมตรวจแล้วว่า deploy สำเร็จและ syntax `(default)` เป็นรูปแบบที่ Firebase Storage cross-service `get()` ต้องใช้ (ต่างจาก Firestore rules ที่ใช้ `$(database)`) จึง**น่าจะ**เป็น false-positive จาก linter ไม่ใช่บั๊กจริง แต่ผมไม่มีวิธีทดสอบ auth flow จริงในเบราว์เซอร์เพื่อยืนยัน 100% — แนะนำให้ทดสอบ upload รูปบทความ/ภูมิปัญญาด้วย account role `researcher` (ไม่ใช่ `admin`) จริงสักครั้งเพื่อความชัวร์ก่อนปิดโครงการ

---

## 4. สถานะ Deployment สุดท้าย

- **`firestore.rules` + `storage.rules`: deploy จริงแล้ว (2026-08-27, รอบนี้)** — พบว่า `firestore.rules` เวอร์ชัน Stage 1 (ที่ปิด finding #1/#9 บางส่วน) **merge เข้า `main` มานานแล้วแต่ไม่เคย deploy จริง** จนกระทั่งรันคำสั่งนี้ในรอบปิดโครงการ:
  ```
  firebase deploy --only firestore:rules,storage
  ```
  ผลลัพธ์: `storage.rules` ไม่มีอะไรเปลี่ยน (`already up to date, skipping upload`) แต่ `firestore.rules` **อัปโหลดเวอร์ชันใหม่จริง** — แปลว่า production เพิ่งได้รับการแก้ #1/#9 (users.role lock, fishingRecords/waterQuality update-gating) วันนี้เอง ไม่ใช่ตั้งแต่วันที่ merge เข้า main — เป็นช่องว่างสำคัญที่ควรระวังสำหรับโครงการอื่นๆ ในอนาคต (git merge ≠ live production เสมอสำหรับ Firestore/Storage rules) ได้เพิ่มขั้นตอนนี้ใน `DEPLOYMENT.md` แล้วเพื่อไม่ให้เกิดซ้ำ

- **`main` = production จริง:** ยืนยันแล้วว่า `origin/main` == local `main` เป๊ะ (diff ว่างเปล่าทั้งสองทิศทาง) ก่อนเริ่มงานรอบนี้ Firebase App Hosting deploy อัตโนมัติจาก push ไปยัง `main` (ตาม CLAUDE.md/skill `deploy-verify`) — **หมายเหตุ:** งานทั้งหมดในรอบปิดโครงการนี้ยังอยู่บน branch `fix/4825905-audit-remediation` ยังไม่ได้ merge เข้า `main` — ต้อง merge + push ก่อนที่การแก้ไขโค้ด (finding #14, debug-code cleanup) จะขึ้น production จริง (rules deploy แยกออกไปแล้ว ทำไปแล้วไม่ต้องรอ merge)

- **Git branches สะอาดแล้ว:**
  - ลบ local branch ที่ merge เข้า `main` ครบแล้ว **41 อัน** (16 `feat`/`chore` + 25 `fix`/`perf`) — ยืนยันด้วย `git merge-base --is-ancestor` ทุกอัน ก่อนลบ
  - ลบ remote branch ที่ merge แล้ว **4 อัน** (`feat/fishing-records-pdf-export` ถูกลบไปแล้วก่อนหน้า, ลบเพิ่ม `feat/web-fishing-record-form`, `fix/fish-verification-data-sync`, `fix/web-record-date-year`)
  - เหลือแค่ `main` และ `fix/4825905-audit-remediation` (branch ที่กำลังทำงานอยู่) ทั้ง local และ remote

- **ไม่มีของค้างใน git ที่เป็นปัญหา:** `.env*`/credential files ไม่ถูก track (ยืนยันด้วย `git ls-files | grep env` = เจอแค่ `.env.example`), `.gitignore` ครอบคลุม `service-account*.json` ครบ

---

## 5. ผลตรวจสอบเพิ่มเติม (นอกเหนือจาก finding เดิม)

### ข้อมูลกำพร้า (orphaned data)

- **`waterStations` collection: มีเอกสารค้างจริง 9 รายการ** (มี field `stationName`, `location`, `latitude`, `longitude`, `description` — ข้อมูล mockup สถานีตรวจวัดในหลายจังหวัด) ไม่มีโค้ดใดอ่าน/เขียน collection นี้แล้ว **ไม่ได้ลบตามที่พรอมต์สั่งไว้ชัดเจนว่าอย่าลบเองโดยไม่ถาม** — รอเจ้าของระบบตัดสินใจว่าจะลบทิ้งหรือ export เก็บไว้ก่อน

- **Storage orphan count (ตรวจจริงด้วยสคริปต์ cross-reference กับ Firestore doc ที่ยังมีอยู่):**
  | Prefix | ไฟล์ทั้งหมด | ขนาดรวม | ไฟล์กำพร้าจริง (ไม่มี doc อ้างอิงแล้ว) |
  |---|---|---|---|
  | `fishing-wisdom/` | 9 | 22.51 MB | **0** |
  | `news/` | 4 | 4.27 MB | **0** |
  | `fish_species/` | 67 | 3.60 MB | **0** |

  **สรุป: ปัจจุบันไม่มีไฟล์กำพร้าจริงเลย** — ทุกไฟล์ใน Storage ยังมี Firestore doc ที่ยังไม่ถูกลบอ้างอิงอยู่ (แปลว่าฟีเจอร์ลบยังไม่เคยถูกใช้จริงกับ record ที่มีรูป หรือใช้น้อยมาก) หมายเหตุ: พบ 1 wisdom doc (`PIUAWFUnN7B7wUQazyMT`) มีรูป 2 เวอร์ชันสะสมจากการแก้ไข (edit ซ้ำไม่ลบรูปเก่า) — ไม่ใช่ orphan แต่เป็นสัญญาณของช่องว่างเดียวกัน (ไม่มี cleanup เมื่อเปลี่ยนรูป) — ความเสี่ยง #7 ยังคงอยู่สำหรับ**อนาคต** แม้ตอนนี้ยังไม่มีผลกระทบจริง

### Smoke test

**ทำได้จริงในเซสชันนี้ (ไม่มี browser automation):**
- `npm run build` ผ่านสำเร็จทุกหน้า/API route (รันซ้ำหลายรอบตลอดงาน ล่าสุดหลัง commit ทั้งหมด)
- `/api/landing-data` ตอบกลับถูกต้อง (`stats`, `fishGallery`, `newsArticles`, `wisdomItems`, `knowledgeArticles` ครบ)
- Query หลักทุก collection (`fishingRecords`, `payments`, `fish_species`, `waterLevels`, `waterQuality`, `users`) ทำงานได้ผ่าน Admin SDK จริง ไม่มี index error
- Composite query ที่ finding #5 กังวล (verified + date range + orderBy) ทำงานได้จริง (ยืนยัน index มีอยู่จริงใน production แม้ไม่มีใน repo)
- Payment↔record referential integrity: สุ่มตรวจ 3 record ที่ `isPaid=true` — ทุกอันมี `paymentId` ที่ชี้ไป payment doc จริง และ payment.recordIds มี record นั้นครบ (ไม่มี dangling reference ในข้อมูลปัจจุบัน)

**ทำไม่ได้ในเซสชันนี้ (ต้องมีคนกดทดสอบจริงในเบราว์เซอร์):**
- Signup + login flow (รวมเคส role ยังไม่อนุมัติ) — โค้ดแก้ไขแล้ว (`AuthContext.js` throw `auth/pending-approval`) แต่ยังไม่เคยเห็นข้อความจริงบนหน้าจอ
- เพิ่ม/แก้/ลบ fishing records + payments ผ่าน UI จริง
- เพิ่ม/แก้ไข fish species, water level, water quality ผ่านฟอร์มจริง
- Knowledge articles พร้อมรูป/วีดีโอ — ฝั่ง public (`/articles-list`, `/articles/[id]`, landing section) เคยตรวจ data-layer ละเอียดแล้วในรอบก่อนหน้า (เห็น `knowledgeArticles: 1` ใน landing-data แปลว่ามีคนโพสต์บทความจริงแล้ว) แต่ยังไม่เคยเห็นการ render จริงในเบราว์เซอร์
- Maps (fishing, analysis) — โดยเฉพาะ layout การ์ดที่เพิ่งปรับ (`maps/analysis/page.js` มีการแก้ไขค้างอยู่ในเซสชันอื่น ไม่ใช่งานผม)
- Reports/dashboard ต่างๆ

### Config Security (§E)

- ✅ ไม่มีไฟล์ `.env*`/credential ถูก track ใน git
- ⚠️ **ตรวจไม่ได้จากเซสชันนี้:** HTTP referrer restriction ของ Firebase Web API key (ไม่มี `gcloud` auth, ไม่มีสิทธิ์เข้า Console) — ดูคำถาม #5 ด้านบน
- ⚠️ **ตรวจไม่ได้:** รหัสผ่านบัญชี `admin@mekong.com` — ดูคำถาม #6 ด้านบน

---

## 6. รายการ commit ทั้งหมดของรอบปิดโครงการนี้

```
aa9fdac docs(closeout): re-verify all 25 findings + close 6 open data-flow questions
752de50 docs(closeout): remove stale ENSO references, fix admin-setup instructions
4cf2c5b chore(closeout): migrate server-side console.log to logger.debug/warn
7a066c4 fix(closeout): add missing กุ้งขาว to EXCLUDED_SPECIES_IN_REPORTS
5ed6943 chore(closeout): remove stale TEMP diagnostic logging + trivial TODO
```

ทั้ง 5 commit อยู่บน branch `fix/4825905-audit-remediation` (ยังไม่ merge เข้า `main` — ดูหัวข้อ 4)

**Non-commit actions ในรอบนี้:**
- `firebase deploy --only firestore:rules,storage` — deploy จริง 2026-08-27
- ลบ local branch 41 อัน + remote branch 4 อัน (branch ที่ merge เข้า main แล้วทั้งหมด)

**ไฟล์ที่ยังไม่แตะ (นอกขอบเขตงานนี้ — มีอยู่ก่อนเริ่มงานรอบนี้ ไม่ใช่ของ session อื่นที่เพิ่งสร้างระหว่างทำงาน):**
`docs/CANONICAL_NUMBERS.md`, `package.json`, `scripts/export-species-checklist.mjs`,
`src/app/(auth)/login/page.js`, `src/app/(dashboard)/maps/analysis/page.js`,
`src/lib/evaluationQuestions.js`, ไฟล์ .docx คู่มือผู้ใช้ (ถูก modify โดย session/กระบวนการอื่นก่อนเริ่มงานนี้)
