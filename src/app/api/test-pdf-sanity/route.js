// TEMPORARY sanity-test route — validates that pdfkit can read the Sarabun
// Thai fonts from disk at RUNTIME on Firebase App Hosting (standalone build),
// and that the auth guard works. DELETE this file once the real
// /api/fishing-records/export-pdf route is verified.
import { NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import PDFDocument from 'pdfkit';
import { requireRole, ROLES } from '@/lib/api-auth';

// Force Node.js runtime (pdfkit + fs are not Edge-compatible).
export const runtime = 'nodejs';
// Never cache — we want a fresh cold-start measurement each hit.
export const dynamic = 'force-dynamic';

const ALLOWED = [ROLES.ADMIN, ROLES.RESEARCHER, ROLES.GOVERNMENT];

// Candidate font locations. On standalone, process.cwd() is the app root;
// public/ MAY or MAY NOT be traced into the standalone bundle — this test
// tells us which (if any) path resolves at runtime.
function resolveFontPaths() {
  const candidates = [
    path.join(process.cwd(), 'public', 'fonts'),
    path.join(process.cwd(), '.next', 'standalone', 'public', 'fonts'),
  ];
  return candidates.map((dir) => ({
    dir,
    regular: path.join(dir, 'Sarabun-Regular.ttf'),
    bold: path.join(dir, 'Sarabun-Bold.ttf'),
    exists: fs.existsSync(path.join(dir, 'Sarabun-Regular.ttf')),
  }));
}

export async function GET(request) {
  const t0 = Date.now();

  // 1) Auth guard — same roles the real export route will use.
  const auth = await requireRole(request, ALLOWED);
  if (auth instanceof NextResponse) return auth;

  // 2) Locate fonts on disk at runtime. Report diagnostics as JSON on failure
  //    so `curl` shows the raw error instead of an opaque 500 page.
  const candidates = resolveFontPaths();
  const found = candidates.find((c) => c.exists);
  if (!found) {
    return NextResponse.json(
      {
        success: false,
        stage: 'font-resolve',
        error: 'Sarabun fonts not found at runtime',
        cwd: process.cwd(),
        candidates,
      },
      { status: 500 }
    );
  }

  // 3) Generate a 1-page PDF with complex Thai (stacked vowels + tone marks)
  //    and real fish-species names from the system.
  try {
    const regularBuf = fs.readFileSync(found.regular);
    const boldBuf = fs.readFileSync(found.bold);

    // font: false skips pdfkit's automatic Helvetica init, which reads a
    // built-in .afm metrics file that is NOT traced into the standalone build
    // (dynamic fs.readFileSync -> ENOENT at runtime). We register Sarabun
    // ourselves, so we never need any built-in font. Every doc.text() below
    // MUST be preceded by doc.font(...) since there is no default font now.
    const doc = new PDFDocument({ size: 'A4', margin: 50, font: false });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));

    const done = new Promise((resolve, reject) => {
      doc.on('end', resolve);
      doc.on('error', reject);
    });

    doc.registerFont('Sarabun', regularBuf);
    doc.registerFont('Sarabun-Bold', boldBuf);

    doc.font('Sarabun-Bold').fontSize(22).text('รายงานทดสอบฟอนต์ภาษาไทย', { align: 'center' });
    doc.moveDown();

    // Complex Thai: stacked upper/lower vowels + tone marks where rendering
    // bugs surface first.
    const samples = [
      'น้ำหนักรวม (กก.) — มูลค่ารวม (บาท)',
      'ชื่อชาวประมง / ผู้บันทึก / สถานะ: ยืนยันแล้ว',
      'ปลาบึก  กระโห้  ปลาเผาะ  ปลาสวาย  ปลากดคัง',
      'สระซับซ้อน: กั้ก กื้อ กูฏ ญิ่ป ฤๅ ฦๅ ป่ำ ปั๊ก ตั๊กแตน',
      'ตัวเลขไทย: ๐๑๒๓๔๕๖๗๘๙  ABC 0123456789',
    ];
    doc.font('Sarabun').fontSize(16);
    samples.forEach((line) => {
      doc.text(line);
      doc.moveDown(0.5);
    });

    doc.moveDown();
    doc.font('Sarabun').fontSize(11).fillColor('#666')
      .text(`fontDir=${found.dir}`)
      .text(`generatedAt=${new Date().toISOString()}`);

    doc.end();
    await done;

    const pdf = Buffer.concat(chunks);
    const elapsedMs = Date.now() - t0;

    // If ?debug=1, return JSON diagnostics instead of the binary — easy to
    // inspect over curl (size, elapsed, font dir) without saving a file.
    const url = new URL(request.url);
    if (url.searchParams.get('debug') === '1') {
      return NextResponse.json({
        success: true,
        stage: 'done',
        fontDir: found.dir,
        pdfBytes: pdf.length,
        elapsedMs,
      });
    }

    return new NextResponse(pdf, {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': 'inline; filename="sanity.pdf"',
        'X-Font-Dir': found.dir,
        'X-Elapsed-Ms': String(elapsedMs),
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    return NextResponse.json(
      {
        success: false,
        stage: 'pdf-generate',
        error: err?.message || String(err),
        stack: err?.stack,
        fontDir: found.dir,
      },
      { status: 500 }
    );
  }
}
