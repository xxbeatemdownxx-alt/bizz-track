// Quarterly GST summary. Invoices count in the quarter of their invoice date; drafts are left out.
// Cash invoices are included and also totalled on their own line, so the accountant sees everything.
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { invoiceDate, parseYmd } from './dates';
import { computeTotals } from './invoice';
import { formatMoney, formatRatePercent } from './money';
import type { Invoice } from './types';

export type Quarter = { year: number; q: 1 | 2 | 3 | 4 };

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const LAST_DAY = [31, 0, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export function quarterOf(ymd: string): Quarter {
  const { y, m } = parseYmd(ymd);
  return { year: y, q: (Math.floor((m - 1) / 3) + 1) as Quarter['q'] };
}

export function quarterRange({ year, q }: Quarter): { from: string; to: string } {
  const m0 = (q - 1) * 3 + 1;
  const m1 = m0 + 2;
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const last = m1 === 2 ? (leap ? 29 : 28) : LAST_DAY[m1 - 1];
  const pad = (n: number) => String(n).padStart(2, '0');
  return { from: `${year}-${pad(m0)}-01`, to: `${year}-${pad(m1)}-${pad(last)}` };
}

/** "Q4 2026 (Oct 1 – Dec 31, 2026)" */
export function quarterLabel(qt: Quarter, long = true): string {
  const { from, to } = quarterRange(qt);
  const a = parseYmd(from);
  const b = parseYmd(to);
  const short = `Q${qt.q} ${qt.year}`;
  return long ? `${short} (${MONTHS[a.m - 1]} ${a.d} – ${MONTHS[b.m - 1]} ${b.d}, ${qt.year})` : short;
}

export type GstRow = {
  number: string;
  date: string; // YYYY-MM-DD
  client: string;
  status: 'Sent' | 'Paid' | 'Paid cash';
  cash: boolean;
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
};

export type Sums = { count: number; subtotalCents: number; taxCents: number; totalCents: number };

export type GstReport = {
  quarter: Quarter;
  taxName: string;
  taxRates: number[];
  rows: GstRow[];
  all: Sums;
  cash: Sums;
  nonCash: Sums;
  paid: Sums; // paid by any method
  outstanding: Sums; // sent, not paid
};

const zero = (): Sums => ({ count: 0, subtotalCents: 0, taxCents: 0, totalCents: 0 });
const add = (s: Sums, r: GstRow) => {
  s.count++;
  s.subtotalCents += r.subtotalCents;
  s.taxCents += r.taxCents;
  s.totalCents += r.totalCents;
};

export function buildGstReport(invoices: Invoice[], quarter: Quarter, clientName: (id: string) => string = () => ''): GstReport {
  const { from, to } = quarterRange(quarter);
  const inQ = invoices
    .filter((i) => i.status !== 'draft' && i.date >= from && i.date <= to)
    .sort((a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number));
  const rep: GstReport = {
    quarter,
    taxName: inQ[0]?.taxName || invoices[0]?.taxName || 'GST',
    taxRates: [...new Set(inQ.map((i) => i.taxRate))],
    rows: [],
    all: zero(),
    cash: zero(),
    nonCash: zero(),
    paid: zero(),
    outstanding: zero(),
  };
  for (const inv of inQ) {
    const t = computeTotals(inv.lines, inv.taxRate);
    const cash = inv.status === 'paid' && !!inv.paidCash;
    const row: GstRow = {
      number: inv.number,
      date: inv.date,
      client: clientName(inv.clientId) || inv.billTo.name,
      status: inv.status === 'sent' ? 'Sent' : cash ? 'Paid cash' : 'Paid',
      cash,
      subtotalCents: t.subtotalCents,
      taxCents: t.taxCents,
      totalCents: t.totalCents,
    };
    rep.rows.push(row);
    add(rep.all, row);
    add(cash ? rep.cash : rep.nonCash, row);
    add(inv.status === 'paid' ? rep.paid : rep.outstanding, row);
  }
  return rep;
}

/** The tax label, e.g. "GST (5%)". */
export function taxLabel(rep: GstReport): string {
  return rep.taxRates.length === 1 ? `${rep.taxName} (${formatRatePercent(rep.taxRates[0])}%)` : rep.taxName;
}

const dollars = (cents: number) => {
  const abs = Math.abs(cents);
  return `${cents < 0 ? '-' : ''}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
};

const nInv = (n: number) => `${n} invoice${n === 1 ? '' : 's'}`;

const csvCell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** Spreadsheet-friendly CSV: one row per invoice, then totals. */
export function gstReportCsv(rep: GstReport): string {
  const tax = rep.taxName;
  const lines: string[][] = [
    ['Invoice', 'Date', 'Client', 'Status', 'Sales before ' + tax, tax, 'Total'],
    ...rep.rows.map((r) => [r.number, r.date, r.client, r.status, dollars(r.subtotalCents), dollars(r.taxCents), dollars(r.totalCents)]),
    [],
    ['Total', '', '', nInv(rep.all.count), dollars(rep.all.subtotalCents), dollars(rep.all.taxCents), dollars(rep.all.totalCents)],
    ['of which paid in cash', '', '', nInv(rep.cash.count), dollars(rep.cash.subtotalCents), dollars(rep.cash.taxCents), dollars(rep.cash.totalCents)],
    ['of which not cash', '', '', nInv(rep.nonCash.count), dollars(rep.nonCash.subtotalCents), dollars(rep.nonCash.taxCents), dollars(rep.nonCash.totalCents)],
    ['of which unpaid at export', '', '', nInv(rep.outstanding.count), dollars(rep.outstanding.subtotalCents), dollars(rep.outstanding.taxCents), dollars(rep.outstanding.totalCents)],
  ];
  return lines.map((l) => l.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

// ---------- PDF ----------

const RED = rgb(0xb8 / 255, 0x36 / 255, 0x2f / 255);
const TXT = rgb(0x40 / 255, 0x40 / 255, 0x40 / 255);
const GREY = rgb(0.45, 0.45, 0.45);
const PINK = rgb(0xf5 / 255, 0xe8 / 255, 0xe6 / 255);
const TINT = rgb(0xfe / 255, 0xf8 / 255, 0xf7 / 255);
const LINE = rgb(0xeb / 255, 0xc4 / 255, 0xc0 / 255);
const WHITE = rgb(1, 1, 1);

export async function gstReportPdf(
  rep: GstReport,
  business: { name: string; owner: string; gstNumber: string; email: string; phone: string },
  generatedOn: string, // YYYY-MM-DD
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const fixed = new Date(Date.UTC(2000, 0, 1));
  doc.setTitle(`${rep.taxName} summary ${quarterLabel(rep.quarter, false)}`);
  doc.setAuthor(business.name);
  doc.setProducer('Timesheet');
  doc.setCreator('Timesheet');
  doc.setCreationDate(fixed);
  doc.setModificationDate(fixed);
  const reg = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const W = 612, H = 792, M = 48;
  let page!: PDFPage;
  let y = 0;

  const safe = (f: PDFFont, s: string) => [...s].map((c) => { try { f.encodeText(c); return c; } catch { return '?'; } }).join('');
  const text = (s: string, x: number, yy: number, size = 9.5, f: PDFFont = reg, color = TXT, align: 'l' | 'r' = 'l') => {
    const str = safe(f, s);
    page.drawText(str, { x: align === 'r' ? x - f.widthOfTextAtSize(str, size) : x, y: yy, size, font: f, color });
  };

  // columns: invoice, date, client, status, sales, tax, total (right edges for numbers)
  const C = { inv: M + 8, date: M + 62, client: M + 130, status: M + 232, sales: 420, tax: 488, total: W - M - 8 };
  const tableHeader = () => {
    page.drawRectangle({ x: M, y: y - 6, width: W - 2 * M, height: 20, color: RED });
    const hs = 7.5;
    text('INVOICE', C.inv, y, hs, bold, WHITE);
    text('DATE', C.date, y, hs, bold, WHITE);
    text('CLIENT', C.client, y, hs, bold, WHITE);
    text('STATUS', C.status, y, hs, bold, WHITE);
    text('SALES', C.sales, y, hs, bold, WHITE, 'r');
    text(rep.taxName.toUpperCase(), C.tax, y, hs, bold, WHITE, 'r');
    text('TOTAL', C.total, y, hs, bold, WHITE, 'r');
    y -= 22;
  };
  const newPage = (first: boolean) => {
    page = doc.addPage([W, H]);
    page.drawRectangle({ x: M, y: H - 30, width: W - 2 * M, height: 8, color: RED });
    y = H - 62;
    text(business.name, M, y, 16, bold);
    text(`${rep.taxName} Summary`, W - M, y, 16, bold, TXT, 'r');
    y -= 18;
    text([business.owner, business.gstNumber ? `${rep.taxName} #: ${business.gstNumber}` : ''].filter(Boolean).join('   ·   '), M, y, 9.5, reg, GREY);
    text(quarterLabel(rep.quarter), W - M, y, 9.5, reg, GREY, 'r');
    y -= 26;
    if (!first) tableHeader();
  };

  newPage(true);

  // summary block
  const boxTop = y + 8;
  const sumRows: [string, string, Sums, boolean][] = [
    ['All invoices issued', `${rep.all.count} invoice${rep.all.count === 1 ? '' : 's'}`, rep.all, true],
    ['   Paid in cash', `${rep.cash.count}`, rep.cash, false],
    ['   Not cash', `${rep.nonCash.count}`, rep.nonCash, false],
    ['   Unpaid at time of report', `${rep.outstanding.count}`, rep.outstanding, false],
  ];
  const boxH = 30 + sumRows.length * 18;
  page.drawRectangle({ x: M, y: boxTop - boxH, width: W - 2 * M, height: boxH, color: TINT, borderColor: LINE, borderWidth: 1 });
  y -= 10;
  text('SALES BEFORE ' + rep.taxName.toUpperCase(), 380, y, 7.5, bold, GREY, 'r');
  text(taxLabel(rep).toUpperCase(), 470, y, 7.5, bold, GREY, 'r');
  text('TOTAL INVOICED', W - M - 10, y, 7.5, bold, GREY, 'r');
  y -= 18;
  for (const [label, n, s, strong] of sumRows) {
    const f = strong ? bold : reg;
    text(label.trim(), M + 10 + (label.startsWith(' ') ? 12 : 0), y, 9.5, f);
    text(n, 240, y, 9.5, reg, GREY, 'r');
    text(formatMoney(s.subtotalCents), 380, y, 9.5, f, TXT, 'r');
    text(formatMoney(s.taxCents), 470, y, 9.5, f, TXT, 'r');
    text(formatMoney(s.totalCents), W - M - 10, y, 9.5, f, TXT, 'r');
    y -= 18;
  }
  y = boxTop - boxH - 18;
  text(`${rep.taxName} charged this quarter: ${formatMoney(rep.all.taxCents)}`, M, y, 12, bold);
  y -= 26;

  tableHeader();
  if (rep.rows.length === 0) {
    text('No invoices issued in this quarter.', C.inv, y, 9.5, reg, GREY);
    y -= 18;
  }
  rep.rows.forEach((r, i) => {
    if (y < 90) newPage(false);
    if (i % 2 === 1) page.drawRectangle({ x: M, y: y - 6, width: W - 2 * M, height: 18, color: PINK });
    text(r.number, C.inv, y);
    text(invoiceDate(r.date), C.date, y);
    const maxW = C.status - C.client - 8;
    let client = r.client;
    if (reg.widthOfTextAtSize(safe(reg, client), 9.5) > maxW) {
      while (client.length > 1 && reg.widthOfTextAtSize(safe(reg, client + '...'), 9.5) > maxW) client = client.slice(0, -1);
      client += '...';
    }
    text(client, C.client, y);
    text(r.status, C.status, y, 9.5, r.cash ? bold : reg);
    text(formatMoney(r.subtotalCents), C.sales, y, 9.5, reg, TXT, 'r');
    text(formatMoney(r.taxCents), C.tax, y, 9.5, reg, TXT, 'r');
    text(formatMoney(r.totalCents), C.total, y, 9.5, reg, TXT, 'r');
    y -= 18;
  });
  if (y < 90) newPage(false);
  page.drawLine({ start: { x: M, y: y + 10 }, end: { x: W - M, y: y + 10 }, thickness: 1, color: LINE });
  y -= 6;
  text('TOTAL', C.inv, y, 9.5, bold);
  text(formatMoney(rep.all.subtotalCents), C.sales, y, 9.5, bold, TXT, 'r');
  text(formatMoney(rep.all.taxCents), C.tax, y, 9.5, bold, TXT, 'r');
  text(formatMoney(rep.all.totalCents), C.total, y, 9.5, bold, TXT, 'r');

  // footer notes on every page
  const pages = doc.getPages();
  pages.forEach((p, i) => {
    page = p;
    text(`Invoices are counted by invoice date. Drafts are not included. Expenses and input tax credits are not tracked in this app.`, M, 40, 7.5, reg, GREY);
    text(`Generated ${invoiceDate(generatedOn)}${pages.length > 1 ? `   ·   Page ${i + 1} of ${pages.length}` : ''}`, M, 28, 7.5, reg, GREY);
    text([business.email, business.phone].filter(Boolean).join('   ·   '), W - M, 28, 7.5, reg, GREY, 'r');
  });

  return doc.save({ useObjectStreams: false });
}
