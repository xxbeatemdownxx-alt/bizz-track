import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useState } from 'react';
import { Button, Card, Field, Input, Sheet, Toggle, inputCls } from '../components/ui';
import { addDays, lineTitle, todayYmd } from '../lib/dates';
import { db, nextInvoiceNumber, saveInvoice, uid } from '../lib/db';
import { entryHours, formatClock, formatHours, formatHours2 } from '../lib/hours';
import { autoTitleCase, buildLines, computeTotals } from '../lib/invoice';
import { formatMoney, formatRatePercent, parseMoney } from '../lib/money';
import type { Invoice, InvoiceLine, TimeEntry } from '../lib/types';

type DraftLine = { key: string; title: string; notes: string; rate: string; qty: string; unit: InvoiceLine['unit']; entryIds?: string[] };

const toDraft = (l: InvoiceLine): DraftLine => ({
  key: uid(),
  title: l.title,
  notes: l.noteLines.join('\n'),
  rate: (l.rateCents / 100).toFixed(2),
  qty: formatHours(l.qty),
  unit: l.unit,
  entryIds: l.entryIds,
});

function fromDraft(d: DraftLine): InvoiceLine | string {
  const rateCents = parseMoney(d.rate);
  if (Number.isNaN(rateCents)) return `Rate "${d.rate}" is not a dollar amount.`;
  const qty = Number(d.qty);
  if (!Number.isFinite(qty) || d.qty.trim() === '') return `Qty "${d.qty}" is not a number.`;
  if (!d.title.trim()) return 'Every line needs a title.';
  return {
    title: d.title.trim(),
    noteLines: d.notes.split('\n').map((s) => s.trim()).filter(Boolean),
    rateCents,
    qty: Math.round(qty * 100) / 100,
    unit: d.unit,
    entryIds: d.entryIds,
  };
}

export function InvoiceEditor({ existing, duplicateOf, onClose, onSaved }: { existing?: Invoice; duplicateOf?: Invoice; onClose: () => void; onSaved: (inv: Invoice) => void }) {
  const settings = useLiveQuery(() => db.settings.get('settings'));
  const clients = useLiveQuery(() => db.clients.filter((c) => !c.archived || c.id === existing?.clientId).toArray()) ?? [];
  const loadedEntries = useLiveQuery(() => db.entries.toArray());
  const allEntries = useMemo(() => loadedEntries ?? [], [loadedEntries]);

  const base = existing ?? duplicateOf;
  const [step, setStep] = useState<'pick' | 'lines'>(base ? 'lines' : 'pick');
  const [clientId, setClientId] = useState(base?.clientId ?? '');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [selected, setSelected] = useState<Set<string> | null>(null);
  const [includeDrive, setIncludeDrive] = useState(true);
  const [lines, setLines] = useState<DraftLine[]>(() => (base ? base.lines.map((l) => toDraft(duplicateOf ? { ...l, entryIds: undefined } : l)) : []));
  const [number, setNumber] = useState(existing?.number ?? '');
  const [date, setDate] = useState(existing?.date ?? todayYmd());
  const [due, setDue] = useState(base?.dueText ?? '');
  const [showSig, setShowSig] = useState(base?.showSignature ?? false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const client = clients.find((c) => c.id === clientId) ?? clients[0];
  const rateCents = client?.hourlyRateCents ?? settings?.defaults.hourlyRateCents ?? 4500;
  const taxRate = existing?.taxRate ?? duplicateOf?.taxRate ?? settings?.defaults.taxRate ?? 0.05;
  const taxName = existing?.taxName ?? duplicateOf?.taxName ?? settings?.defaults.taxName ?? 'GST';

  useEffect(() => {
    if (!number && !existing) nextInvoiceNumber().then(setNumber);
    if (!due && settings) setDue(settings.defaults.dueText);
  }, [settings, number, due, existing]);

  // Entries this invoice can use: not invoiced, or already on this invoice.
  const available = useMemo(
    () => allEntries.filter((e) => client && e.clientId === client.id && (!e.invoiceId || e.invoiceId === existing?.id)),
    [allEntries, client, existing?.id],
  );

  // Default date range: all un-invoiced entries for this client.
  useEffect(() => {
    if (step !== 'pick' || from || !client || !loadedEntries) return;
    const dates = available.map((e) => e.date).sort();
    if (dates.length) {
      setFrom(dates[0]);
      setTo(dates[dates.length - 1]);
    } else {
      setFrom(addDays(todayYmd(), -6));
      setTo(todayYmd());
    }
  }, [available, step, from, client, loadedEntries]);

  const inRange = available.filter((e) => (!from || e.date >= from) && (!to || e.date <= to)).sort((a, b) => a.date.localeCompare(b.date) || a.startMinutes - b.startMinutes);
  const isChecked = (e: TimeEntry) => (selected ? selected.has(e.id) : true);
  const chosen = inRange.filter(isChecked);
  const driveEntries = chosen.filter((e) => e.driveHours);
  const driveTotal = driveEntries.reduce((a, e) => a + Math.round((e.driveHours ?? 0) * 100), 0) / 100;

  const toggle = (id: string) => {
    const s = new Set(selected ?? inRange.map((e) => e.id));
    if (s.has(id)) s.delete(id);
    else s.add(id);
    setSelected(s);
  };

  const goToLines = () => {
    if (chosen.length === 0 && !confirm('No entries selected. Continue with an empty invoice to add lines by hand?')) return;
    setLines(buildLines(chosen, rateCents, includeDrive).map(toDraft));
    setStep('lines');
  };

  const parsed = lines.map(fromDraft);
  const validLines = parsed.filter((l): l is InvoiceLine => typeof l !== 'string');
  const totals = computeTotals(validLines, taxRate);

  const updateLine = (key: string, patch: Partial<DraftLine>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const save = async () => {
    setError('');
    const bad = parsed.find((l) => typeof l === 'string');
    if (bad) return setError(bad as string);
    if (!client) return setError('Pick a client.');
    if (!number.trim()) return setError('Invoice number is required.');
    const clash = await db.invoices.where('number').equals(number.trim()).first();
    if (clash && clash.id !== existing?.id) return setError(`Invoice ${number} already exists. Use a different number.`);
    setSaving(true);
    const inv: Invoice = {
      id: existing?.id ?? uid(),
      number: number.trim(),
      clientId: client.id,
      date,
      dueText: due,
      lines: validLines,
      taxName,
      taxRate,
      status: existing?.status ?? 'draft',
      paidCash: existing?.paidCash,
      showSignature: showSig,
      signedDate: showSig ? date : undefined,
      createdAt: existing?.createdAt ?? new Date().toISOString(),
      billTo:
        existing && existing.clientId === client.id
          ? existing.billTo
          : { name: client.name, lines: [...client.addressLines, client.email].filter(Boolean) },
    };
    const entryIds = validLines.flatMap((l) => l.entryIds ?? []);
    await saveInvoice(inv, entryIds, !existing);
    setSaving(false);
    onSaved(inv);
  };

  const title = existing ? `Edit ${existing.number}` : 'New Invoice';

  if (step === 'pick') {
    return (
      <Sheet title={title} onClose={onClose}>
        <Card className="p-4 space-y-4">
          {clients.length > 1 && (
            <Field label="Client">
              <select className={inputCls} value={client?.id ?? ''} onChange={(e) => { setClientId(e.target.value); setFrom(''); setSelected(null); }}>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </Field>
          )}
          {clients.length === 1 && <div className="font-semibold">Bill to {client?.name}</div>}
          <div className="grid grid-cols-2 gap-3">
            <Field label="From">
              <Input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setSelected(null); }} />
            </Field>
            <Field label="To">
              <Input type="date" value={to} onChange={(e) => { setTo(e.target.value); setSelected(null); }} />
            </Field>
          </div>
        </Card>

        <div className="flex items-baseline justify-between px-1">
          <h2 className="font-bold">Entries to bill</h2>
          <span className="text-sm tabular">
            {chosen.length} selected · {formatHours2(chosen.reduce((a, e) => a + Math.round(entryHours(e, includeDrive) * 100), 0) / 100)} h
          </span>
        </div>
        <Card className="divide-y divide-neutral-100 overflow-hidden">
          {inRange.length === 0 && <div className="p-4 text-sm text-neutral-500">No un-invoiced entries in this date range.</div>}
          {inRange.map((e) => (
            <label key={e.id} className="flex items-center gap-3 p-3 active:bg-neutral-50">
              <input type="checkbox" className="w-6 h-6 accent-brand" checked={isChecked(e)} onChange={() => toggle(e.id)} />
              <div className="flex-1 min-w-0">
                <div className="font-medium">{lineTitle(e.date)}</div>
                <div className="text-sm text-neutral-500 truncate">
                  {formatClock(e.startMinutes)} – {formatClock(e.endMinutes)} · {autoTitleCase(e.note)}
                  {e.driveHours ? ` · ${formatHours(e.driveHours)} h drive` : ''}
                </div>
              </div>
              <div className="tabular font-bold">{formatHours2(entryHours(e, false))}</div>
            </label>
          ))}
        </Card>

        {driveEntries.length > 0 && (
          <Card className="p-4 border-sky-300 bg-sky-50">
            <Toggle
              checked={includeDrive}
              onChange={setIncludeDrive}
              label={`Bill drive time? (${formatHours(driveTotal)} h on ${driveEntries.length} day${driveEntries.length > 1 ? 's' : ''})`}
              hint={includeDrive ? 'Drive hours are added to the day and shown as "1 hr drive".' : 'Drive time is left off this invoice.'}
            />
          </Card>
        )}

        <Button variant="primary" size="lg" className="w-full" onClick={goToLines} disabled={!client}>
          Next: review lines
        </Button>
      </Sheet>
    );
  }

  return (
    <Sheet title={title} onClose={onClose} right={<Button variant="ghost" onClick={save} disabled={saving}>Save</Button>}>
      <Card className="p-4 space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Invoice #">
            <Input value={number} onChange={(e) => setNumber(e.target.value)} />
          </Field>
          <Field label="Date">
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
        </div>
        <Field label="Due">
          <Input value={due} onChange={(e) => setDue(e.target.value)} />
        </Field>
        {clients.length > 1 && (
          <Field label="Client">
            <select className={inputCls} value={client?.id ?? ''} onChange={(e) => setClientId(e.target.value)}>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </Field>
        )}
        <Toggle checked={showSig} onChange={setShowSig} label="Add signature" hint="Prints your signature and DATE SIGNED." />
      </Card>

      <div className="flex items-center justify-between px-1">
        <h2 className="font-bold">Lines</h2>
        {!duplicateOf && (
          <Button variant="ghost" onClick={() => { if (confirm('Go back to picking entries? Line edits will be replaced.')) { setSelected(existing ? new Set(lines.flatMap((l) => l.entryIds ?? [])) : null); setStep('pick'); } }}>
            Change entries
          </Button>
        )}
      </div>

      {lines.map((l, i) => {
        const p = parsed[i];
        const amt = typeof p === 'string' ? null : computeTotals([p], 0).subtotalCents;
        return (
          <Card key={l.key} className={`p-4 space-y-3 ${i % 2 ? 'bg-tint' : ''}`}>
            <Input value={l.title} className="font-bold" placeholder="Title, e.g. Tue, Dec 15, 2026" onChange={(e) => updateLine(l.key, { title: e.target.value })} />
            <textarea
              className={`${inputCls} min-h-16`}
              rows={Math.max(1, l.notes.split('\n').length)}
              value={l.notes}
              placeholder="Note (one per line)"
              onChange={(e) => updateLine(l.key, { notes: e.target.value })}
            />
            <div className="grid grid-cols-3 gap-2">
              <Field label="Rate $">
                <Input inputMode="decimal" value={l.rate} onChange={(e) => updateLine(l.key, { rate: e.target.value })} />
              </Field>
              <Field label="Qty">
                <Input inputMode="decimal" value={l.qty} onChange={(e) => updateLine(l.key, { qty: e.target.value })} />
              </Field>
              <Field label="Unit">
                <select className={inputCls} value={l.unit} onChange={(e) => updateLine(l.key, { unit: e.target.value as DraftLine['unit'] })}>
                  <option value="Hrs">Hrs</option>
                  <option value="">none</option>
                </select>
              </Field>
            </div>
            <div className="flex items-center justify-between">
              <button className="text-sm text-red-700 underline" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}>Remove line</button>
              <span className="tabular font-bold">{amt === null ? <span className="text-red-700 text-sm">{p as string}</span> : formatMoney(amt)}</span>
            </div>
          </Card>
        );
      })}
      <Button
        className="w-full"
        onClick={() => setLines((ls) => [...ls, { key: uid(), title: '', notes: '', rate: '0.00', qty: '1', unit: '' }])}
      >
        + Add extra line (materials, credit…)
      </Button>
      <p className="text-xs text-neutral-500 px-1">For a credit, enter a negative rate such as -350.</p>

      <Card className="p-4 space-y-2 tabular">
        <div className="flex justify-between"><span>Subtotal</span><span>{formatMoney(totals.subtotalCents)}</span></div>
        <div className="flex justify-between"><span>{taxName} ({formatRatePercent(taxRate)}%)</span><span>{formatMoney(totals.taxCents)}</span></div>
        <div className="flex justify-between text-lg font-bold border-t border-neutral-200 pt-2"><span>Balance due</span><span>CAD {formatMoney(totals.totalCents)}</span></div>
      </Card>

      {error && <p className="text-red-700 text-sm font-medium">{error}</p>}
      <Button variant="primary" size="lg" className="w-full" onClick={save} disabled={saving}>
        {existing ? 'Save changes' : 'Create invoice'}
      </Button>
    </Sheet>
  );
}
