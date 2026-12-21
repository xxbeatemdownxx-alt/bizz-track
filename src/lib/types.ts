export type Settings = {
  id: 'settings';
  business: {
    name: string;
    owner: string;
    phone: string;
    email: string;
    gstNumber: string;
    logoPngDataUrl: string;
    signaturePngDataUrl?: string;
  };
  payment: {
    instructions: string;
    chequePayableTo: string;
    etransferEmail: string;
  };
  defaults: {
    hourlyRateCents: number;
    taxName: string;
    taxRate: number; // 0.05
    dueText: string;
    nextInvoiceNumber: number;
    invoicePrefix: string; // '' or 'INV'
  };
  lastBackupAt?: string; // ISO timestamp
  timerNotification?: boolean; // lock-screen notification while the timer runs (default on)
  pastInvoicesImported?: boolean; // 00142–00147 added once
};

export type Client = {
  id: string;
  name: string;
  addressLines: string[];
  email: string;
  hourlyRateCents?: number;
  archived?: boolean;
};

export type TimeEntry = {
  id: string;
  clientId: string;
  date: string; // YYYY-MM-DD local
  startMinutes: number;
  endMinutes: number;
  breakMinutes: number;
  note: string;
  driveHours?: number; // shown in the note as "1 hr drive"
  durationOverrideHours?: number;
  invoiceId?: string;
  jobs?: Job[]; // hours split between jobs on this day (2 or more); note then holds a summary
};

/** Part of a day's hours spent at one job or site. */
export type Job = { note: string; hours: number };

export type InvoiceLine = {
  title: string;
  noteLines: string[];
  rateCents: number;
  qty: number; // 2 decimals
  unit: 'Hrs' | '';
  entryIds?: string[];
};

export type InvoiceStatus = 'draft' | 'sent' | 'paid';

export type Invoice = {
  id: string;
  number: string;
  clientId: string;
  date: string; // YYYY-MM-DD issue date
  dueText: string;
  lines: InvoiceLine[];
  taxName: string;
  taxRate: number;
  status: InvoiceStatus;
  paidCash?: boolean; // paid, and the payment was cash
  showSignature: boolean;
  signedDate?: string; // YYYY-MM-DD
  createdAt: string;
  // snapshot of who it was billed to, so later client edits do not change old invoices
  billTo: { name: string; lines: string[] };
};

/** Active timer, persisted so it survives the app being closed. */
export type RunningTimer = {
  id: 'timer';
  clientId: string;
  note: string;
  startedAt: string; // ISO
};

export type Expense = {
  id: string;
  date: string; // YYYY-MM-DD
  vendor: string;
  category: string;
  totalCents: number; // amount paid, including GST
  gstCents: number; // GST paid (input tax credit); 0 if none
  note: string;
  receipt?: string; // compressed JPEG data URL
  createdAt: string;
};
