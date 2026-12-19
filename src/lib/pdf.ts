// Port of reference/make_invoice.py to pdf-lib. Same 1179 x 1650 design grid, same coordinates.
// Adds page breaks: the header repeats on each page and the totals appear only on the last page.
import { PDFDocument, PDFFont, PDFImage, PDFPage, StandardFonts, rgb, type RGB } from 'pdf-lib';
import { computeTotals, qtyLabel } from './invoice';
import { formatMoney, formatRatePercent } from './money';
import type { InvoiceLine } from './types';

export type InvoiceDoc = {
  business: { name: string; owner: string; phone: string; email: string; gstNumber: string };
  payment: { instructions: string; chequePayableTo: string; etransferEmail: string };
  number: string;
  date: string; // already formatted MM/DD/YYYY
  due: string;
  billTo: string;
  billToLines: string[];
  taxName: string;
  taxRate: number;
  lines: InvoiceLine[];
  signedDate?: string; // formatted; present = draw signature block
  logo?: Uint8Array;
  signature?: Uint8Array;
};

const W = 612;
const H = 792;
const S = 792 / 1650;
const OFF = (612 - 1179 * S) / 2;
const FS = S / (612 / 1179);

const hex = (h: string): RGB => rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255);
const RED = hex('#B8362F');
const PINK = hex('#F5E8E6');
const HDR = hex('#FEF8F7');
const LINE = hex('#EBC4C0');
const TXT = hex('#404040');
const WHITE = hex('#FFFFFF');
const BAL = hex('#FBEFEE');

const X = (p: number) => p * S + OFF;
const Y = (p: number) => H - p * S;

// Layout limits (design units)
const TABLE_BOTTOM_LIMIT = 1600; // rows on a page that is not the last must end above this
const FOOTER_BASE = 1087;
const PAGE_BOTTOM = 1625;

const REPLACEMENTS: Record<string, string> = {
  '\u2018': "'", '\u2019': "'", '\u201C': '"', '\u201D': '"', '\u2013': '-', '\u2014': '-', '\u2026': '...', '\u00A0': ' ', '\t': ' ',
};

function rowHeight(l: InvoiceLine) {
  return 21.5 * (1 + l.noteLines.length) + 38;
}

function footerHeight(withSig: boolean) {
  return (withSig ? 1570 : 1400) - FOOTER_BASE;
}

function sniffImage(doc: PDFDocument, bytes: Uint8Array): Promise<PDFImage> {
  const isPng = bytes[0] === 0x89 && bytes[1] === 0x50;
  return isPng ? doc.embedPng(bytes) : doc.embedJpg(bytes);
}

export async function renderInvoicePdf(d: InvoiceDoc): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const fixedDate = new Date(Date.UTC(2000, 0, 1));
  doc.setTitle(`Invoice ${d.number}`);
  doc.setAuthor(d.business.name);
  doc.setProducer('Timesheet');
  doc.setCreator('Timesheet');
  doc.setCreationDate(fixedDate);
  doc.setModificationDate(fixedDate);

  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const logo = d.logo?.length ? await sniffImage(doc, d.logo).catch(() => undefined) : undefined;
  const sig = d.signature?.length ? await sniffImage(doc, d.signature).catch(() => undefined) : undefined;
  const totals = computeTotals(d.lines, d.taxRate);

  const clean = (font: PDFFont, s: string) => {
    let out = '';
    for (const ch of s) {
      const c = REPLACEMENTS[ch] ?? ch;
      try {
        font.encodeText(c);
        out += c;
      } catch {
        out += '?';
      }
    }
    return out;
  };

  let page: PDFPage;
  const text = (px: number, py: number, s: string, size = 10, isBold = false, align: 'l' | 'r' = 'l', color = TXT) => {
    const font = isBold ? bold : regular;
    const sz = size * FS;
    const str = clean(font, s);
    const y = Y(py) - sz * 0.35;
    const x = align === 'l' ? X(px) : X(px) - font.widthOfTextAtSize(str, sz);
    page.drawText(str, { x, y, size: sz, font, color });
  };
  const rect = (x0: number, y0: number, x1: number, y1: number, color: RGB) => {
    page.drawRectangle({ x: X(x0), y: Y(y1), width: X(x1) - X(x0), height: (y1 - y0) * S, color });
  };
  const hline = (x0: number, x1: number, py: number) => {
    page.drawLine({ start: { x: X(x0), y: Y(py) }, end: { x: X(x1), y: Y(py) }, thickness: 1, color: LINE });
  };

  /** Draws the header and Bill To. Returns where the table starts. */
  const drawHeader = (): number => {
    rect(48, 36, 1131, 342, HDR);
    rect(48, 18, 1131, 36, RED);
    rect(62, 90, 296, 290, WHITE);
    if (logo) {
      // fit inside the white square, keeping aspect ratio (the reference stretches to 230 x 196 units, same ratio as logo.png)
      const boxW = 230, boxH = 196;
      const r = Math.min(boxW / logo.width, boxH / logo.height);
      const w = logo.width * r, h = logo.height * r;
      const x0 = 64 + (boxW - w) / 2, y1 = 288 - (boxH - h) / 2;
      page.drawImage(logo, { x: X(x0), y: Y(y1), width: w * S, height: h * S });
    }
    const b = d.business;
    text(320, 136, b.name, 14.5, true);
    text(320, 181, b.owner);
    text(320, 213, b.phone);
    text(320, 245, b.email);
    if (b.gstNumber) text(320, 277, 'GST #: ' + b.gstNumber);
    const rows: [string, string, number][] = [
      ['INVOICE', d.number, 57],
      ['DATE', d.date, 134],
      ['DUE', d.due, 212],
      ['BALANCE DUE', 'CAD ' + formatMoney(totals.totalCents), 289],
    ];
    for (const [lab, val, ly] of rows) {
      text(1119, ly, lab, 8.5, true, 'r');
      text(1119, ly + 31, val, 10.5, false, 'r');
    }
    text(58, 372, 'BILL TO', 8.5, true);
    text(58, 412, d.billTo, 13, true);
    let extra = 0;
    d.billToLines.forEach((l, k) => {
      text(58, 440 + 21 * k, l);
      extra = 21 * (k + 1) + 4;
    });
    return 455 + extra;
  };

  const drawTableHeader = (y: number): number => {
    rect(48, y, 1131, y + 43, RED);
    const cols: [string, number, 'l' | 'r'][] = [['DESCRIPTION', 68, 'l'], ['RATE', 862, 'r'], ['QTY', 972, 'r'], ['AMOUNT', 1111, 'r']];
    for (const [lab, px, al] of cols) text(px, y + 22, lab, 8.5, true, al, WHITE);
    return y + 43;
  };

  const drawRow = (it: InvoiceLine, i: number, y: number): number => {
    const h = rowHeight(it);
    if (i % 2 === 1) rect(48, y, 1131, y + h, PINK);
    const top = y + 29;
    text(68, top, it.title, 10, it.noteLines.length > 0);
    it.noteLines.forEach((dl, j) => text(68, top + 22 * (j + 1), dl));
    text(862, top, formatMoney(it.rateCents), 10, false, 'r');
    text(972, top, qtyLabel(it.qty, it.unit), 10, false, 'r');
    text(1111, top, formatMoney(totals.lineCents[i]), 10, false, 'r');
    return y + h;
  };

  const drawFooter = (y: number) => {
    const base = Math.max(y + 20, FOOTER_BASE);
    const o = base - FOOTER_BASE;
    hline(48, 1131, base);
    text(58, 1141 + o, 'Payment Info', 14, true);
    text(58, 1191 + o, 'PAYMENT INSTRUCTIONS', 8.5, true);
    text(58, 1223 + o, d.payment.instructions);
    text(58, 1268 + o, 'BY CHEQUE', 8.5, true);
    text(58, 1300 + o, d.payment.chequePayableTo);
    if (d.payment.etransferEmail) {
      text(58, 1348 + o, 'BY E-TRANSFER', 8.5, true);
      text(58, 1380 + o, d.payment.etransferEmail);
    }
    text(606, 1131 + o, 'SUBTOTAL', 8.5, true);
    text(1119, 1131 + o, formatMoney(totals.subtotalCents), 10, false, 'r');
    text(606, 1181 + o, `${d.taxName || 'TAX'} (${formatRatePercent(d.taxRate)}%)`, 8.5, true);
    text(1119, 1181 + o, formatMoney(totals.taxCents), 10, false, 'r');
    text(606, 1232 + o, 'TOTAL', 8.5, true);
    text(1119, 1232 + o, formatMoney(totals.totalCents), 10, false, 'r');
    rect(594, 1257 + o, 1131, 1311 + o, BAL);
    hline(594, 1131, 1257 + o);
    text(606, 1285 + o, 'BALANCE DUE', 8.5, true);
    text(1119, 1285 + o, 'CAD ' + formatMoney(totals.totalCents), 13, true, 'r');
    if (d.signedDate) {
      if (sig) page.drawImage(sig, { x: X(596), y: Y(1485 + o), width: X(810) - X(596), height: 135 * S });
      text(594, 1525 + o, 'DATE SIGNED', 8.5, true);
      text(594, 1557 + o, d.signedDate);
    }
  };

  // Paginate: decide which rows go on which page.
  const withSig = !!d.signedDate;
  const pages: { rows: number[] }[] = [];
  {
    // all pages share the same header height
    const tableStart = 455 + (d.billToLines.length ? 21 * d.billToLines.length + 4 : 0) + 43;
    let cur: number[] = [];
    let y = tableStart;
    d.lines.forEach((l, i) => {
      const h = rowHeight(l);
      if (cur.length > 0 && y + h > TABLE_BOTTOM_LIMIT) {
        pages.push({ rows: cur });
        cur = [];
        y = tableStart;
      }
      cur.push(i);
      y += h;
    });
    // does the footer fit after the last rows?
    if (Math.max(y + 20, FOOTER_BASE) + footerHeight(withSig) > PAGE_BOTTOM) {
      pages.push({ rows: cur });
      cur = [];
    }
    pages.push({ rows: cur });
  }

  pages.forEach((p, pi) => {
    page = doc.addPage([W, H]);
    const last = pi === pages.length - 1;
    let y = drawHeader();
    if (p.rows.length > 0) {
      y = drawTableHeader(y);
      for (const i of p.rows) y = drawRow(d.lines[i], i, y);
    }
    if (last) drawFooter(y);
    hline(48, 588, 1640);
    if (pages.length > 1) text(1131, 1640, `Page ${pi + 1} of ${pages.length}`, 8.5, false, 'r');
  });

  return doc.save({ useObjectStreams: false });
}
