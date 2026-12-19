import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, DEFAULT_SETTINGS, deleteInvoice, exportBackup, importBackup, nextInvoiceNumber, saveInvoice } from './db';
import type { Invoice, TimeEntry } from './types';

const entry = (id: string, date: string): TimeEntry => ({ id, clientId: 'c1', date, startMinutes: 420, endMinutes: 780, breakMinutes: 0, note: 'Job' });
const inv = (id: string, number: string): Invoice => ({
  id, number, clientId: 'c1', date: '2026-12-19', dueText: 'On Receipt', taxName: 'GST', taxRate: 0.05, status: 'draft',
  showSignature: false, createdAt: '', billTo: { name: 'X', lines: [] },
  lines: [{ title: 'a', noteLines: [], rateCents: 4500, qty: 6, unit: 'Hrs' }],
});

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
  await db.settings.put(DEFAULT_SETTINGS);
  await db.entries.bulkPut([entry('e1', '2026-12-15'), entry('e2', '2026-12-16')]);
});

describe('invoices in the database', () => {
  it('numbers invoices and links entries', async () => {
    expect(await nextInvoiceNumber()).toBe('00148');
    await saveInvoice(inv('i1', '00148'), ['e1', 'e2'], true);
    expect(await nextInvoiceNumber()).toBe('00149');
    expect((await db.entries.get('e1'))?.invoiceId).toBe('i1');

    // editing keeps the number and releases dropped entries
    await saveInvoice(inv('i1', '00148'), ['e1'], false);
    expect(await nextInvoiceNumber()).toBe('00149');
    expect((await db.entries.get('e2'))?.invoiceId).toBeUndefined();

    await deleteInvoice('i1');
    expect((await db.entries.get('e1'))?.invoiceId).toBeUndefined();
  });

  it('backs up and restores', async () => {
    await saveInvoice(inv('i1', '00148'), ['e1'], true);
    const b = JSON.parse(JSON.stringify(await exportBackup()));
    await Promise.all(db.tables.map((t) => t.clear()));
    await importBackup(b);
    expect(await db.entries.count()).toBe(2);
    expect((await db.invoices.get('i1'))?.number).toBe('00148');
    expect(await nextInvoiceNumber()).toBe('00149');
  });
});

describe('paid in cash', () => {
  it('is paid, remembers cash, and undoes cleanly', async () => {
    const { setInvoiceState, invoiceState } = await import('./db');
    await db.invoices.put(inv('c1', '00200'));
    await setInvoiceState('c1', 'cash');
    let i = (await db.invoices.get('c1'))!;
    expect([i.status, i.paidCash, invoiceState(i)]).toEqual(['paid', true, 'cash']);
    await setInvoiceState('c1', 'paid');
    i = (await db.invoices.get('c1'))!;
    expect([i.status, i.paidCash, invoiceState(i)]).toEqual(['paid', undefined, 'paid']);
    await setInvoiceState('c1', 'cash');
    await setInvoiceState('c1', 'sent');
    i = (await db.invoices.get('c1'))!;
    expect([i.status, i.paidCash]).toEqual(['sent', undefined]);
  });
});
