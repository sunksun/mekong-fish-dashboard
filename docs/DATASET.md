# Dataset — 60-question Thai Mekong Fish Biodiversity Benchmark

ชุดคำถามภาษาไทยสำหรับประเมิน RAG กับ Baseline LLM ในโดเมนความหลากหลายทางชีวภาพของพันธุ์ปลาแม่น้ำโขงตอนบน จ.เลย

## รูปแบบ

ไฟล์: [`src/lib/evaluationQuestions.js`](../src/lib/evaluationQuestions.js) — export `QUESTION_SET` เป็น array ของ:

```js
{
  id: 'A01',                    // รหัสไม่ซ้ำ (หมวด + ลำดับ)
  category: 'A',                // A | B | C | D
  categoryLabel: 'ข้อมูลชนิดปลา',
  difficulty: 'easy',           // easy | medium | hard
  question: 'ปลาบึกมีชื่อวิทยาศาสตร์ว่าอะไร',
  goldAnswer: 'Pangasianodon gigas — ...',
}
```

## สัดส่วน

| หมวด | รหัส | จำนวน | easy | medium | hard | ที่มาของคำตอบใน RAG corpus |
|---|---|---|---|---|---|---|
| A. ข้อมูลชนิดปลา | A01–A20 | 20 | 7 | 7 | 6 | `fish_species` (312 ชนิด, 61 วงศ์) |
| B. สถิติการจับปลา | B01–B15 | 15 | 5 | 5 | 5 | `fishingRecords` (1,335 chunks) + `stats` virtual aggregate (8 chunks) |
| C. สภาพแวดล้อม | C01–C15 | 15 | 5 | 5 | 5 | `waterQuality` + `waterLevels` (virtual, index แล้ว) |
| D. ความรู้ท้องถิ่น | D01–D10 | 10 | 3 | 4 | 3 | `fishingWisdom` (7 chunks) |
| **รวม** | | **60** | **20** | **21** | **19** | |

## ระดับความยาก

- **easy** — ข้อเท็จจริง 1 ข้อ อยู่ในเอกสารเดียว (single-hop)
- **medium** — รวมข้อเท็จจริงจากหลายฟิลด์ / มีเงื่อนไข
- **hard** — เปรียบเทียบ / reasoning / อ้างหลายเอกสาร (multi-hop)

## Gold answer authoring guidelines

1. **ต้องอ้างจากข้อมูลที่มีในระบบเท่านั้น** — ห้ามใช้ความรู้ภายนอกที่ไม่ได้อยู่ใน corpus
2. **สั้น กระชับ ระบุแหล่ง** — ระบุ `thai_name` + `scientific_name` เมื่อเกี่ยวกับปลา ระบุตัวเลขเมื่อเกี่ยวกับสถิติ
3. **ครอบคลุมเฉพาะข้อเท็จจริง** — ไม่ใส่ opinion, ไม่ใช้ hedging
4. **ตรวจโดยผู้เชี่ยวชาญ** — ทุก gold answer ผ่านการรับรองจากศูนย์วิจัยและพัฒนาประมงน้ำจืดเลย
5. **บันทึกวันที่ authoring** — สถิติเปลี่ยนตามเวลา ต้อง freeze ณ จุดเก็บผล

## Status

_อัปเดต 2026-08-21 (แทนที่สถานะเดิมของ 2026-07-05 ซึ่งล้าสมัยไปแล้วทั้งหมด)_

### สิ่งที่พร้อมแล้ว
- ✅ คำถามครบ **60 ข้อ** ใน [`evaluationQuestions.js`](../src/lib/evaluationQuestions.js) (A 20, B 15, C 15, D 10)
  — ไม่ใช่ "seed sample 6 ข้อ" ตามที่สถานะเดิมระบุ
- ✅ **หมวด C index แล้ว** — `build-embeddings.js` (ฟังก์ชัน `main()`) index ครบ 7 แหล่ง:
  `fish_species`, `fishingWisdom`, `newsArticles`, `fishingRecords`, `waterQuality`,
  `stats` (virtual) และ `waterLevels` (virtual)
  — คำเตือนเดิมที่ว่าหมวด C ไม่มี source ให้ retrieve **ไม่เป็นความจริงแล้ว**
- ✅ Gold Answer หมวด A, C, D ครบทุกข้อ ผ่านการยืนยันกับฐานข้อมูลจริง
  (A08/A09/A10/A20 ตรวจกับ `fish_species_export.csv`: CR 5, EN 5, Pangasiidae 13,
   Cyprinidae 82 / Danionidae 20 / Nemacheilidae 15)

### สิ่งที่ต้องทำก่อนเก็บผลจริง
- ⚠️ **Gold Answer หมวด B ทั้ง 15 ข้อ ยังมี marker `[REGEN …]`** — ค่าเดิมคำนวณจาก
  snapshot 2026-07-07 ซึ่งอยู่ก่อน migration 2026-08-15 ที่แก้ `totalWeight`
  (220 records) และ `estimatedValue` (272 records) ทำให้ B04 และ B08 ผิดแน่นอน
  รัน `node --env-file=.env.local scripts/regen-gold-answers-b.mjs --until 2026-06-30`
- ⏳ ตรึง snapshot แล้วสร้าง [`CANONICAL_NUMBERS.md`](CANONICAL_NUMBERS.md) ให้สมบูรณ์
- ⏳ regenerate ไฟล์ "ประเมินคำตอบ" ด้วย `node scripts/generate-evaluation-forms.mjs`
  (ไฟล์ .docx ชุดเดิมถูกแก้ด้วยมือจนเลขข้อเลื่อนไปจากชุดจริง)

## Ethics

- ไม่ระบุตัวตนของ contributor ใน gold answer (มาจาก `fishingWisdom.contributorName` ที่มี consent)
- Corpus ทั้งหมดเป็นข้อมูลของโครงการ ได้รับความยินยอมจากชุมชน
- Dataset จะเปิด public พร้อม paper (CC BY 4.0)
