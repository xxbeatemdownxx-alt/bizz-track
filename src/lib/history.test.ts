import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, DEFAULT_SETTINGS, invoiceTotalCents, nextInvoiceNumber } from './db';
import { importPastInvoicesOnce } from './history';
import { computeTotals } from './invoice';

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
  await db.settings.put(DEFAULT_SETTINGS);
  await db.clients.put({ id: 'sty', name: 'St-Yves Tiling', addressLines: ['P.O. Box 2373, Squamish, BC V8B 0B6'], email: 'Styvesa@gmail.com' });
});

describe('past invoices', () => {
  it('match the real totals', async () => {
    expect(await importPastInvoicesOnce()).toBe(6);
    const byNum = Object.fromEntries((await db.invoices.toArray()).map((i) => [i.number, i]));
    const expected: Record<string, [number, number, number]> = {
      '00142': [174375, 8719, 183094], '00143': [177750, 8888, 186638], '00144': [174735, 8737, 183472],
      '00145': [180000, 9000, 189000], '00146': [200250, 10013, 210263], '00147': [111960, 5598, 117558],
    };
    for (const [n, [sub, tax, total]] of Object.entries(expected)) {
      const t = computeTotals(byNum[n].lines, byNum[n].taxRate);
      expect([t.subtotalCents, t.taxCents, t.totalCents]).toEqual([sub, tax, total]);
      expect(invoiceTotalCents(byNum[n])).toBe(total);
      expect(byNum[n].clientId).toBe('sty');
    }
    expect(byNum['00147'].lines[1]).toMatchObject({ title: 'Wed, Dec 16, 2026', noteLines: ['Eagle Ridge Unit 50'], qty: 5.75 });
    expect(await nextInvoiceNumber()).toBe('00148');
  });

  it('runs once and skips numbers already in the app', async () => {
    await db.invoices.put({ id: 'mine', number: '00147', clientId: 'sty', date: '2026-12-19', dueText: '', lines: [], taxName: 'GST', taxRate: 0.05, status: 'paid', showSignature: false, createdAt: '', billTo: { name: '', lines: [] } });
    expect(await importPastInvoicesOnce()).toBe(5);
    await db.invoices.delete('past-00142');
    expect(await importPastInvoicesOnce()).toBe(0);
    expect(await db.invoices.count()).toBe(5);
  });
});
