// Invoices issued before the app existed (00142–00147), added once on first launch after this update.
// Hours, rates and totals come from the real invoices. Job notes are known only for 00146 and 00147;
// issue dates for 00142–00145 are set to the last day worked (edit them in the app if they differ).
import { db, getSettings, uid } from './db';
import { lineTitle } from './dates';
import type { Invoice } from './types';

type Past = { number: string; date: string; lines: [string, number, string?][] };

export const PAST_INVOICES: Past[] = [
  { number: '00142', date: '2026-11-13', lines: [['2026-11-09', 7.75], ['2026-11-10', 8], ['2026-11-11', 7.5], ['2026-11-12', 7.75], ['2026-11-13', 7.75]] },
  { number: '00143', date: '2026-11-20', lines: [['2026-11-16', 7.5], ['2026-11-17', 8.75], ['2026-11-18', 6.75], ['2026-11-19', 7.5], ['2026-11-20', 9]] },
  { number: '00144', date: '2026-11-27', lines: [['2026-11-23', 9], ['2026-11-24', 7], ['2026-11-25', 5.5], ['2026-11-26', 7.83], ['2026-11-27', 9.5]] },
  { number: '00145', date: '2026-12-05', lines: [['2026-11-30', 8.5], ['2026-12-01', 8.5], ['2026-12-02', 7.25], ['2026-12-03', 8.5], ['2026-12-04', 6.25], ['2026-12-05', 1]] },
  {
    number: '00146',
    date: '2026-12-14',
    lines: [
      ['2026-12-07', 7.75, 'Brackendale'], ['2026-12-08', 7.5, 'Brackendale'], ['2026-12-09', 7, 'Brackendale'],
      ['2026-12-10', 7, 'Brackendale'], ['2026-12-11', 7, 'Brackendale'], ['2026-12-14', 8.25, 'Brackendale'],
    ],
  },
  {
    number: '00147',
    date: '2026-12-19',
    lines: [
      ['2026-12-15', 6, '1828 Willow Cres'], ['2026-12-16', 5.75, 'Eagle Ridge Unit 50'],
      ['2026-12-17', 6.38, 'Eagle Ridge Unit 50'], ['2026-12-18', 6.75, 'Forest Creek 11'],
    ],
  },
];

const CLIENT = { name: 'St-Yves Tiling', addressLines: ['P.O. Box 2373, Squamish, BC V8B 0B6'], email: 'Styvesa@gmail.com' };

export function pastInvoiceRecords(clientId: string, billTo: Invoice['billTo']): Invoice[] {
  return PAST_INVOICES.map((p) => ({
    id: `past-${p.number}`,
    number: p.number,
    clientId,
    date: p.date,
    dueText: 'On Receipt',
    lines: p.lines.map(([d, qty, note]) => ({ title: lineTitle(d), noteLines: note ? [note] : [], rateCents: 4500, qty, unit: 'Hrs' as const })),
    taxName: 'GST',
    taxRate: 0.05,
    status: 'sent',
    showSignature: false,
    createdAt: `${p.date}T12:00:00.000Z`,
    billTo,
  }));
}

/** Adds the past invoices once. Skips any number already in the app. Never runs again after the first time. */
export async function importPastInvoicesOnce(): Promise<number> {
  const s = await getSettings();
  if (s.pastInvoicesImported) return 0;
  return db.transaction('rw', db.settings, db.clients, db.invoices, async () => {
    const fresh = await getSettings();
    if (fresh.pastInvoicesImported) return 0;
    let client = await db.clients.filter((c) => c.name.trim().toLowerCase() === CLIENT.name.toLowerCase()).first();
    if (!client) {
      client = { id: uid(), ...CLIENT };
      await db.clients.put(client);
    }
    const billTo = { name: client.name, lines: [...client.addressLines, client.email].filter(Boolean) };
    const existing = new Set((await db.invoices.toArray()).map((i) => i.number.replace(/\D/g, '')));
    const toAdd = pastInvoiceRecords(client.id, billTo).filter((i) => !existing.has(i.number));
    await db.invoices.bulkPut(toAdd);
    await db.settings.put({
      ...fresh,
      pastInvoicesImported: true,
      defaults: { ...fresh.defaults, nextInvoiceNumber: Math.max(fresh.defaults.nextInvoiceNumber, 148) },
    });
    return toAdd.length;
  });
}
