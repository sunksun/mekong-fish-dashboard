# แก้การบันทึกสถานที่และการลบรายการอย่างปลอดภัย

## การเปลี่ยนแปลง
- PUT/PATCH ผสาน location กับข้อมูลล่าสุดใน transaction; เก็บ coordinates/address เดิมและไม่รับ null/array สำหรับ location และ nested map
- ฟอร์มส่งเฉพาะ spotName/waterSource ที่เปลี่ยน ไม่มีการส่ง location ที่ประกอบใหม่ทั้งชุด
- DELETE ย้าย snapshot เต็มจาก fishingRecords ไป fishingRecordsTrash พร้อม deletedAt/deletedBy ใน transaction เดียว
- ไม่มีการเรียก Storage deletion จึงเก็บรูปไว้ทั้งหมด รวมทั้งรูปใช้ร่วมกับรายการอื่น
- ถังขยะอ่านและกู้คืนผ่าน API เฉพาะ admin/researcher; ใช้กฎ deny-all ที่มีอยู่สำหรับการเข้าถึง collection โดยตรง
- กู้คืนด้วย ID เดิมใน transaction และปฏิเสธการเขียนทับ ID ที่มีอยู่
- คำขอซ้ำทำงานได้; รายการที่ isPaid หรือ paymentId ถูกปฏิเสธก่อนย้าย เพื่อรักษาการอ้างอิงการจ่ายเงิน
- การลบแถวสุดท้ายบนหน้าที่มากกว่าหน้าแรกจะถอยไปหน้าก่อนหน้า

## ขอบเขตการเก็บข้อมูล
เก็บถังขยะและรูปไม่มีกำหนดในรุ่นนี้ ไม่มีงานลบรูปถาวรหรือหมดอายุอัตโนมัติ จึงไม่มีความเสี่ยงจากการลบรูปกับเอกสารคนละธุรกรรม หากต้องการลบถาวรในอนาคต ต้องกำหนดระยะเวลาเก็บ นโยบายรูปใช้ร่วมกัน และกลไก retry ก่อน

การย้ายออกจาก collection หลักทำให้ query เดิมของ dashboard/report/mobile ไม่รวมรายการในถังขยะโดยไม่ต้อง migrate ข้อมูลเดิม แต่หน้าที่โหลดค้างหรือ cache สาธารณะที่มีอยู่แล้วอาจยังแสดงข้อมูลเก่าจน refresh/หมดอายุ (shared records cache 15 นาที) ไม่ได้เปลี่ยนนโยบาย cache ทั้งระบบในงานนี้

## การตรวจสอบ
- ESLint ไฟล์ที่แก้: ผ่าน
- ชุดทดสอบ lifecycle/verification/auth: 68 กรณีผ่าน
- audit เส้นทาง API จริงพร้อมตัวจำลอง I/O: 8 กรณีผ่าน (แก้ audit เดิมให้ตรวจการป้องกัน regression)
- Firebase Emulator localhost:8197, demo-fishing-lifecycle: 7 กรณีผ่าน รวม concurrent archive/restore, payment guard, restore conflict และ rules deny public trash access
- npm run build: ผ่าน
- git diff --check: ผ่าน

## ก่อนใช้งานจริง
ยังไม่ได้ commit/push/deploy และไม่มีการเขียนข้อมูล production
ต้องตรวจหน้าจอถังขยะ/กู้คืนแบบ end-to-end ด้วยบัญชีทดสอบหลังเปิดรุ่นใหม่ รวมถึง deployment verification ตาม skill ของโครงการ

## คำสั่งทดสอบ
```
node --test src/lib/fishing-record-lifecycle.test.js src/lib/fish-verification-update.test.js src/lib/fish-verification-handler.test.js src/lib/auth-policy.test.js
node --experimental-vm-modules scripts/audit-fishing-record-writes.mjs
node scripts/audit-fishing-lifecycle-emulator.mjs
```
คำสั่งสุดท้ายต้องเปิด emulator ที่ localhost:8197 ด้วย Java 21; script บังคับ project demo และ host localhost ไม่โหลด production credentials และล้าง fixture หลังจบ
