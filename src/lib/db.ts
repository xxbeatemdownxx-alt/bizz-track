import Dexie, { type EntityTable } from 'dexie';
import { computeTotals, formatInvoiceNumber, parseInvoiceNumber } from './invoice';
import type { Client, Expense, Invoice, RunningTimer, Settings, TimeEntry } from './types';

export const db = new Dexie('timesheet') as Dexie & {
  settings: EntityTable<Settings, 'id'>;
  clients: EntityTable<Client, 'id'>;
  entries: EntityTable<TimeEntry, 'id'>;
  invoices: EntityTable<Invoice, 'id'>;
  timer: EntityTable<RunningTimer, 'id'>;
  expenses: EntityTable<Expense, 'id'>;
};

db.version(1).stores({
  settings: 'id',
  clients: 'id, name',
  entries: 'id, date, clientId, invoiceId',
  invoices: 'id, number, clientId, date, status',
  timer: 'id',
});

db.version(2).stores({
  expenses: 'id, date, category',
});

export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));

export const DEFAULT_SETTINGS: Settings = {
  id: 'settings',
  business: {
    name: 'Creative Carpentry',
    owner: 'Jesse Bosnjak',
    phone: '+14167326934',
    email: 'creativecarpentryontario@gmail.com',
    gstNumber: '',
    logoPngDataUrl: '',
    signaturePngDataUrl: '',
  },
  payment: {
    instructions: 'Cash is accepted',
    chequePayableTo: 'Jesse Bosnjak',
    etransferEmail: 'creativecarpentryontario@gmail.com',
  },
  defaults: {
    hourlyRateCents: 4500,
    taxName: 'GST',
    taxRate: 0.05,
    dueText: 'On Receipt',
    nextInvoiceNumber: 148,
    invoicePrefix: '',
  },
};

async function fileToDataUrl(path: string): Promise<string> {
  try {
    const res = await fetch(path);
    if (!res.ok) return '';
    const blob = await res.blob();
    return await new Promise((resolve) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = () => resolve('');
      r.readAsDataURL(blob);
    });
  } catch {
    return '';
  }
}

/** First run: seed settings (with bundled logo and signature) and the current client. */
export async function seedIfEmpty() {
  if (await db.settings.get('settings')) return;
  const [logo, sig] = await Promise.all([fileToDataUrl('./logo.png'), fileToDataUrl('./sig.png')]);
  await db.transaction('rw', db.settings, db.clients, async () => {
    if (await db.settings.get('settings')) return;
    await db.settings.put({
      ...DEFAULT_SETTINGS,
      business: { ...DEFAULT_SETTINGS.business, logoPngDataUrl: logo, signaturePngDataUrl: sig },
    });
    if ((await db.clients.count()) === 0) {
      await db.clients.put({
        id: uid(),
        name: 'St-Yves Tiling',
        addressLines: ['P.O. Box 2373, Squamish, BC V8B 0B6'],
        email: 'Styvesa@gmail.com',
      });
    }
  });
}

export async function getSettings(): Promise<Settings> {
  return (await db.settings.get('settings')) ?? DEFAULT_SETTINGS;
}

/** What the list shows: draft, sent, paid, or paid in cash. */
export type InvoiceState = 'draft' | 'sent' | 'paid' | 'cash';

export function invoiceState(inv: Invoice): InvoiceState {
  return inv.status === 'paid' && inv.paidCash ? 'cash' : inv.status;
}

export async function setInvoiceState(id: string, state: InvoiceState) {
  await db.invoices.update(id, { status: state === 'cash' ? 'paid' : state, paidCash: state === 'cash' ? true : undefined });
}

export function invoiceTotalCents(inv: Invoice): number {
  return computeTotals(inv.lines, inv.taxRate).totalCents;
}

/** Save an invoice and point its entries at it. Entries no longer on the invoice are released. */
export async function saveInvoice(inv: Invoice, entryIds: string[], isNew: boolean) {
  await db.transaction('rw', db.invoices, db.entries, db.settings, async () => {
    if (isNew) {
      const s = await getSettings();
      const n = parseInvoiceNumber(inv.number);
      if (!Number.isNaN(n) && n >= s.defaults.nextInvoiceNumber) {
        await db.settings.put({ ...s, defaults: { ...s.defaults, nextInvoiceNumber: n + 1 } });
      }
    }
    await db.invoices.put(inv);
    const old = await db.entries.where('invoiceId').equals(inv.id).toArray();
    for (const e of old) if (!entryIds.includes(e.id)) await db.entries.update(e.id, { invoiceId: undefined });
    for (const id of entryIds) await db.entries.update(id, { invoiceId: inv.id });
  });
}

export async function deleteInvoice(id: string) {
  await db.transaction('rw', db.invoices, db.entries, async () => {
    const linked = await db.entries.where('invoiceId').equals(id).toArray();
    for (const e of linked) await db.entries.update(e.id, { invoiceId: undefined });
    await db.invoices.delete(id);
  });
}

export async function nextInvoiceNumber(): Promise<string> {
  const s = await getSettings();
  return formatInvoiceNumber(s.defaults.nextInvoiceNumber, s.defaults.invoicePrefix);
}

// ---------- Backup ----------

export type Backup = {
  app: 'timesheet';
  version: 1;
  exportedAt: string;
  settings: Settings | undefined;
  clients: Client[];
  entries: TimeEntry[];
  invoices: Invoice[];
  timer: RunningTimer[];
  expenses?: Expense[]; // with receipt photos; absent in older backups
};

export async function exportBackup(): Promise<Backup> {
  return {
    app: 'timesheet',
    version: 1,
    exportedAt: new Date().toISOString(),
    settings: await db.settings.get('settings'),
    clients: await db.clients.toArray(),
    entries: await db.entries.toArray(),
    invoices: await db.invoices.toArray(),
    timer: await db.timer.toArray(),
    expenses: await db.expenses.toArray(),
  };
}

export function validateBackup(data: unknown): Backup {
  const b = data as Backup;
  if (!b || b.app !== 'timesheet' || !Array.isArray(b.entries) || !Array.isArray(b.invoices) || !Array.isArray(b.clients)) {
    throw new Error('This file is not a Timesheet backup.');
  }
  return b;
}

/** Replaces everything on this phone with the backup. Expenses are kept if the backup predates them. */
export async function importBackup(b: Backup) {
  await db.transaction('rw', [db.settings, db.clients, db.entries, db.invoices, db.timer, db.expenses], async () => {
    if (Array.isArray(b.expenses)) {
      await db.expenses.clear();
      await db.expenses.bulkPut(b.expenses);
    }
    await Promise.all([db.settings.clear(), db.clients.clear(), db.entries.clear(), db.invoices.clear(), db.timer.clear()]);
    if (b.settings) await db.settings.put({ ...DEFAULT_SETTINGS, ...b.settings, id: 'settings' });
    await db.clients.bulkPut(b.clients);
    await db.entries.bulkPut(b.entries);
    await db.invoices.bulkPut(b.invoices);
    if (b.timer?.length) await db.timer.bulkPut(b.timer);
  });
}

export async function markBackedUp() {
  const s = await getSettings();
  await db.settings.put({ ...s, lastBackupAt: new Date().toISOString() });
}
