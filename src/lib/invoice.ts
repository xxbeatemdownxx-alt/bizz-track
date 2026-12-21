import { lineTitle } from './dates';
import { entryHours, formatHours } from './hours';
import { lineAmountCents, taxCents, toHundredths } from './money';
import type { Invoice, InvoiceLine, Job, TimeEntry } from './types';

/** "eagle ridge unit 50" -> "Eagle Ridge Unit 50". Notes that already have capitals are left alone. */
export function autoTitleCase(note: string): string {
  if (/[A-Z]/.test(note)) return note;
  return note.replace(/(^|[\s\-/(])([a-z])/g, (_m, pre: string, ch: string) => pre + ch.toUpperCase());
}

export function noteToLines(note: string): string[] {
  return note
    .split(/\r?\n/)
    .map((l) => autoTitleCase(l.trim()))
    .filter(Boolean);
}

/** "1 hr drive", "1.5 hrs drive" */
export function driveLabel(driveHours: number): string {
  return `${formatHours(driveHours)} ${toHundredths(driveHours) === 100 ? 'hr' : 'hrs'} drive`;
}

/** "4.5 hrs", "1 hr", "8 hrs" */
export function hoursLabel(hours: number): string {
  return `${formatHours(hours)} ${toHundredths(hours) === 100 ? 'hr' : 'hrs'}`;
}

/** Summary kept in an entry's note when its hours are split: "Eagle Ridge Unit 50 + 1828 Willow Cres" */
export function jobsSummary(jobs: Job[]): string {
  return jobs.map((j) => j.note.trim()).filter(Boolean).join(' + ');
}

/** The jobs worked in an entry: its split, or the whole entry as one job. */
function entryParts(e: TimeEntry): { lines: string[]; hundredths: number }[] {
  if (e.jobs && e.jobs.length > 0) return e.jobs.map((j) => ({ lines: noteToLines(j.note), hundredths: toHundredths(j.hours) }));
  return [{ lines: noteToLines(e.note), hundredths: toHundredths(entryHours(e, false)) }];
}

/**
 * One line per date. Entries on the same date combine (hours added, notes stacked, duplicates dropped).
 * Drive time is listed in the note and added to hours only when includeDrive is on.
 */
export function buildLines(entries: TimeEntry[], rateCents: number, includeDrive = true): InvoiceLine[] {
  const byDate = new Map<string, TimeEntry[]>();
  for (const e of [...entries].sort((a, b) => a.date.localeCompare(b.date) || a.startMinutes - b.startMinutes)) {
    const list = byDate.get(e.date) ?? [];
    list.push(e);
    byDate.set(e.date, list);
  }
  const lines: InvoiceLine[] = [];
  for (const [date, list] of byDate) {
    let hundredths = 0;
    let driveHundredths = 0;
    // jobs worked that day, same job merged; when there is more than one, each shows its hours
    const parts: { lines: string[]; hundredths: number }[] = [];
    for (const e of list) {
      hundredths += toHundredths(entryHours(e, false));
      if (e.driveHours) driveHundredths += toHundredths(e.driveHours);
      for (const p of entryParts(e)) {
        const same = parts.find((x) => x.lines.join('\n').toLowerCase() === p.lines.join('\n').toLowerCase());
        if (same) same.hundredths += p.hundredths;
        else parts.push({ ...p });
      }
    }
    const notes: string[] = [];
    if (parts.length === 1) notes.push(...parts[0].lines);
    else
      for (const p of parts) {
        const [first = 'Other', ...rest] = p.lines;
        notes.push(`${first} – ${hoursLabel(p.hundredths / 100)}`, ...rest);
      }
    if (includeDrive && driveHundredths > 0) {
      hundredths += driveHundredths;
      notes.push(driveLabel(driveHundredths / 100));
    }
    lines.push({
      title: lineTitle(date),
      noteLines: notes,
      rateCents,
      qty: hundredths / 100,
      unit: 'Hrs',
      entryIds: list.map((e) => e.id),
    });
  }
  return lines;
}

export type Totals = { subtotalCents: number; taxCents: number; totalCents: number; lineCents: number[] };

export function computeTotals(lines: InvoiceLine[], taxRate: number): Totals {
  const lineCents = lines.map((l) => lineAmountCents(l.rateCents, l.qty));
  const subtotalCents = lineCents.reduce((a, b) => a + b, 0);
  const tax = taxCents(subtotalCents, taxRate);
  return { subtotalCents, taxCents: tax, totalCents: subtotalCents + tax, lineCents };
}

/** Qty column text: "6 Hrs", "5.75 Hrs", "1 Hr", "2" (no unit). */
export function qtyLabel(qty: number, unit: InvoiceLine['unit']): string {
  let u: string = unit;
  if (unit === 'Hrs' && toHundredths(qty) === 100) u = 'Hr';
  return formatHours(qty) + (u ? ` ${u}` : '');
}

/** 148 -> "00148"; with prefix "INV" -> "INV00148" */
export function formatInvoiceNumber(n: number, prefix = ''): string {
  return prefix + String(n).padStart(5, '0');
}

/** Pull the numeric part of a number like "INV00147" -> 147. */
export function parseInvoiceNumber(s: string): number {
  const m = s.match(/(\d+)\s*$/);
  return m ? parseInt(m[1], 10) : NaN;
}

export type IncomeSummary = {
  cashCents: number; // full amount received on cash invoices
  cashCount: number;
  taxedCents: number; // full amount (incl. tax) received on non-cash paid invoices
  taxedBeforeTaxCents: number;
  taxedCount: number;
  incomeCents: number; // cash + taxed
  taxCents: number; // tax on non-cash paid invoices only
  awaitingCents: number; // sent, not yet paid
};

/** Income from invoices marked paid, split into cash and taxed (non-cash). Tax excludes cash sales. */
export function summarizeIncome(invoices: Pick<Invoice, 'lines' | 'taxRate' | 'status' | 'paidCash'>[]): IncomeSummary {
  const s: IncomeSummary = { cashCents: 0, cashCount: 0, taxedCents: 0, taxedBeforeTaxCents: 0, taxedCount: 0, incomeCents: 0, taxCents: 0, awaitingCents: 0 };
  for (const inv of invoices) {
    const t = computeTotals(inv.lines, inv.taxRate);
    if (inv.status === 'sent') s.awaitingCents += t.totalCents;
    if (inv.status !== 'paid') continue;
    if (inv.paidCash) {
      s.cashCents += t.totalCents;
      s.cashCount++;
    } else {
      s.taxedCents += t.totalCents;
      s.taxedBeforeTaxCents += t.subtotalCents;
      s.taxCents += t.taxCents;
      s.taxedCount++;
    }
  }
  s.incomeCents = s.cashCents + s.taxedCents;
  return s;
}
