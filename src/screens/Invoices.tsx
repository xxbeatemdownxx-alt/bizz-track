import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useState } from 'react';
import { Button, Card, Empty, Header, Sheet, StatusChip } from '../components/ui';
import { invoiceDate } from '../lib/dates';
import { db, deleteInvoice, getSettings, invoiceTotalCents } from '../lib/db';
import { computeTotals } from '../lib/invoice';
import { formatMoney } from '../lib/money';
import { downloadBlob, invoiceFileName, invoicePdfBytes, shareFile } from '../lib/share';
import type { Invoice, InvoiceStatus } from '../lib/types';
import { InvoiceEditor } from './InvoiceEditor';

type Mode = { kind: 'view'; id: string } | { kind: 'edit'; inv: Invoice } | { kind: 'new' } | { kind: 'dup'; inv: Invoice } | null;

export function Invoices() {
  const invoices = useLiveQuery(() => db.invoices.toArray()) ?? [];
  const clients = useLiveQuery(() => db.clients.toArray()) ?? [];
  const unbilled = useLiveQuery(() => db.entries.filter((e) => !e.invoiceId).count()) ?? 0;
  const [mode, setMode] = useState<Mode>(null);

  const sorted = useMemo(() => [...invoices].sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number)), [invoices]);
  const outstanding = invoices.filter((i) => i.status === 'sent').reduce((a, i) => a + invoiceTotalCents(i), 0);
  const clientName = (id: string) => clients.find((c) => c.id === id)?.name ?? '';

  return (
    <>
      <Header title="Invoices" right={<Button variant="ghost" onClick={() => setMode({ kind: 'new' })}>+ New</Button>} />
      <div className="max-w-xl mx-auto p-4 space-y-4">
        <Button variant="primary" size="lg" className="w-full" onClick={() => setMode({ kind: 'new' })}>
          New invoice{unbilled ? ` · ${unbilled} entr${unbilled === 1 ? 'y' : 'ies'} to bill` : ''}
        </Button>
        {outstanding > 0 && (
          <div className="text-sm px-1">
            Awaiting payment: <b className="tabular">{formatMoney(outstanding)}</b>
          </div>
        )}
        {sorted.length === 0 ? (
          <Empty>No invoices yet.</Empty>
        ) : (
          <Card className="divide-y divide-neutral-100 overflow-hidden">
            {sorted.map((inv) => (
              <button key={inv.id} onClick={() => setMode({ kind: 'view', id: inv.id })} className="w-full flex items-center gap-3 p-3 text-left active:bg-neutral-50">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-bold tabular">{inv.number}</span>
                    <StatusChip status={inv.status} />
                  </div>
                  <div className="text-sm text-neutral-500 truncate">
                    {invoiceDate(inv.date)} · {clientName(inv.clientId) || inv.billTo.name}
                  </div>
                </div>
                <div className="tabular font-bold">{formatMoney(invoiceTotalCents(inv))}</div>
              </button>
            ))}
          </Card>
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
      {mode?.kind === 'new' && <InvoiceEditor onClose={() => setMode(null)} onSaved={(inv) => setMode({ kind: 'view', id: inv.id })} />}
      {mode?.kind === 'edit' && <InvoiceEditor existing={mode.inv} onClose={() => setMode({ kind: 'view', id: mode.inv.id })} onSaved={(inv) => setMode({ kind: 'view', id: inv.id })} />}
      {mode?.kind === 'dup' && <InvoiceEditor duplicateOf={mode.inv} onClose={() => setMode(null)} onSaved={(inv) => setMode({ kind: 'view', id: inv.id })} />}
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

  const setStatus = (status: InvoiceStatus) => db.invoices.update(inv.id, { status });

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
          <StatusChip status={inv.status} />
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

      <div className="grid grid-cols-3 gap-2">
        {(['draft', 'sent', 'paid'] as InvoiceStatus[]).map((s) => (
          <Button key={s} variant={inv.status === s ? 'primary' : 'secondary'} onClick={() => setStatus(s)} className="capitalize">
            {s === 'draft' ? 'Draft' : s === 'sent' ? 'Sent' : 'Paid'}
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
