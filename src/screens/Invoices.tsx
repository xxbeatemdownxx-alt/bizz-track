import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Card, Empty, Header, Sheet, StatusChip } from '../components/ui';
import { invoiceDate } from '../lib/dates';
import { db, deleteInvoice, getSettings, invoiceState, invoiceTotalCents, setInvoiceState, type InvoiceState } from '../lib/db';
import { computeTotals, summarizeIncome } from '../lib/invoice';
import { formatMoney } from '../lib/money';
import { downloadBlob, invoiceFileName, invoicePdfBytes, shareFile } from '../lib/share';
import type { Invoice } from '../lib/types';
import { InvoiceEditor } from './InvoiceEditor';
import { SwipeRow } from '../components/SwipeRow';
import { GstReport } from './GstReport';

type Mode = { kind: 'gst' } | { kind: 'view'; id: string } | { kind: 'edit'; inv: Invoice } | { kind: 'new' } | { kind: 'dup'; inv: Invoice } | null;

export function Invoices() {
  const invoices = useLiveQuery(() => db.invoices.toArray()) ?? [];
  const clients = useLiveQuery(() => db.clients.toArray()) ?? [];
  const unbilled = useLiveQuery(() => db.entries.filter((e) => !e.invoiceId).count()) ?? 0;
  const [mode, setMode] = useState<Mode>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  const sorted = useMemo(() => [...invoices].sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number)), [invoices]);
  const clientName = (id: string) => clients.find((c) => c.id === id)?.name ?? '';

  return (
    <>
      <Header title="Invoices" right={<Button variant="ghost" onClick={() => setMode({ kind: 'new' })}>+ New</Button>} />
      <div className="max-w-xl mx-auto p-4 space-y-4">
        <Button variant="primary" size="lg" className="w-full" onClick={() => setMode({ kind: 'new' })}>
          New invoice{unbilled ? ` · ${unbilled} entr${unbilled === 1 ? 'y' : 'ies'} to bill` : ''}
        </Button>
        {invoices.length > 0 && <IncomeCard invoices={invoices} onGstReport={() => setMode({ kind: 'gst' })} />}
        {sorted.length === 0 ? (
          <Empty>No invoices yet.</Empty>
        ) : (
          <>
            <Card className="divide-y divide-neutral-100 overflow-hidden">
              {sorted.map((inv) => (
                <SwipeRow
                  key={inv.id}
                  open={openId === inv.id}
                  onOpenChange={(o) => setOpenId(o ? inv.id : null)}
                  actionsWidth={246}
                  onTap={() => setMode({ kind: 'view', id: inv.id })}
                  actions={<StatusActions inv={inv} onDone={() => setOpenId(null)} />}
                >
                  <div className="flex items-center gap-3 p-3">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-bold tabular">{inv.number}</span>
                        <StatusChip status={invoiceState(inv)} />
                      </div>
                      <div className="text-sm text-neutral-500 truncate">
                        {invoiceDate(inv.date)} · {clientName(inv.clientId) || inv.billTo.name}
                      </div>
                    </div>
                    <div className="tabular font-bold">{formatMoney(invoiceTotalCents(inv))}</div>
                  </div>
                </SwipeRow>
              ))}
            </Card>
            <p className="text-xs text-neutral-500 text-center">Swipe right on an invoice to mark it sent, paid or paid in cash.</p>
          </>
        )}
      </div>

      {mode?.kind === 'view' && (
        <InvoiceView
          id={mode.id}
          onClose={() => setMode(null)}
          onEdit={(inv) => setMode({ kind: 'edit', inv })}
          onDuplicate={(inv) => setMode({ kind: 'dup', inv })}
        />
      )}
      {mode?.kind === 'gst' && <GstReport onClose={() => setMode(null)} />}
      {mode?.kind === 'new' && <InvoiceEditor onClose={() => setMode(null)} onSaved={(inv) => setMode({ kind: 'view', id: inv.id })} />}
      {mode?.kind === 'edit' && <InvoiceEditor existing={mode.inv} onClose={() => setMode({ kind: 'view', id: mode.inv.id })} onSaved={(inv) => setMode({ kind: 'view', id: inv.id })} />}
      {mode?.kind === 'dup' && <InvoiceEditor duplicateOf={mode.inv} onClose={() => setMode(null)} onSaved={(inv) => setMode({ kind: 'view', id: inv.id })} />}
    </>
  );
}

/** Overall income from paid invoices: cash, taxed (non-cash), and tax excluding cash sales. */
function IncomeCard({ invoices, onGstReport }: { invoices: Invoice[]; onGstReport: () => void }) {
  const years = useMemo(() => [...new Set(invoices.map((i) => i.date.slice(0, 4)))].sort().reverse(), [invoices]);
  const [period, setPeriod] = useState<string>('all');
  const s = useMemo(() => summarizeIncome(period === 'all' ? invoices : invoices.filter((i) => i.date.startsWith(period))), [invoices, period]);
  const taxName = invoices[0]?.taxName || 'GST';
  const Row = ({ label, sub, value, strong }: { label: string; sub?: string; value: number; strong?: boolean }) => (
    <div className="flex items-baseline justify-between gap-3">
      <div className="min-w-0">
        <div className={strong ? 'font-bold' : ''}>{label}</div>
        {sub && <div className="text-xs text-neutral-500">{sub}</div>}
      </div>
      <div className={`tabular ${strong ? 'text-lg font-bold' : 'font-semibold'}`}>{formatMoney(value)}</div>
    </div>
  );
  const plural = (n: number) => `${n} invoice${n === 1 ? '' : 's'}`;
  return (
    <Card className="p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-bold">Income</h2>
        <div className="flex gap-1 overflow-x-auto">
          {['all', ...years].map((y) => (
            <button
              key={y}
              type="button"
              onClick={() => setPeriod(y)}
              className={`px-3 min-h-9 rounded-full text-sm font-semibold whitespace-nowrap ${period === y ? 'bg-brand text-white' : 'bg-neutral-100 text-neutral-600'}`}
            >
              {y === 'all' ? 'All time' : y}
            </button>
          ))}
        </div>
      </div>
      <Row label="Cash" sub={plural(s.cashCount)} value={s.cashCents} />
      <Row label="Taxed (not cash)" sub={`${plural(s.taxedCount)} · ${formatMoney(s.taxedBeforeTaxCents)} before ${taxName}`} value={s.taxedCents} />
      <div className="border-t border-neutral-200 pt-3 space-y-3">
        <Row label="Overall income" value={s.incomeCents} strong />
        <Row label={`${taxName} total`} sub="Not including cash sales" value={s.taxCents} strong />
      </div>
      {s.awaitingCents > 0 && (
        <div className="flex justify-between text-sm bg-amber-50 rounded-xl px-3 py-2">
          <span>Awaiting payment</span>
          <b className="tabular">{formatMoney(s.awaitingCents)}</b>
        </div>
      )}
      <p className="text-xs text-neutral-500">Counts invoices marked Paid or Paid cash.</p>
      <Button className="w-full" onClick={onGstReport}>Quarterly GST report for accountant</Button>
    </Card>
  );
}

/** Sent, Paid and Cash buttons revealed by swiping. Tapping the current status undoes it. */
function StatusActions({ inv, onDone }: { inv: Invoice; onDone: () => void }) {
  const touch = useRef<{ x: number; y: number } | null>(null);
  const state = invoiceState(inv);
  const set = async (next: InvoiceState) => {
    await setInvoiceState(inv.id, next);
    onDone();
  };
  // Act on the finger lifting, so a quick tap right after the swipe is never lost; onClick covers mouse and keyboard.
  const press = (next: InvoiceState) => ({
    onClick: () => set(next),
    onTouchStart: (e: React.TouchEvent) => {
      touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    },
    onTouchEnd: (e: React.TouchEvent) => {
      const t = e.changedTouches[0];
      if (touch.current && Math.abs(t.clientX - touch.current.x) < 10 && Math.abs(t.clientY - touch.current.y) < 10) {
        e.preventDefault(); // stops the follow-up click from firing a second time
        set(next);
      }
      touch.current = null;
    },
  });
  const btn = 'flex-1 flex flex-col items-center justify-center text-white font-bold text-sm leading-tight';
  const undo = <span className="text-[10px] font-medium opacity-80">tap to undo</span>;
  return (
    <>
      <button type="button" className={`${btn} ${state === 'sent' ? 'bg-amber-700' : 'bg-amber-500'}`} {...press(state === 'sent' ? 'draft' : 'sent')}>
        <span className="text-lg">{state === 'sent' ? '✓' : '➤'}</span>
        Sent
        {state === 'sent' && undo}
      </button>
      <button type="button" className={`${btn} ${state === 'paid' ? 'bg-green-800' : 'bg-green-600'}`} {...press(state === 'paid' ? 'sent' : 'paid')}>
        <span className="text-lg">{state === 'paid' ? '✓' : '$'}</span>
        Paid
        {state === 'paid' && undo}
      </button>
      <button type="button" className={`${btn} ${state === 'cash' ? 'bg-emerald-950' : 'bg-emerald-800'}`} {...press(state === 'cash' ? 'sent' : 'cash')}>
        <span className="text-lg">{state === 'cash' ? '✓' : '💵'}</span>
        Cash
        {state === 'cash' && undo}
      </button>
    </>
  );
}

function InvoiceView({ id, onClose, onEdit, onDuplicate }: { id: string; onClose: () => void; onEdit: (i: Invoice) => void; onDuplicate: (i: Invoice) => void }) {
  const inv = useLiveQuery(() => db.invoices.get(id), [id]);
  const settings = useLiveQuery(() => db.settings.get('settings'));
  const [pdf, setPdf] = useState<Uint8Array | null>(null);
  const [url, setUrl] = useState('');
  const [msg, setMsg] = useState('');

  useEffect(() => {
    if (!inv || !settings) return;
    let cancelled = false;
    let u = '';
    invoicePdfBytes(inv, settings).then((bytes) => {
      if (cancelled) return;
      setPdf(bytes);
      u = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }));
      setUrl(u);
    });
    return () => {
      cancelled = true;
      if (u) URL.revokeObjectURL(u);
    };
  }, [inv, settings]);

  if (!inv) return null;
  const totals = computeTotals(inv.lines, inv.taxRate);

  const setStatus = (s: InvoiceState) => setInvoiceState(inv.id, s);

  const share = async () => {
    const bytes = pdf ?? (await invoicePdfBytes(inv, await getSettings()));
    const r = await shareFile(bytes, invoiceFileName(inv), 'application/pdf', `Invoice ${inv.number}`);
    if (r === 'shared' && inv.status === 'draft') {
      if (confirm('Mark this invoice as sent?')) await setStatus('sent');
    }
    if (r === 'downloaded') setMsg('PDF downloaded.');
  };

  const remove = async () => {
    if (!confirm(`Delete invoice ${inv.number}? Its entries become un-invoiced again.`)) return;
    await deleteInvoice(inv.id);
    onClose();
  };

  return (
    <Sheet title={`Invoice ${inv.number}`} onClose={onClose} right={<Button variant="ghost" onClick={() => onEdit(inv)}>Edit</Button>}>
      <Card className="p-4 space-y-1">
        <div className="flex items-center justify-between">
          <span className="font-bold">{inv.billTo.name}</span>
          <StatusChip status={invoiceState(inv)} />
        </div>
        <div className="text-sm text-neutral-500">
          {invoiceDate(inv.date)} · {inv.lines.length} line{inv.lines.length === 1 ? '' : 's'}
        </div>
        <div className="text-2xl font-bold tabular pt-1">CAD {formatMoney(totals.totalCents)}</div>
        <div className="text-xs text-neutral-500 tabular">
          Subtotal {formatMoney(totals.subtotalCents)} + {inv.taxName} {formatMoney(totals.taxCents)}
        </div>
      </Card>

      <div className="grid grid-cols-2 gap-2">
        <Button variant="primary" size="lg" onClick={share} disabled={!pdf}>Share PDF</Button>
        <Button size="lg" onClick={() => pdf && downloadBlob(new Blob([pdf as BlobPart], { type: 'application/pdf' }), invoiceFileName(inv))} disabled={!pdf}>
          Save PDF
        </Button>
      </div>
      {msg && <p className="text-sm text-neutral-500">{msg}</p>}

      <div className="grid grid-cols-4 gap-2">
        {(['draft', 'sent', 'paid', 'cash'] as InvoiceState[]).map((s) => (
          <Button key={s} variant={invoiceState(inv) === s ? 'primary' : 'secondary'} onClick={() => setStatus(s)} className="!px-2">
            {s === 'draft' ? 'Draft' : s === 'sent' ? 'Sent' : s === 'paid' ? 'Paid' : 'Paid cash'}
          </Button>
        ))}
      </div>

      {url ? (
        <div className="rounded-2xl overflow-hidden border border-neutral-200 bg-white">
          <iframe title="Invoice PDF" src={url} className="w-full" style={{ height: '75vh' }} />
          <a href={url} target="_blank" rel="noreferrer" className="block text-center text-sm text-brand underline py-2">Open full screen</a>
        </div>
      ) : (
        <div className="text-center text-neutral-500 py-8">Building PDF…</div>
      )}

      <div className="grid grid-cols-2 gap-2">
        <Button onClick={() => onDuplicate(inv)}>Duplicate</Button>
        <Button variant="danger" onClick={remove}>Delete</Button>
      </div>
    </Sheet>
  );
}
