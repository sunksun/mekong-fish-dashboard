# สรุปงานวิจัย — เอกสารนำเสนอโครงการ

เอกสารสรุปโครงการวิจัย "ฐานข้อมูล Big Data เพื่ออนุรักษ์พันธุ์ปลาแม่น้ำโขง"
(NRIIS 4825905, กองทุน ววน. 2569, ม.ราชภัฏเลย) สำหรับใช้นำเสนอ

## ไฟล์ในโฟลเดอร์นี้

| ไฟล์ | คืออะไร |
|---|---|
| `presentation.html` | **หน้านำเสนอฉบับสมบูรณ์** — self-contained (ฟอนต์+QR+CSS ฝังในไฟล์) เปิดในเบราว์เซอร์ได้ทันที ไม่ต้องต่อเน็ต |
| `onepage-stats.md` | **สรุปสถิติ 2 หน้า** (big numbers + trend/breakdown) สำหรับนำไปทำรูป one-page เอง |
| `presentation.body.html` | source: เนื้อหา HTML (แก้ข้อความ/โครงสร้างที่นี่) |
| `presentation.style.css` | source: สไตล์ CSS (แก้สี/ฟอนต์/layout ที่นี่) |
| `build.js` | สคริปต์ประกอบร่าง — ฝังฟอนต์+QR+CSS+body → `presentation.html` |
| `fonts-b64.json` | ฟอนต์ IBM Plex Sans Thai (base64) สำหรับฝังในไฟล์ |
| `qrcode-lib.js` | ไลบรารีสร้าง QR (qrcode-generator, MIT) |

## แหล่งข้อมูลสถิติ

ตัวเลขทั้งหมดดึงสดจาก production (mekongfish.info) — **ชุดข้อมูลหลัก (primary) รวมทุกรายการ**
ตรงกับแดชบอร์ดการประมง: มูลค่ารวม 782,345 บาท / น้ำหนัก 6,771 กก. / 1,730 บันทึก /
18,142 ตัว / 93 ชนิด (ช่วง ม.ค.–ก.ย. 2569)

> หมายเหตุ: ค่า 782,345 = ทุกรายการ (ต่างจาก 283,685 ที่เป็นเฉพาะรายการยืนยันแล้ว จาก /api/landing-data)

## วิธี rebuild หน้านำเสนอ

แก้ `presentation.body.html` หรือ `presentation.style.css` แล้วรัน:

```bash
node build.js "https://mekongfish.info" "mekongfish.info"
# arg1 = URL ที่ QR จะชี้ไป, arg2 = ข้อความใต้ QR
# ผลลัพธ์: about-presentation.html (คัดลอกทับ presentation.html ได้)
```

## ลิงก์เผยแพร่ (Artifact)

หน้านำเสนอออนไลน์: https://claude.ai/code/artifact/06e21f6e-a9f3-40c4-afbb-f85a5350eed3
(เมนู admin ในระบบ dashboard มีปุ่ม "หน้านำเสนอโครงการ" ลิงก์มาที่นี่)
