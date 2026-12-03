# ยืนยันชนิดปลาที่ถูกคุกคามโดยผู้เชี่ยวชาญ (ข้อ ค)

เป้าหมาย: ให้ผู้เชี่ยวชาญด้านอนุกรมวิธานยืนยันภาพถ่ายของ 4 ชนิดที่อยู่ในบัญชี IUCN แล้วบันทึกผลกลับเข้าฐานข้อมูลเป็น per-fish verification เพื่อให้ตัวเลขระดับ "confirmed" ในบทความ 1 มีหลักฐาน

| ชนิด | IUCN | คู่มือ Grudpan et al. 2023 |
| --- | --- | --- |
| *Probarbus jullieni* | CR | หน้า 26 |
| *Urogymnus polylepis* | EN | หน้า 1 |
| *Datnioides undecimradiatus* | VU | หน้า 113 |
| *Tenualosa thibaudeaui* | VU | หน้า 5 |

## ขั้นตอน

1. **Export ภาพ** (ในเครื่องที่มี `.env.local`)
   ```bash
   node --env-file=.env.local scripts/expert-review/export-threatened-photos.mjs --out ~/Desktop/expert_review
   ```
   ได้โฟลเดอร์ที่มี `photos/` (ตั้งชื่อ P001, P002, …), `review_form.html` และ `review_sheet.csv` ไม่มีชื่อหรือเบอร์โทรของชาวประมง
   ตรวจจำนวนภาพที่สคริปต์รายงานเทียบกับบทความ (P. jullieni ราว 27 ภาพ) ถ้าน้อยกว่า แปลว่าชื่อในบันทึกไม่ตรงกับแคตตาล็อก ให้ดูรายชื่อที่สคริปต์พิมพ์ออกมา

2. **ส่งให้ผู้เชี่ยวชาญ** เปิด `review_form.html` ในเบราว์เซอร์แล้วพิมพ์ A4 (หรือ Save as PDF) แนบกับหนังสือขอความอนุเคราะห์ ผู้เชี่ยวชาญทำเครื่องหมายบนกระดาษ หรือกรอกใน `review_sheet.csv` โดยตรง

3. **กรอกผลลง `review_sheet.csv`** คอลัมน์ `result` ใช้คำใดคำหนึ่ง:
   - `confirmed` ยืนยันชนิด
   - `corrected` เป็นชนิดอื่น (กรอก `corrected_name` ด้วย)
   - `rejected` ไม่ใช่ชนิดนี้ แต่ระบุชนิดที่ถูกไม่ได้
   - `unidentifiable` ระบุไม่ได้จากรูป
   `confidence` (high/medium/low) และ `note` ไม่บังคับ ห้ามแก้คอลัมน์ `record_id`, `fish_index`, `fish_id`

4. **นำผลเข้าระบบ**
   ```bash
   node --env-file=.env.local scripts/expert-review/import-expert-review.mjs --csv review_sheet.csv --expert "ชื่อผู้เชี่ยวชาญ" --affiliation "สังกัด"          # dry-run
   node --env-file=.env.local scripts/expert-review/import-expert-review.mjs --csv review_sheet.csv --expert "ชื่อผู้เชี่ยวชาญ" --affiliation "สังกัด" --apply
   ```
   confirmed/corrected → `verified`, rejected/unidentifiable → `uncertain` ผ่านโค้ดเดียวกับหน้า fish-verification ของแดชบอร์ด (ผู้ตรวจ = `expert:<ชื่อ>`) และเก็บ `expertReview` ไว้ในรายการปลาเพื่อตรวจย้อนหลัง

5. **อัปเดตบทความ** รันสคริปต์วิเคราะห์ (Tables 8–9) ใหม่ แล้วแก้ตัวเลขระดับ confirmed ในบทคัดย่อ, Highlights ข้อ 4, ตาราง 3 และ Discussion ใส่ชื่อผู้เชี่ยวชาญใน Acknowledgments และระบุวิธียืนยันใน Methods (ผู้ตรวจ, วันที่, เกณฑ์ 4 ระดับ)

## ข้อควรระวัง
- ตัวเลข confirmed ในบทความนับจาก per-fish review จึงต้องรอให้ import เสร็จก่อนรันสคริปต์วิเคราะห์
- `rejected`/`unidentifiable` ไม่ลบหรือเปลี่ยนชื่อบันทึก แค่ไม่นับเป็น confirmed
- ถ้า `corrected` เปลี่ยนชนิด จำนวน taxa และดัชนีความหลากหลายระดับอื่นอาจเปลี่ยนด้วย ต้องรันการวิเคราะห์ทั้งหมดใหม่
