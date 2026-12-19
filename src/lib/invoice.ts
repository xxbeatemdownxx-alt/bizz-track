import { lineTitle } from './dates';
import { entryHours, formatHours } from './hours';
import { lineAmountCents, taxCents, toHundredths } from './money';
import type { InvoiceLine, TimeEntry } from './types';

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
    const notes: string[] = [];
    for (const e of list) {
      hundredths += toHundredths(entryHours(e, false));
      if (e.driveHours) driveHundredths += toHundredths(e.driveHours);
      for (const n of noteToLines(e.note)) if (!notes.includes(n)) notes.push(n);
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
