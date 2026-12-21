import { describe, expect, it } from 'vitest';
import { formatHours, minutesToHours, workedMinutes, entryHours, durationMismatch, formatClock } from './hours';
import { buildLines, computeTotals, formatInvoiceNumber, qtyLabel, autoTitleCase, parseInvoiceNumber } from './invoice';
import { formatMoney, lineAmountCents, parseMoney, taxCents, formatRatePercent } from './money';
import { invoiceDate, lineTitle, weekStart } from './dates';
import type { InvoiceLine, TimeEntry } from './types';

const t = (h: number, m = 0) => h * 60 + m;

describe('hour math', () => {
  it.each([
    [t(6, 15), t(13, 0), 6.75],
    [t(8, 0), t(14, 23), 6.38],
    [t(8, 30), t(16, 20), 7.83],
    [t(8, 15), t(16, 30), 8.25],
  ])('%i to %i = %d h', (s, e, h) => {
    expect(minutesToHours(workedMinutes(s, e))).toBe(h);
  });

  it('subtracts breaks', () => {
    expect(minutesToHours(workedMinutes(t(7), t(15, 30), 30))).toBe(8);
  });

  it('flags a typed duration that does not match the times', () => {
    // logged as 7.75 for 6:15 AM to 12:29 PM
    expect(durationMismatch({ startMinutes: t(6, 15), endMinutes: t(12, 29), breakMinutes: 0 }, 7.75)).toBe(true);
    expect(durationMismatch({ startMinutes: t(6, 15), endMinutes: t(13, 0), breakMinutes: 0 }, 6.75)).toBe(false);
  });

  it('formats', () => {
    expect(formatHours(6)).toBe('6');
    expect(formatHours(5.75)).toBe('5.75');
    expect(formatHours(6.5)).toBe('6.5');
    expect(formatClock(t(13, 5))).toBe('1:05 PM');
    expect(formatClock(t(0, 0))).toBe('12:00 AM');
  });
});

describe('money', () => {
  it('rounds GST half up', () => {
    expect(taxCents(173250, 0.05)).toBe(8663);
    expect(taxCents(200250, 0.05)).toBe(10013);
  });
  it('line amount uses the rounded hours', () => {
    expect(lineAmountCents(4500, 7.83)).toBe(35235);
    expect(lineAmountCents(4500, 6.38)).toBe(28710);
  });
  it('formats and parses', () => {
    expect(formatMoney(111960)).toBe('$1,119.60');
    expect(formatMoney(-35000)).toBe('-$350.00');
    expect(formatMoney(5)).toBe('$0.05');
    expect(parseMoney('45')).toBe(4500);
    expect(parseMoney('$1,200.5')).toBe(120050);
    expect(parseMoney('-350')).toBe(-35000);
    expect(parseMoney('abc')).toBeNaN();
    expect(formatRatePercent(0.05)).toBe('5');
    expect(formatRatePercent(0.075)).toBe('7.5');
  });
});

const line = (qty: number, rateCents = 4500): InvoiceLine => ({ title: '', noteLines: [], rateCents, qty, unit: 'Hrs' });

describe('real invoices (section 9)', () => {
  const cases: [string, number[], number, number, number][] = [
    ['00142', [7.75, 8.0, 7.5, 7.75, 7.75], 174375, 8719, 183094],
    ['00143', [7.5, 8.75, 6.75, 7.5, 9.0], 177750, 8888, 186638],
    ['00144', [9.0, 7.0, 5.5, 7.83, 9.5], 174735, 8737, 183472],
    ['00145', [8.5, 8.5, 7.25, 8.5, 6.25, 1.0], 180000, 9000, 189000],
    ['00146', [7.75, 7.5, 7.0, 7.0, 7.0, 8.25], 200250, 10013, 210263],
    ['00147', [6.0, 5.75, 6.38, 6.75], 111960, 5598, 117558],
  ];
  it.each(cases)('%s', (_n, hours, sub, tax, total) => {
    const r = computeTotals(hours.map((h) => line(h)), 0.05);
    expect(r.subtotalCents).toBe(sub);
    expect(r.taxCents).toBe(tax);
    expect(r.totalCents).toBe(total);
  });
  it('00147 line amounts', () => {
    expect(computeTotals([6, 5.75, 6.38, 6.75].map((h) => line(h)), 0.05).lineCents).toEqual([27000, 25875, 28710, 30375]);
  });
  it('allows negative lines', () => {
    const r = computeTotals([line(10), { title: 'Materials credit', noteLines: [], rateCents: -35000, qty: 1, unit: '' }], 0.05);
    expect(r.subtotalCents).toBe(10000);
    expect(r.taxCents).toBe(500);
  });
});

describe('building lines from entries', () => {
  const e = (id: string, date: string, s: number, en: number, note: string, extra: Partial<TimeEntry> = {}): TimeEntry => ({
    id, clientId: 'c', date, startMinutes: s, endMinutes: en, breakMinutes: 0, note, ...extra,
  });

  it('builds invoice 00147 from time entries', () => {
    const entries = [
      e('4', '2026-12-18', t(6, 15), t(13, 0), 'Forest Creek 11'),
      e('1', '2026-12-15', t(7, 0), t(13, 0), '1828 Willow Cres'),
      e('2', '2026-12-16', t(7, 15), t(13, 0), 'eagle ridge unit 50'),
      e('3', '2026-12-17', t(8, 0), t(14, 23), 'Eagle Ridge Unit 50'),
    ];
    const lines = buildLines(entries, 4500);
    expect(lines.map((l) => l.title)).toEqual(['Tue, Dec 15, 2026', 'Wed, Dec 16, 2026', 'Thu, Dec 17, 2026', 'Fri, Dec 18, 2026']);
    expect(lines.map((l) => l.qty)).toEqual([6, 5.75, 6.38, 6.75]);
    expect(lines[1].noteLines).toEqual(['Eagle Ridge Unit 50']);
    expect(computeTotals(lines, 0.05).totalCents).toBe(117558);
  });

  it('combines entries on the same day', () => {
    const lines = buildLines([
      e('a', '2026-12-15', t(7), t(11), 'Site A'),
      e('b', '2026-12-15', t(12), t(15, 30), 'Site B'),
    ], 4500);
    expect(lines).toHaveLength(1);
    expect(lines[0].qty).toBe(7.5);
    expect(lines[0].noteLines).toEqual(['Site A – 4 hrs', 'Site B – 3.5 hrs']);
  });

  it('shows each job with its hours when a day is split', () => {
    const lines = buildLines([
      e('a', '2026-12-15', t(7), t(15, 30), '', { breakMinutes: 30, jobs: [{ note: 'eagle ridge unit 50', hours: 4.5 }, { note: '1828 Willow Cres', hours: 3.5 }] }),
    ], 4500);
    expect(lines[0]).toMatchObject({ qty: 8, noteLines: ['Eagle Ridge Unit 50 – 4.5 hrs', '1828 Willow Cres – 3.5 hrs'] });
  });

  it('merges the same job and labels one hour as "hr"', () => {
    const lines = buildLines([
      e('a', '2026-12-15', t(7), t(8), 'Forest Creek 11'),
      e('b', '2026-12-15', t(9), t(12), 'Site B'),
      e('c', '2026-12-15', t(13), t(15), 'forest creek 11'),
    ], 4500);
    expect(lines[0].noteLines).toEqual(['Forest Creek 11 – 3 hrs', 'Site B – 3 hrs']);
    expect(buildLines([e('a', '2026-12-15', t(7), t(8), 'A'), e('b', '2026-12-15', t(9), t(10), 'B')], 4500)[0].noteLines).toEqual(['A – 1 hr', 'B – 1 hr']);
  });

  it('keeps a single job plain', () => {
    expect(buildLines([e('a', '2026-12-15', t(7), t(11), 'Site A'), e('b', '2026-12-15', t(12), t(15), 'site a')], 4500)[0].noteLines).toEqual(['Site A']);
  });

  it('drive time is included or excluded per invoice', () => {
    const entries = [e('a', '2026-12-15', t(7), t(14), 'Whistler job', { driveHours: 1 })];
    expect(buildLines(entries, 4500, true)[0]).toMatchObject({ qty: 8, noteLines: ['Whistler job', '1 hr drive'] });
    expect(buildLines(entries, 4500, false)[0]).toMatchObject({ qty: 7, noteLines: ['Whistler job'] });
  });

  it('uses a duration override', () => {
    expect(entryHours(e('a', '2026-12-15', t(7), t(14), '', { durationOverrideHours: 6.5 }))).toBe(6.5);
  });
});

describe('labels', () => {
  it('qty and numbers', () => {
    expect(qtyLabel(6, 'Hrs')).toBe('6 Hrs');
    expect(qtyLabel(1, 'Hrs')).toBe('1 Hr');
    expect(qtyLabel(8.25, 'Hrs')).toBe('8.25 Hrs');
    expect(formatInvoiceNumber(148)).toBe('00148');
    expect(formatInvoiceNumber(41, 'INV')).toBe('INV00041');
    expect(parseInvoiceNumber('INV00147')).toBe(147);
  });
  it('dates', () => {
    expect(lineTitle('2026-12-15')).toBe('Tue, Dec 15, 2026');
    expect(invoiceDate('2026-12-19')).toBe('12/19/2026');
    expect(weekStart('2026-12-19')).toBe('2026-12-14');
    expect(weekStart('2026-12-14')).toBe('2026-12-14');
    expect(weekStart('2026-12-20')).toBe('2026-12-14');
  });
  it('title case', () => {
    expect(autoTitleCase('eagle ridge unit 50')).toBe('Eagle Ridge Unit 50');
    expect(autoTitleCase('1828 willow cres')).toBe('1828 Willow Cres');
    expect(autoTitleCase('St-Yves job')).toBe('St-Yves job');
  });
});

describe('income summary', () => {
  const mk = (hours: number[], status: 'draft' | 'sent' | 'paid', paidCash?: boolean) => ({ lines: hours.map((h) => line(h)), taxRate: 0.05, status, paidCash });
  it('splits cash and taxed income and leaves cash out of the tax total', async () => {
    const { summarizeIncome } = await import('./invoice');
    const s = summarizeIncome([
      mk([7.75, 8, 7.5, 7.75, 7.75], 'paid', true), // 00142: 1,830.94 cash
      mk([7.5, 8.75, 6.75, 7.5, 9], 'paid'), // 00143: 1,777.50 + 88.88
      mk([6, 5.75, 6.38, 6.75], 'sent'), // 00147 awaiting 1,175.58
      mk([1], 'draft'),
    ]);
    expect(s).toEqual({
      cashCents: 183094, cashCount: 1, taxedCents: 186638, taxedBeforeTaxCents: 177750, taxedCount: 1,
      incomeCents: 369732, taxCents: 8888, awaitingCents: 117558,
    });
  });
});

describe('punch in time', () => {
  it('uses today, or yesterday when the time is later than now', async () => {
    const { punchInDate, localDateTime } = await import('./hours');
    const now = new Date(2026, 11, 21, 9, 30);
    expect(punchInDate(7 * 60, now)).toEqual(new Date(2026, 11, 21, 7, 0));
    expect(punchInDate(9 * 60 + 30, now)).toEqual(new Date(2026, 11, 21, 9, 30));
    expect(punchInDate(22 * 60, now)).toEqual(new Date(2026, 11, 20, 22, 0));
    expect(punchInDate(22 * 60, new Date(2027, 0, 1, 1, 0))).toEqual(new Date(2026, 11, 31, 22, 0));
    expect(localDateTime('2026-12-21', 7 * 60 + 15)).toEqual(new Date(2026, 11, 21, 7, 15));
  });
});
