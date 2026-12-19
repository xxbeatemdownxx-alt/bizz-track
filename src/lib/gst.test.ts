import { describe, expect, it } from 'vitest';
import { buildGstReport, gstReportCsv, gstReportPdf, quarterLabel, quarterOf, quarterRange } from './gst';
import type { Expense, Invoice } from './types';
import { gstIncluded, receiptFileName, sumExpenses } from './expenses';

const inv = (number: string, date: string, hours: number[], status: Invoice['status'], paidCash?: boolean): Invoice => ({
  id: number, number, clientId: 'c', date, dueText: '', taxName: 'GST', taxRate: 0.05, status, paidCash, showSignature: false, createdAt: '',
  billTo: { name: 'St-Yves Tiling', lines: [] },
  lines: hours.map((qty) => ({ title: '', noteLines: [], rateCents: 4500, qty, unit: 'Hrs' as const })),
});

describe('quarters', () => {
  it('ranges and labels', () => {
    expect(quarterOf('2026-12-19')).toEqual({ year: 2026, q: 4 });
    expect(quarterOf('2026-03-31')).toEqual({ year: 2026, q: 1 });
    expect(quarterRange({ year: 2028, q: 1 })).toEqual({ from: '2028-01-01', to: '2028-03-31' });
    expect(quarterRange({ year: 2026, q: 2 })).toEqual({ from: '2026-04-01', to: '2026-06-30' });
    expect(quarterLabel({ year: 2026, q: 4 })).toBe('Q4 2026 (Oct 1 – Dec 31, 2026)');
  });
});

describe('GST report', () => {
  const invoices = [
    inv('00142', '2026-11-13', [7.75, 8, 7.5, 7.75, 7.75], 'paid', true), // 1,743.75 + 87.19
    inv('00143', '2026-11-20', [7.5, 8.75, 6.75, 7.5, 9], 'paid'), // 1,777.50 + 88.88
    inv('00147', '2026-12-19', [6, 5.75, 6.38, 6.75], 'sent'), // 1,119.60 + 55.98
    inv('00148', '2026-12-20', [8], 'draft'), // excluded
    inv('00141', '2026-09-30', [8], 'paid'), // Q3, excluded
  ];
  const rep = buildGstReport(invoices, { year: 2026, q: 4 });

  it('includes every issued invoice in the quarter, with cash split out', () => {
    expect(rep.rows.map((r) => r.number)).toEqual(['00142', '00143', '00147']);
    expect(rep.all).toEqual({ count: 3, subtotalCents: 464085, taxCents: 23205, totalCents: 487290 });
    expect(rep.cash).toEqual({ count: 1, subtotalCents: 174375, taxCents: 8719, totalCents: 183094 });
    expect(rep.nonCash).toEqual({ count: 2, subtotalCents: 289710, taxCents: 14486, totalCents: 304196 });
    expect(rep.outstanding.totalCents).toBe(117558);
    expect(rep.rows[0].status).toBe('Paid cash');
  });

  it('exports CSV', () => {
    const csv = gstReportCsv(rep);
    expect(csv.split('\r\n')[0]).toBe('Invoice,Date,Client,Status,Sales before GST,GST,Total');
    expect(csv).toContain('00142,2026-11-13,St-Yves Tiling,Paid cash,1743.75,87.19,1830.94');
    expect(csv).toContain('Total,,,3 invoices,4640.85,232.05,4872.90');
  });

  it('renders a PDF, including an empty quarter and a long one', async () => {
    const biz = { name: 'Creative Carpentry', owner: 'Jesse Bosnjak', gstNumber: '743058356 RT0001', email: 'a@b.c', phone: '1' };
    expect((await gstReportPdf(rep, biz, '2026-12-19')).length).toBeGreaterThan(1000);
    expect((await gstReportPdf(buildGstReport([], { year: 2026, q: 1 }), biz, '2026-12-19')).length).toBeGreaterThan(1000);
    const many = Array.from({ length: 60 }, (_, i) => inv(String(i).padStart(5, '0'), '2026-10-15', [8], 'paid'));
    const big = await gstReportPdf(buildGstReport(many, { year: 2026, q: 4 }), biz, '2026-12-19');
    if (process.env.RENDER_SAMPLES) {
      const fs = await import('node:fs');
      fs.mkdirSync('out', { recursive: true });
      fs.writeFileSync('out/gst-q4.pdf', await gstReportPdf(rep, biz, '2026-12-19'));
      fs.writeFileSync('out/gst-long.pdf', big);
    }
  });
});

const exp = (date: string, vendor: string, totalCents: number, gstCents: number, receipt = true): Expense => ({
  id: date + vendor, date, vendor, category: 'Materials', totalCents, gstCents, note: '', receipt: receipt ? 'data:image/jpeg;base64,AA' : undefined, createdAt: '',
});

describe('expenses', () => {
  it('works out GST included in a total', () => {
    expect(gstIncluded(10500, 0.05)).toBe(500);
    expect(gstIncluded(4999, 0.05)).toBe(238); // 238.05
    expect(gstIncluded(1, 0.05)).toBe(0);
    expect(sumExpenses([{ totalCents: 10500, gstCents: 500 }, { totalCents: 2000, gstCents: 0 }])).toEqual({ count: 2, totalCents: 12500, gstCents: 500, beforeGstCents: 12000 });
    expect(receiptFileName({ date: '2026-12-15', vendor: 'Home Depot #7084' })).toBe('receipt_2026-12-15_Home-Depot-7084.jpg');
  });

  it('are in the GST report with net GST', async () => {
    const invoices = [inv('00147', '2026-12-19', [6, 5.75, 6.38, 6.75], 'sent')]; // GST 55.98
    const expenses = [exp('2026-12-02', 'Home Depot', 10500, 500), exp('2026-11-20', 'Petro-Canada', 8000, 381, false), exp('2026-09-30', 'Old', 1000, 48)];
    const rep = buildGstReport(invoices, { year: 2026, q: 4 }, () => '', expenses);
    expect(rep.expenses.map((e) => e.vendor)).toEqual(['Petro-Canada', 'Home Depot']);
    expect(rep.itc).toEqual({ count: 2, totalCents: 18500, gstCents: 881, beforeGstCents: 17619 });
    expect(rep.netTaxCents).toBe(5598 - 881);
    const csv = gstReportCsv(rep);
    expect(csv).toContain('2026-11-20,Petro-Canada,Materials,No,76.19,3.81,80.00');
    expect(csv).toContain('Net GST (charged minus paid),,,,,47.17,');
    const biz = { name: 'Creative Carpentry', owner: 'Jesse Bosnjak', gstNumber: '743058356 RT0001', email: 'a@b.c', phone: '1' };
    const many = Array.from({ length: 45 }, (_, i) => exp('2026-10-' + String((i % 28) + 1).padStart(2, '0'), 'Home Depot', 10500, 500, i % 3 > 0));
    const big = await gstReportPdf(buildGstReport(invoices, { year: 2026, q: 4 }, () => '', many), biz, '2026-12-19');
    expect(big.length).toBeGreaterThan(1000);
    if (process.env.RENDER_SAMPLES) {
      const fs = await import('node:fs');
      fs.writeFileSync('out/gst-exp.pdf', await gstReportPdf(rep, biz, '2026-12-19'));
      fs.writeFileSync('out/gst-exp-long.pdf', big);
    }
  });
});
