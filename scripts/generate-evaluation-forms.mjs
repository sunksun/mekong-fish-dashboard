/**
 * generate-evaluation-forms.mjs
 * ─────────────────────────────────────────────────────────────────────────────
 * สร้างไฟล์ "ประเมินคำตอบ" (Human Evaluation Rubric, blind A/B) ของบทความที่ 4
 * จาก QUESTION_SET ใน src/lib/evaluationQuestions.js ซึ่งเป็น single source of truth
 *
 * ทำไมต้องมีสคริปต์นี้ (ตรวจพบ 2026-08):
 *   ไฟล์ .docx ชุดเดิมถูกแก้ด้วยมือจนเลขข้อเลื่อนไปจากชุดจริง — rubric A01 ตรงกับ
 *   code A05, A02↔A06, A03↔A04, D03↔D02, D04↔D05, D05↔D06 — และมีคำถามจริงเพียง
 *   20 จาก 60 ข้อ ผู้เชี่ยวชาญจึงจะให้คะแนนคำตอบของคำถามที่ไม่ได้ผ่าน IOC
 *   ห้ามแก้ไฟล์ .docx ที่สคริปต์นี้สร้างด้วยมือ ให้แก้ที่ evaluationQuestions.js แล้วรันใหม่
 *
 * ติดตั้งครั้งเดียว:  npm i -D docx
 * รัน:                node scripts/generate-evaluation-forms.mjs [outDir]
 */
import fs from 'node:fs';
import path from 'node:path';
import { QUESTION_SET, CATEGORY_LABELS } from '../src/lib/evaluationQuestions.js';

const OUT = process.argv[2] || path.join(
  process.env.HOME,
  'Desktop/01_LRU/โครงการวิจัย/69_ววน_ปลาน้ำโขง/เอกสารประเมินบทความวิจัย/บทความ4_แชทบอตRAG'
);

const RATERS = [
  { file: 'ประเมินคำตอบ_ผู้ประเมิน1_ประมงชีววิทยา.docx', name: 'นายบรรพต พิชคำ',       role: 'นักวิชาการด้านประมง/ชีววิทยา เชี่ยวชาญชนิดปลาในลุ่มน้ำโขง' },
  { file: 'ประเมินคำตอบ_ผู้ประเมิน2_ITAI_NLP.docx',      name: 'ผู้ช่วยศาสตราจารย์จิตราภา คนฉลาด', role: 'นักวิจัย IT/AI ที่มีความรู้ด้าน NLP' },
  { file: 'ประเมินคำตอบ_ผู้ประเมิน3_ชาวประมงอาวุโส.docx', name: 'นายชาญณรงค์ วงศ์ลา',    role: 'ชาวประมงอาวุโส อ.เชียงคาน–ปากชม ประสบการณ์ > 20 ปี' },
];

const F = 'TH Sarabun New';

async function main() {
  let docx;
  try { docx = await import('docx'); }
  catch { console.error('ไม่พบแพ็กเกจ docx — ติดตั้งก่อนด้วย:  npm i -D docx'); process.exit(1); }
  const { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell,
          WidthType, ShadingType, BorderStyle, AlignmentType } = docx;

  const pending = QUESTION_SET.filter(q => q.goldAnswer.includes('[REGEN') || q.goldAnswer.includes('[ตรวจสอบ'));

  const P = (t, o = {}) => new Paragraph({
    alignment: o.align,
    spacing: { before: o.before ?? 0, after: o.after ?? 60, line: 264 },
    children: [new TextRun({ text: t, font: F, size: o.size ?? 30, bold: o.bold, color: o.color })],
  });
  const cell = (kids, w, fill) => new TableCell({
    width: { size: w, type: WidthType.DXA },
    shading: fill ? { type: ShadingType.CLEAR, fill, color: 'auto' } : undefined,
    margins: { top: 70, bottom: 70, left: 90, right: 90 },
    children: Array.isArray(kids) ? kids : [kids],
  });
  const W = [900, 3400, 2400, 2400, 1000];

  for (const r of RATERS) {
    const head = new TableRow({
      tableHeader: true,
      children: ['รหัส', 'คำถาม', 'คำตอบ X', 'คำตอบ Y', 'หมายเหตุ']
        .map((h, i) => cell(P(h, { size: 26, bold: true, color: 'FFFFFF' }), W[i], '1F3A5F')),
    });
    const rows = QUESTION_SET.map((q, idx) => new TableRow({
      children: [
        cell(P(q.id, { size: 26, bold: true }), W[0], idx % 2 ? undefined : 'EAF1F6'),
        cell([
          P(`[${q.id} — หมวด ${q.category}: ${CATEGORY_LABELS[q.category]} · ${q.difficulty}]`, { size: 22, color: '666666' }),
          P(q.question, { size: 26 }),
        ], W[1], idx % 2 ? undefined : 'EAF1F6'),
        cell([P('(วางคำตอบระบบที่นี่)', { size: 25, color: '888888' }), P('คะแนน:  ☐ 0    ☐ 1    ☐ 2', { size: 26 })], W[2], idx % 2 ? undefined : 'EAF1F6'),
        cell([P('(วางคำตอบระบบที่นี่)', { size: 25, color: '888888' }), P('คะแนน:  ☐ 0    ☐ 1    ☐ 2', { size: 26 })], W[3], idx % 2 ? undefined : 'EAF1F6'),
        cell(P('', { size: 26 }), W[4], idx % 2 ? undefined : 'EAF1F6'),
      ],
    }));

    const kids = [
      P('แบบประเมินคุณภาพคำตอบ (Human Evaluation Rubric) — บทความที่ 4', { size: 40, bold: true, color: '1F3A5F', after: 60 }),
      P('เปรียบเทียบ Condition A (No-RAG) กับ Condition B (Semantic RAG) แบบ Blind — 60 คำถาม', { size: 30, color: '2E6F8E', after: 160 }),
      P(`ชื่อ-นามสกุลผู้ประเมิน: ${r.name}`, { size: 30, bold: true }),
      P(`ตำแหน่ง/สาขาความเชี่ยวชาญที่กำหนด: ${r.role}`, { size: 28 }),
      P('วันที่ประเมิน: …………/…………/…………', { size: 28, after: 160 }),
      P('คำชี้แจง', { size: 32, bold: true, color: '1F3A5F', after: 70 }),
      P('สำหรับแต่ละคำถาม ระบบจะแสดงคำตอบสองชุดคือ "คำตอบ X" และ "คำตอบ Y" โดยไม่เปิดเผยว่าชุดใดมาจาก Condition A (ไม่มี RAG) หรือ Condition B (มี RAG) ผู้ดูแลการทดลองจะวางข้อความคำตอบจริงลงในช่องว่างก่อนส่งให้ท่าน โปรดให้คะแนนคำตอบแต่ละชุดอย่างเป็นอิสระ โดยไม่พยายามเดาว่าชุดใดคือเงื่อนไขใด (Blind Evaluation) เพื่อป้องกัน ascertainment bias', { size: 28 }),
      P('0 = ผิด (Incorrect) · 1 = ถูกบางส่วน (Partially correct) · 2 = ถูกสมบูรณ์ (Fully correct ตรงตาม Gold Answer)', { size: 28, after: 140 }),
      P(`ไฟล์นี้สร้างอัตโนมัติจาก src/lib/evaluationQuestions.js — คำถามครบ ${QUESTION_SET.length} ข้อ (A ${QUESTION_SET.filter(q=>q.category==='A').length}, B ${QUESTION_SET.filter(q=>q.category==='B').length}, C ${QUESTION_SET.filter(q=>q.category==='C').length}, D ${QUESTION_SET.filter(q=>q.category==='D').length}) ห้ามแก้ไฟล์นี้ด้วยมือ`, { size: 24, color: '666666' }),
      ...(pending.length ? [P(`⚠️  ยังมี Gold Answer ที่ต้อง regenerate/ยืนยันก่อนเก็บผลจริง ${pending.length} ข้อ: ${pending.map(q=>q.id).join(', ')}`, { size: 24, color: 'C0392B', after: 160 })] : [P('', { after: 160 })]),
      new Table({
        columnWidths: W,
        width: { size: W.reduce((a, b) => a + b, 0), type: WidthType.DXA },
        borders: Object.fromEntries(['top','bottom','left','right','insideHorizontal','insideVertical']
          .map(k => [k, { style: BorderStyle.SINGLE, size: 3, color: 'B8C4CE' }])),
        rows: [head, ...rows],
      }),
      P('', { before: 300 }),
      P('ลงชื่อ ....................................................... ผู้ประเมิน', { size: 30 }),
      P('วันที่ ............/............/............', { size: 30 }),
    ];

    const doc = new Document({
      styles: { default: { document: { run: { font: F, size: 30 } } } },
      sections: [{ properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1000, right: 940, bottom: 900, left: 940 } } }, children: kids }],
    });
    fs.mkdirSync(OUT, { recursive: true });
    fs.writeFileSync(path.join(OUT, r.file), await Packer.toBuffer(doc));
    console.log('✓', r.file);
  }
  console.log(`\nเสร็จ — ${RATERS.length} ไฟล์ × ${QUESTION_SET.length} ข้อ ที่ ${OUT}`);
  if (pending.length) console.log(`⚠️  ยัง regenerate Gold Answer ไม่ครบ ${pending.length} ข้อ: ${pending.map(q=>q.id).join(', ')}`);
}
main();
