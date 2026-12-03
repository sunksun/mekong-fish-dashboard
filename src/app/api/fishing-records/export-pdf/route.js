// GET /api/fishing-records/export-pdf
// Server-side PDF export of the fishing-records table. Role-gated to match the
// dashboard's canViewRecords (admin/researcher/government) — unlike the public
// paginated GET, this returns the WHOLE filtered set in one file, a larger
// scrape surface, so it must be authenticated.
//
// Reuses the shared query/transform/filter (src/lib/fishing-records-query.js)
// with page:null so the PDF contains every filtered row (not just one page,
// which is the current CSV export's limitation).
import { ensureFirebaseReady } from '@/lib/firebase-ready';
import { NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import PDFDocument from 'pdfkit';
import { requireRole, ROLES } from '@/lib/api-auth';
import { queryFishingRecords } from '@/lib/fishing-records-query';
import { rateLimit, tooManyRequests, RATE_LIMITS } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ALLOWED = [ROLES.ADMIN, ROLES.RESEARCHER, ROLES.GOVERNMENT];

// Column layout (widths in pt). Sums to the A4 printable width (595 - 2*40 = 515).
const COLUMNS = [
  { key: 'index', label: 'ลำดับ', width: 30, align: 'right' },
  { key: 'fisherName', label: 'ชื่อชาวประมง', width: 90, align: 'left' },
  { key: 'catchDate', label: 'วันที่จับ', width: 70, align: 'left' },
  { key: 'province', label: 'จังหวัด', width: 55, align: 'left' },
  { key: 'waterSource', label: 'แหล่งน้ำ', width: 55, align: 'left' },
  { key: 'totalWeight', label: 'น้ำหนัก (กก.)', width: 55, align: 'right' },
  { key: 'totalValue', label: 'มูลค่า (บาท)', width: 60, align: 'right' },
  { key: 'recordedBy', label: 'ผู้บันทึก', width: 55, align: 'left' },
  { key: 'status', label: 'สถานะ', width: 45, align: 'left' },
];

const MARGIN = 40;
const PAGE_HEIGHT = 842; // A4 pt
const BOTTOM_LIMIT = PAGE_HEIGHT - MARGIN - 20; // leave room for footer

function toDate(iso) {
  if (!iso) return null;
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  return isNaN(d?.getTime?.()) ? null : d;
}

// Compact Buddhist-era date (no time) for the table cell — keeps rows to one
// line at the given column width.
function formatThaiDate(iso) {
  const d = toDate(iso);
  if (!d) return '-';
  return d.toLocaleDateString('th-TH', { year: 'numeric', month: 'short', day: 'numeric' });
}

// Full date + 24h time for the report-generated timestamp (unconstrained width).
function formatThaiDateTime(iso) {
  const d = toDate(iso);
  if (!d) return '-';
  const date = d.toLocaleDateString('th-TH', { year: 'numeric', month: 'short', day: 'numeric' });
  const time = d.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });
  return `${date} ${time}`;
}

const numberTH = (n) =>
  (Number(n) || 0).toLocaleString('th-TH', { maximumFractionDigits: 2 });

export async function GET(request) {
  await ensureFirebaseReady();
  // 1) Rate limit — EXPENSIVE (10/min) because each call queries the full
  //    fishingRecords + users + fish_species and renders a multi-page PDF. This
  //    caps the scrape/DoS/OOM surface that the auth gate alone doesn't cover.
  const rl = rateLimit(request, { ...RATE_LIMITS.EXPENSIVE, key: 'fishing-records-export-pdf' });
  if (rl.limited) return tooManyRequests(rl);

  // 2) Auth — same roles as the records page's canViewRecords.
  const auth = await requireRole(request, ALLOWED);
  if (auth instanceof NextResponse) return auth;

  try {
    const { searchParams } = new URL(request.url);

    // 3) Fetch the FULL filtered set (page:null) using the shared query.
    const { records, stats } = await queryFishingRecords({
      search: searchParams.get('search') || '',
      province: searchParams.get('province') || 'all',
      verifiedStatus:
        searchParams.get('verifiedStatus') || searchParams.get('verified') || 'all',
      dateFilter: searchParams.get('dateFilter') || 'all',
      minDate: searchParams.get('minDate') || null,
      dataset: searchParams.get('dataset') || 'primary',
      userId: searchParams.get('userId') || null,
      page: null,
    });

    // Sort by fisher name (th) to match the CSV export ordering.
    const sorted = [...records].sort((a, b) =>
      (a.fisherName || '').localeCompare(b.fisherName || '', 'th')
    );

    // 4) Load Thai fonts and build the PDF. font:false skips pdfkit's built-in
    //    Helvetica (its .afm isn't traced into the standalone build).
    const fontDir = path.join(process.cwd(), 'public', 'fonts');
    const regularBuf = fs.readFileSync(path.join(fontDir, 'Sarabun-Regular.ttf'));
    const boldBuf = fs.readFileSync(path.join(fontDir, 'Sarabun-Bold.ttf'));

    const doc = new PDFDocument({ size: 'A4', margin: MARGIN, font: false });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    const done = new Promise((resolve, reject) => {
      doc.on('end', resolve);
      doc.on('error', reject);
    });

    doc.registerFont('Sarabun', regularBuf);
    doc.registerFont('Sarabun-Bold', boldBuf);

    // Helper: always sets a font before drawing text (there is no default with
    // font:false). CRITICAL: we pass an explicit `height` on every call. pdfkit's
    // .text() advances its internal doc.y and auto-inserts a new page whenever
    // doc.y + lineHeight exceeds the page's maxY — even for absolutely-positioned
    // text. With rows placed near the bottom that auto-page collided with our own
    // addPage(), producing an empty page after every full page. Bounding each run
    // with `height` makes pdfkit clip within the box and never flow to a new page,
    // leaving pagination entirely under our manual control.
    const drawText = (text, x, y, opts = {}) => {
      doc
        .font(opts.bold ? 'Sarabun-Bold' : 'Sarabun')
        .fontSize(opts.size || 9)
        .fillColor(opts.color || '#000')
        .text(text == null ? '' : String(text), x, y, {
          width: opts.width,
          height: opts.height || 14,
          align: opts.align || 'left',
          lineBreak: opts.lineBreak !== undefined ? opts.lineBreak : false,
          ellipsis: opts.ellipsis || false,
        });
    };

    const contentWidth = COLUMNS.reduce((s, c) => s + c.width, 0);

    // ---- Header ----
    drawText('รายงานการจับปลา', MARGIN, MARGIN, {
      bold: true,
      size: 18,
      height: 24,
      width: contentWidth,
      align: 'center',
    });

    // Filter summary line
    const filterParts = [];
    const dateFilterLabel = {
      today: 'วันนี้',
      week: '7 วันล่าสุด',
      month: '30 วันล่าสุด',
    }[searchParams.get('dateFilter')];
    if (dateFilterLabel) filterParts.push(`ช่วงเวลา: ${dateFilterLabel}`);
    if (searchParams.get('province') && searchParams.get('province') !== 'all')
      filterParts.push(`จังหวัด: ${searchParams.get('province')}`);
    const vs = searchParams.get('verifiedStatus') || searchParams.get('verified');
    if (vs === 'verified') filterParts.push('สถานะ: ยืนยันแล้ว');
    else if (vs === 'unverified') filterParts.push('สถานะ: รอยืนยัน');
    if (searchParams.get('search')) filterParts.push(`ค้นหา: ${searchParams.get('search')}`);

    let cursorY = MARGIN + 26;
    const subtitle = `ออกรายงาน: ${formatThaiDateTime(new Date().toISOString())}  •  จำนวน ${stats.totalRecords} รายการ`;
    drawText(subtitle, MARGIN, cursorY, {
      size: 9,
      color: '#555',
      width: contentWidth,
      align: 'center',
    });
    cursorY += 14;
    if (filterParts.length) {
      drawText(filterParts.join('  •  '), MARGIN, cursorY, {
        size: 9,
        color: '#555',
        width: contentWidth,
        align: 'center',
      });
      cursorY += 14;
    }
    cursorY += 6;

    // ---- Table drawing helpers ----
    const rowHeight = 18;

    const drawHeaderRow = (y) => {
      doc.rect(MARGIN, y, contentWidth, rowHeight).fill('#1565c0');
      let x = MARGIN;
      for (const col of COLUMNS) {
        drawText(col.label, x + 3, y + 5, {
          bold: true,
          size: 8.5,
          color: '#fff',
          width: col.width - 6,
          align: col.align,
          ellipsis: true,
        });
        x += col.width;
      }
      return y + rowHeight;
    };

    const drawDataRow = (row, y, zebra) => {
      if (zebra) {
        doc.rect(MARGIN, y, contentWidth, rowHeight).fill('#f2f6fc');
      }
      let x = MARGIN;
      for (const col of COLUMNS) {
        drawText(row[col.key], x + 3, y + 5, {
          size: 8.5,
          color: '#000',
          width: col.width - 6,
          align: col.align,
          ellipsis: true,
        });
        x += col.width;
      }
      return y + rowHeight;
    };

    // ---- Rows with pagination ----
    let pageNo = 1;
    const drawFooter = () => {
      drawText(`หน้า ${pageNo}`, MARGIN, PAGE_HEIGHT - MARGIN - 4, {
        size: 8,
        color: '#888',
        width: contentWidth,
        align: 'center',
      });
    };

    cursorY = drawHeaderRow(cursorY);

    sorted.forEach((record, i) => {
      // Page break: draw footer, add page, repeat header.
      if (cursorY + rowHeight > BOTTOM_LIMIT) {
        drawFooter();
        doc.addPage({ size: 'A4', margin: MARGIN });
        pageNo += 1;
        cursorY = MARGIN;
        cursorY = drawHeaderRow(cursorY);
      }
      const row = {
        index: i + 1,
        fisherName: record.fisherName || '-',
        catchDate: formatThaiDate(record.catchDate),
        province: record.location?.province || '-',
        waterSource: record.location?.waterSource || '-',
        totalWeight: numberTH(record.totalWeight),
        totalValue: numberTH(record.totalValue),
        recordedBy: record.recordedBy?.name || '-',
        status: record.verified ? 'ยืนยันแล้ว' : 'รอยืนยัน',
      };
      cursorY = drawDataRow(row, cursorY, i % 2 === 1);
    });

    // ---- Totals row ----
    if (cursorY + rowHeight > BOTTOM_LIMIT) {
      drawFooter();
      doc.addPage({ size: 'A4', margin: MARGIN });
      pageNo += 1;
      cursorY = MARGIN;
      cursorY = drawHeaderRow(cursorY);
    }
    doc.rect(MARGIN, cursorY, contentWidth, rowHeight).fill('#e3edf9');
    // "รวม" spanning up to the weight column
    let sumLabelWidth = 0;
    for (const col of COLUMNS) {
      if (col.key === 'totalWeight') break;
      sumLabelWidth += col.width;
    }
    drawText('รวมทั้งหมด', MARGIN + 3, cursorY + 5, {
      bold: true,
      size: 8.5,
      width: sumLabelWidth - 6,
      align: 'right',
    });
    let tx = MARGIN + sumLabelWidth;
    const weightCol = COLUMNS.find((c) => c.key === 'totalWeight');
    drawText(numberTH(stats.totalWeight), tx + 3, cursorY + 5, {
      bold: true,
      size: 8.5,
      width: weightCol.width - 6,
      align: 'right',
    });
    tx += weightCol.width;
    const valueCol = COLUMNS.find((c) => c.key === 'totalValue');
    drawText(numberTH(stats.totalValue), tx + 3, cursorY + 5, {
      bold: true,
      size: 8.5,
      width: valueCol.width - 6,
      align: 'right',
    });
    drawFooter();

    doc.end();
    await done;
    const pdf = Buffer.concat(chunks);

    // Thai filename via RFC 5987 filename* (ASCII fallback for old clients).
    const stamp = new Date().toISOString().slice(0, 10);
    const thaiName = `รายงานการจับปลา_${stamp}.pdf`;
    const encoded = encodeURIComponent(thaiName);

    return new NextResponse(pdf, {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="fishing-records_${stamp}.pdf"; filename*=UTF-8''${encoded}`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    console.error('Error exporting fishing records PDF:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to export PDF', message: error.message },
      { status: 500 }
    );
  }
}
