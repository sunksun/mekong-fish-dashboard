# Privacy remediation runbook (ข้อ ก)

เอกสารนี้คือขั้นตอน deploy การแก้ช่องโหว่ข้อมูลส่วนบุคคลที่ระบุในบทความ 1 (หัวข้อ 2.6 และ 4.4) ใช้คู่กับ branch `privacy-remediation` ของ repo `mekong-fish-dashboard` และ `tracking-fish`

## สิ่งที่เปลี่ยน

| ปัญหาเดิม (rules stage 1) | การแก้ |
| --- | --- |
| `users`, `fishingRecords`, `rag_embeddings` อ่านได้โดยไม่ล็อกอิน | `firestore.rules.stage2`: ต้องล็อกอินและจำกัดตาม role (staff อ่านทั้งหมด, ชาวประมงอ่านเฉพาะของตัวเอง, member อ่านไม่ได้) |
| แอปล็อกอินด้วยเบอร์โทรอย่างเดียว ไม่มี `request.auth` | `/api/mobile-login`: เบอร์โทร + PIN → Firebase custom token (uid = users doc id, claim `role`) |
| ใครก็สร้าง record ปลอมได้ / ตั้ง role เองได้ | rules ผูก `userId`/`recordedBy.id` กับผู้เรียก, ห้าม client แก้ `role` |
| `payments`, `webUsers` อ่านได้โดย member ใดก็ได้ | staff หรือเจ้าของเท่านั้น |
| อัปโหลดรูปลง `fishing-records/` ได้โดยไม่ล็อกอิน | `storage.rules.stage2`: ต้องล็อกอิน + เป็นรูป + ไม่เกิน 5 MB |
| ชื่อชาวประมงอยู่ใน chunk ที่ส่ง Gemini | chunk ใช้รหัส F01–F24 และทุก chunk ผ่าน `redact-names` ก่อน embed; คำถามใน `/api/chat` ก็ถูกแทนชื่อ/เบอร์ก่อนส่ง |
| เบอร์โทรถูกคัดลอกลงทุก record (`fisherInfo.phone`) | แอปใหม่ไม่เขียนเบอร์; `assign-fisher-codes.mjs` ลบเบอร์ออกจาก record เก่า |
| `/api/users/[id]` คืนข้อมูลผู้ใช้โดยไม่ตรวจสิทธิ์ | ต้องเป็น staff หรือเจ้าของ |
| ไม่มี data-access log | เปิด Cloud Audit Logs (ขั้นที่ 8) |

**การตัดสินใจออกแบบ:** แทนที่จะย้ายชื่อออกจาก `users`/`fishingRecords` ไป collection ใหม่ (ซึ่งต้องแก้หน้าแดชบอร์ดหลายสิบหน้า) ใช้การจำกัดการอ่านระดับเอกสารตาม role แทน ชื่อยังอยู่ แต่อ่านได้เฉพาะ staff และเจ้าของ ส่วนเบอร์โทรถูกลบออกจาก record เพราะไม่จำเป็น

API route ฝั่ง server ที่ใช้ Firebase client SDK (39 route) เรียก `await ensureFirebaseReady()` ก่อนอ่าน ซึ่งจะล็อกอินเป็น service uid `svc-dashboard-server` (claim `svc: true`) ด้วย custom token ที่ mint จาก `FIREBASE_SERVICE_ACCOUNT` เดิม ไม่ต้องเพิ่ม secret

## ลำดับการ deploy (ห้ามสลับ)

ขั้นที่ 1–6 ทำได้ขณะที่ rules stage 1 ยังใช้อยู่ ระบบเดิมไม่สะดุด ขั้นที่ 7 คือจุดที่แอป 1.0.8 จะใช้ไม่ได้

### 0. สำรองฐานข้อมูล
```bash
gcloud firestore export gs://<bucket>/backup-$(date +%Y%m%d) --project tracking-fish-app
```

### 1. Deploy แดชบอร์ด (branch privacy-remediation)
- merge แล้ว deploy ตามปกติ (App Hosting)
- ทดสอบ: หน้า landing, รายงาน, AI chat, หน้า admin ตรวจรูป ต้องทำงานเหมือนเดิม
- ดู log ว่าไม่มี `[firebase] server sign-in failed`

### 2. กำหนดรหัสชาวประมง และลบเบอร์ออกจาก record
```bash
node --env-file=.env.local scripts/privacy/assign-fisher-codes.mjs            # dry-run ดูผังรหัส
# ถ้าไฟล์ Zenodo ใช้ผังรหัสเฉพาะ ให้ทำ codes.json {"<uid>":"F07",...} แล้วเพิ่ม --map codes.json
node --env-file=.env.local scripts/privacy/assign-fisher-codes.mjs --apply --backup ~/secure/codes-backup.json
```
ไฟล์ backup มีเบอร์โทร เก็บนอก repo และนอก shared drive

### 3. สร้าง RAG index ใหม่ และล้างชื่อใน chat log
```bash
npm run embed:build -- --force
node --env-file=.env.local scripts/privacy/redact-chat-logs.mjs                 # dry-run
node --env-file=.env.local scripts/privacy/redact-chat-logs.mjs --apply --backup ~/secure/chatlogs-backup.json
```

### 4. ออก PIN
```bash
node --env-file=.env.local scripts/privacy/set-pins.mjs --all --out ~/secure/pins.csv           # dry-run
node --env-file=.env.local scripts/privacy/set-pins.mjs --all --out ~/secure/pins.csv --apply
```
พิมพ์แล้วมอบ PIN ให้ชาวประมงแบบตัวต่อตัว (ทำพร้อมการประชุมชี้แจงเรื่อง Gemini ได้) แล้วลบไฟล์ CSV

### 5. Build และติดตั้งแอป 1.1.0 (repo tracking-fish, branch privacy-remediation)
- ตั้ง `DASHBOARD_API_URL` (ค่าเริ่มต้น `https://mekongfish.info`) ใน EAS env
- `eas build` แล้วติดตั้งบนเครื่องภาคสนามทุกเครื่อง
- ทดสอบล็อกอินด้วยชาวประมง 1 คน และนักวิจัย 1 คน ทั้งบันทึกเอง บันทึกแทน และดูประวัติ

### 6. ทดสอบ rules บน emulator (เครื่องที่มี Java + firebase-tools)
```bash
npx firebase emulators:exec --only firestore --project demo-privacy "node scripts/privacy/rules-stage2-emulator.mjs"
```
ต้องผ่านครบทุกข้อ

### 7. Deploy rules stage 2
```bash
cp firestore.rules firestore.rules.stage1 && cp firestore.rules.stage2 firestore.rules
cp storage.rules storage.rules.stage1 && cp storage.rules.stage2 storage.rules
firebase deploy --only firestore:rules,storage --project tracking-fish-app
```
**Rollback:** คัดลอก `*.stage1` กลับแล้ว deploy ซ้ำ

### 8. เปิด Data Access audit logs
Console: Google Cloud → IAM & Admin → Audit Logs → ค้น "Cloud Firestore API" (หรือ `datastore.googleapis.com`) → ติ๊ก **Data Read** และ **Data Write** → Save

log เริ่มบันทึกนับจากวันที่เปิด ไม่ย้อนหลัง และอาจมีค่าใช้จ่ายของ Cloud Logging ตามปริมาณ

### 9. ตรวจหลัง deploy และบันทึกวันที่
```bash
node --env-file=.env.local scripts/privacy/verify-lockdown.mjs
```
เก็บผลลัพธ์ไว้ พร้อมวันที่ของขั้นที่ 2, 3, 5, 7, 8 สำหรับเติมใน Ethics statement และหัวข้อ 2.6/4.4 ของบทความ

## ผลกระทบที่ต้องรู้หลังขั้นที่ 7
- แอป 1.0.8 ใช้ไม่ได้ทันที (อ่าน/เขียนไม่ได้)
- บัญชีเว็บ role `fisher` ที่เปิดหน้า dashboard รวม จะเห็นเฉพาะ record ของตัวเอง หรือหน้าอาจโหลดไม่ขึ้น
- role `government` อ่าน record ได้ แต่อ่าน `users` (ชื่อ/เบอร์) ไม่ได้ ณ วัน export ไม่มีบัญชี government
- member (สมัครทางเว็บ) ใช้ได้เฉพาะรายงานสาธารณะที่ผ่าน API route

## ข้อความสำหรับบทความ (ปรับให้ตรงกับที่ทำจริง)
> On [DATE], the mobile application was updated to sign in with a telephone number and a personal PIN, which the dashboard exchanges for a Firebase custom token; Firestore Security Rules were then changed so that user, catch-record, payment and retrieval-corpus collections are no longer readable without authentication and are readable only by role (staff, or the fisher for their own records); telephone numbers were removed from catch records; fishers' names were replaced by pseudonymous codes in all inputs to the language-model service, including stored chat logs; and Data Access audit logging was enabled.
