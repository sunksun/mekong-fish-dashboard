# CANONICAL_NUMBERS — ชุดตัวเลขอ้างอิงกลาง โครงการ 4825905

> **สถานะ: ฉบับร่าง — ยังไม่สมบูรณ์**
> ส่วนที่ 3 (ฐานข้อมูลชนิดพันธุ์) และส่วนที่ 4 (migration) ยืนยันแล้วจากไฟล์ในเครื่อง
> ส่วนที่ 1–2 ต้องรัน `node --env-file=.env.local scripts/export-canonical-numbers.mjs`
> ซึ่งจะ **เขียนทับไฟล์นี้ทั้งไฟล์** ด้วยค่าจริงจาก Firestore
>
> ห้ามแก้ไฟล์นี้ด้วยมือ — ทุกตัวเลขในบทความ 1–5 และในแบบประเมินทุกฉบับต้องอ้างจากที่นี่

## 1. ชุดข้อมูลบันทึกการจับปลา — ⏳ รอรันสคริปต์

ตัวเลขที่ขัดแย้งกันอยู่ตอนนี้ (ต้องแทนที่ด้วยค่าเดียวจาก snapshot ที่ตรึง):

| แหล่ง | จำนวนบันทึก | หมายเหตุ |
|---|---|---|
| `migration-reports/*` (2026-08-15) | 1,582 | ค่าล่าสุดที่ยืนยันได้ |
| `docs/RAG_ARCHITECTURE.md` | 1,335 | 1 chunk/record |
| Gold Answer หมวด B เดิม (2026-07-07) | 1,398 | คำนวณก่อน migration — ใช้ไม่ได้ |
| บทความ 3 และ 5 (30 มิ.ย. 2569) | 1,052 | ค่าที่บทความใช้อยู่ |

คำสั่งที่ต้องรัน — ตรึง snapshot ให้ตรงกับบทความ 3 และ 5:

```bash
node --env-file=.env.local scripts/export-canonical-numbers.mjs --until 2026-06-30
```

## 2. ความหลากหลายทางชีวภาพ — ⏳ รอรันสคริปต์

ค่าที่ขัดแย้งกันอยู่: H′ = 2.929 (บทความ 3) เทียบกับ 3.360 (บทความ 5) ทั้งที่ระบุ S = 102 เท่ากัน ·
จำนวนตัวปลา 43,402 / 12,062 / 8,292 / 13,136 (สี่ค่า) · สคริปต์จะให้ค่าเดียวจากข้อมูลจริง

## 3. ฐานข้อมูลชนิดพันธุ์อ้างอิง — ✅ ยืนยันแล้ว

ที่มา: `tracking-fish/fish_species_export.csv`

| รายการ | ค่า |
|---|---|
| จำนวนชนิด | **312** |
| จำนวนวงศ์ (`family_english` ไม่ซ้ำ) | **61** |
| CR | **5** |
| EN | **5** |
| VU | **8** |
| รวมถูกคุกคาม (CR+EN+VU) | **18** |
| รายการ Alien | **16** |

> บทความ 1, 3 และเนื้อความบทความ 4 ระบุ **313** ชนิด — ต้องแก้เป็น **312**
> บทความ 2 ระบุ 312 ชนิด 61 วงศ์ — **ถูกต้องแล้ว**

**CR (5 ชนิด):** สะนากยักษ์ (Aaptosyax grypus) · กระโห้ (Catlocarpio siamensis) · เสือตอ (Datnioides pulcher) · บึก (Pangasianodon gigas) · เทพา (Pangasius sanitwongsei)

**EN (5 ชนิด):** หมูน่าน (Ambastaia nigrolineata) · กระเบนแม่น้ำโขง (Hemitrygon laosensis) · ท้องพลุ (Laubuka caeruleostigmata) · ยี่สกทอง (Probarbus jullieni) · ราหูน้ำจืด (Urogymnus polylepis)

**VU (8 ชนิด):** กัดไทย (Betta splendens) · เสือตอลายเล็ก (Datnioides undecimradiatus) · หว้าหน้านอ (Incisilabeo behri) · ฝักพร้า (Macrochirichthys macrochirus) · แรดแม่น้ำโขง (Osphronemus exodon) · หมากผาง (Tenualosa thibaudeaui) · เค้าดำ (Wallago micropogon) · หมูหางดอก (Yasuhikotakia splendida)

### 10 วงศ์ที่มีชนิดมากที่สุด

| วงศ์ | จำนวนชนิด |
|---|---|
| Family Cyprinidae | 82 |
| Family Danionidae | 20 |
| Family Nemacheilidae | 15 |
| Family Bagridae | 14 |
| Family Cobitidae | 14 |
| Family Xenocyprididae | 14 |
| Family Pangasiidae | 13 |
| Family Siluridae | 12 |
| Family Osphronemidae | 12 |
| Family Botiidae | 10 |

## 4. การแก้ข้อมูลย้อนหลัง 2026-08-15 — ✅ ยืนยันแล้ว

ที่มา: `migration-reports/`

| ฟิลด์ | บันทึกที่สแกน | บันทึกที่แก้ | ค่าเดิม | ค่าใหม่ |
|---|---|---|---|---|
| `totalWeight` | 1,582 | 220 | 7,994.43 กก. | **6,461.77 กก.** |
| `estimatedValue` | 1,582 | 272 | 1,831,717.00 บาท | **714,007.63 บาท** |

> มูลค่าเดิมสูงเกินจริงประมาณ 2.6 เท่า — กระทบการอภิปรายเรื่อง
> โมดูลราคาปลาและ informational empowerment ในบทความ 3 และทำให้ Gold Answer B04/B08 ผิด

## 5. จำนวน RAG chunks — ⏳ รอรัน `npm run embed:build`

| แหล่ง | ค่า |
|---|---|
| `docs/RAG_ARCHITECTURE.md` | 1,673 |
| บทความ 1, 3, 5 | ~1,806 |
| บทความ 4 | 1,867 |

`build-embeddings.js` คำนวณยอดรวมตอนรัน (1 chunk/record) ตัวเลขจึงโตตามจำนวนบันทึก —
ต้องรันใหม่ ณ snapshot ที่ตรึง แล้วบันทึกค่าพร้อมวันที่กำกับในทั้ง 4 บทความ

## 6. ลำดับการรันเมื่อข้อมูลเปลี่ยน

```bash
node --env-file=.env.local scripts/export-canonical-numbers.mjs --until 2026-06-30
node --env-file=.env.local scripts/regen-gold-answers-b.mjs      --until 2026-06-30
node --env-file=.env.local scripts/export-species-checklist.mjs  --until 2026-06-30
npm run embed:build          # แล้วบันทึกยอด chunk ลง docs/RAG_ARCHITECTURE.md
npm i -D docx                # ครั้งเดียว
node scripts/generate-evaluation-forms.mjs
```
