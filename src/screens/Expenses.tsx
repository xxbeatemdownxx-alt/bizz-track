import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useRef, useState } from 'react';
import { Button, Card, Empty, Field, Header, Input, Sheet, inputCls } from '../components/ui';
import { dayOfWeekShort, parseYmd, todayYmd } from '../lib/dates';
import { db, getSettings, uid } from '../lib/db';
import { EXPENSE_CATEGORIES, compressImage, gstIncluded, sumExpenses } from '../lib/expenses';
import { quarterLabel, quarterOf, quarterRange } from '../lib/gst';
import { formatMoney, formatRatePercent, parseMoney } from '../lib/money';
import type { Expense } from '../lib/types';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function Expenses() {
  const expenses = useLiveQuery(() => db.expenses.orderBy('date').reverse().toArray()) ?? [];
  const [editing, setEditing] = useState<Partial<Expense> | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  const [snapping, setSnapping] = useState(false);
  const snapRef = useRef<HTMLInputElement>(null);
  // Open the camera straight from the tap (iPhone only allows this inside the tap itself), then open the form with the photo.
  const onSnap = async (f?: File) => {
    if (!f) return;
    setSnapping(true);
    try {
      setEditing({ receipt: await compressImage(f) });
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setSnapping(false);
    }
  };

  const q = quarterOf(todayYmd());
  const { from, to } = quarterRange(q);
  const year = String(q.year);
  const quarterSums = useMemo(() => sumExpenses(expenses.filter((e) => e.date >= from && e.date <= to)), [expenses, from, to]);
  const yearSums = useMemo(() => sumExpenses(expenses.filter((e) => e.date.startsWith(year))), [expenses, year]);
  const missing = expenses.filter((e) => !e.receipt).length;

  const months = useMemo(() => {
    const map = new Map<string, Expense[]>();
    for (const e of [...expenses].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))) {
      const k = e.date.slice(0, 7);
      map.set(k, [...(map.get(k) ?? []), e]);
    }
    return [...map.entries()];
  }, [expenses]);

  return (
    <>
      <Header title="Expenses" right={<Button variant="ghost" onClick={() => setEditing({})}>+ Add</Button>} />
      <div className="max-w-xl mx-auto p-4 space-y-4">
        <Button variant="primary" size="lg" className="w-full" onClick={() => snapRef.current?.click()} disabled={snapping}>
          {snapping ? 'Processing photo…' : '📷 Snap a receipt'}
        </Button>
        <input ref={snapRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { onSnap(e.target.files?.[0]); e.target.value = ''; }} />

        <Card className="p-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <div className="text-xs font-bold uppercase text-neutral-500">{quarterLabel(q, false)}</div>
              <div className="text-xl font-bold tabular">{formatMoney(quarterSums.totalCents)}</div>
              <div className="text-xs text-neutral-500 tabular">GST paid {formatMoney(quarterSums.gstCents)}</div>
            </div>
            <div>
              <div className="text-xs font-bold uppercase text-neutral-500">{year}</div>
              <div className="text-xl font-bold tabular">{formatMoney(yearSums.totalCents)}</div>
              <div className="text-xs text-neutral-500 tabular">GST paid {formatMoney(yearSums.gstCents)}</div>
            </div>
          </div>
          {missing > 0 && <p className="text-xs text-amber-800 mt-3">{missing} expense{missing === 1 ? ' has' : 's have'} no receipt photo.</p>}
        </Card>

        {months.length === 0 && <Empty>No expenses yet. Tap “Snap a receipt” after you buy something for work.</Empty>}
        {months.map(([ym, list]) => {
          const s = sumExpenses(list);
          const { y, m } = parseYmd(ym + '-01');
          return (
            <section key={ym}>
              <div className="flex items-baseline justify-between px-1 mb-2">
                <h2 className="text-sm font-bold text-neutral-600">{MONTHS[m - 1]} {y}</h2>
                <span className="tabular text-sm font-bold">{formatMoney(s.totalCents)}</span>
              </div>
              <Card className="divide-y divide-neutral-100 overflow-hidden">
                {list.map((e) => (
                  <button key={e.id} onClick={() => setEditing(e)} className="w-full flex items-center gap-3 p-3 text-left active:bg-neutral-50">
                    <div className="w-12 h-12 shrink-0 rounded-lg bg-neutral-100 overflow-hidden flex items-center justify-center">
                      {e.receipt ? <img src={e.receipt} alt="" className="w-full h-full object-cover" /> : <span className="text-[10px] text-neutral-400 text-center leading-tight">No<br />receipt</span>}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="font-medium truncate">{e.vendor || e.category}</div>
                      <div className="text-sm text-neutral-500 truncate">
                        {dayOfWeekShort(e.date)} {parseYmd(e.date).d} · {e.category}
                      </div>
                    </div>
                    <div className="text-right tabular">
                      <div className="font-bold">{formatMoney(e.totalCents)}</div>
                      {e.gstCents ? <div className="text-xs text-neutral-500">GST {formatMoney(e.gstCents)}</div> : null}
                    </div>
                  </button>
                ))}
              </Card>
            </section>
          );
        })}
      </div>
      {editing && <ExpenseEditor expense={editing} onClose={() => setEditing(null)} onView={setViewing} />}
      {viewing && <ReceiptViewer src={viewing} onClose={() => setViewing(null)} />}
    </>
  );
}

export function ReceiptViewer({ src, onClose }: { src: string; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-[60] bg-black flex flex-col pt-safe pb-safe" onClick={onClose}>
      <div className="flex justify-end p-2">
        <Button variant="ghost" className="!text-white">Done</Button>
      </div>
      <div className="flex-1 overflow-auto flex items-center justify-center">
        <img src={src} alt="Receipt" className="max-w-full max-h-full object-contain" />
      </div>
    </div>
  );
}

function ExpenseEditor({ expense, onClose, onView }: { expense: Partial<Expense>; onClose: () => void; onView: (src: string) => void }) {
  const isNew = !expense.id;
  const vendors = useLiveQuery(async () => [...new Set((await db.expenses.orderBy('date').reverse().toArray()).map((e) => e.vendor).filter(Boolean))].slice(0, 40)) ?? [];
  const taxRate = useLiveQuery(async () => (await getSettings()).defaults.taxRate) ?? 0.05;

  const [receipt, setReceipt] = useState(expense.receipt ?? '');
  const [date, setDate] = useState(expense.date ?? todayYmd());
  const [vendor, setVendor] = useState(expense.vendor ?? '');
  const [category, setCategory] = useState(expense.category ?? 'Materials');
  const [total, setTotal] = useState(expense.totalCents != null ? (expense.totalCents / 100).toFixed(2) : '');
  const [gstMode, setGstMode] = useState<'auto' | 'manual' | 'none'>(
    expense.id == null ? 'auto' : expense.gstCents === 0 ? 'none' : 'manual',
  );
  const [gst, setGst] = useState(expense.gstCents ? (expense.gstCents / 100).toFixed(2) : '');
  const [note, setNote] = useState(expense.note ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const camRef = useRef<HTMLInputElement>(null);
  const libRef = useRef<HTMLInputElement>(null);

  const totalCents = parseMoney(total);
  const autoGst = Number.isNaN(totalCents) ? 0 : gstIncluded(totalCents, taxRate);
  const gstCents = gstMode === 'none' ? 0 : gstMode === 'auto' ? autoGst : parseMoney(gst);

  const onPhoto = async (f?: File) => {
    if (!f) return;
    setBusy(true);
    setError('');
    try {
      setReceipt(await compressImage(f));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    setError('');
    if (Number.isNaN(totalCents) || totalCents === 0) return setError('Enter the total you paid.');
    if (Number.isNaN(gstCents) || Math.abs(gstCents) > Math.abs(totalCents)) return setError('GST amount is not valid.');
    if (!vendor.trim() && !receipt) return setError('Add a store name or a receipt photo.');
    await db.expenses.put({
      id: expense.id ?? uid(),
      date,
      vendor: vendor.trim(),
      category,
      totalCents,
      gstCents,
      note: note.trim(),
      receipt: receipt || undefined,
      createdAt: expense.createdAt ?? new Date().toISOString(),
    });
    onClose();
  };

  const remove = async () => {
    if (!expense.id || !confirm('Delete this expense and its receipt photo?')) return;
    await db.expenses.delete(expense.id);
    onClose();
  };

  return (
    <Sheet title={isNew ? 'New Expense' : 'Edit Expense'} onClose={onClose} right={<Button variant="ghost" onClick={save} disabled={busy}>Save</Button>}>
      <Card className="p-4 space-y-3">
        {receipt ? (
          <button type="button" className="block w-full rounded-xl overflow-hidden bg-neutral-100" onClick={() => onView(receipt)}>
            <img src={receipt} alt="Receipt" className="w-full max-h-72 object-contain" />
          </button>
        ) : (
          <div className="rounded-xl border-2 border-dashed border-neutral-300 h-32 flex items-center justify-center text-neutral-500 text-sm">
            {busy ? 'Processing photo…' : 'No receipt photo yet'}
          </div>
        )}
        <div className="grid grid-cols-2 gap-2">
          <Button variant={receipt ? 'secondary' : 'primary'} onClick={() => camRef.current?.click()} disabled={busy}>📷 {receipt ? 'Retake' : 'Take photo'}</Button>
          <Button onClick={() => libRef.current?.click()} disabled={busy}>Choose photo</Button>
        </div>
        {receipt && <button type="button" className="text-sm text-red-700 underline" onClick={() => setReceipt('')}>Remove photo</button>}
        <input
          ref={camRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => { onPhoto(e.target.files?.[0]); e.target.value = ''; }}
        />
        <input ref={libRef} type="file" accept="image/*" className="hidden" onChange={(e) => { onPhoto(e.target.files?.[0]); e.target.value = ''; }} />
      </Card>

      <Card className="p-4 space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Date"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          <Field label="Total paid $"><Input inputMode="decimal" value={total} placeholder="0.00" onChange={(e) => setTotal(e.target.value)} /></Field>
        </div>
        <Field label="Store / vendor">
          <Input list="vendor-suggestions" value={vendor} placeholder="e.g. Home Depot" onChange={(e) => setVendor(e.target.value)} />
          <datalist id="vendor-suggestions">{vendors.map((v) => <option key={v} value={v} />)}</datalist>
        </Field>
        <Field label="Category">
          <select className={inputCls} value={category} onChange={(e) => setCategory(e.target.value)}>
            {[...new Set([...EXPENSE_CATEGORIES, category])].map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </Field>
        <Field label="GST paid">
          <div className="grid grid-cols-3 gap-1 mb-2">
            {(['auto', 'manual', 'none'] as const).map((m) => (
              <Button key={m} variant={gstMode === m ? 'primary' : 'secondary'} className="!px-2 text-sm" onClick={() => { setGstMode(m); if (m === 'manual' && !gst) setGst((autoGst / 100).toFixed(2)); }}>
                {m === 'auto' ? `${formatRatePercent(taxRate)}% incl.` : m === 'manual' ? 'Enter amount' : 'No GST'}
              </Button>
            ))}
          </div>
          {gstMode === 'manual' ? (
            <Input inputMode="decimal" value={gst} onChange={(e) => setGst(e.target.value)} />
          ) : (
            <div className="text-sm text-neutral-600 tabular">{gstMode === 'auto' ? `GST included: ${formatMoney(autoGst)}` : 'No GST on this purchase.'}</div>
          )}
        </Field>
        <Field label="Note (optional)">
          <Input value={note} placeholder="e.g. trim for Eagle Ridge Unit 50" onChange={(e) => setNote(e.target.value)} />
        </Field>
      </Card>

      {error && <p className="text-red-700 text-sm font-medium">{error}</p>}
      <Button variant="primary" size="lg" className="w-full" onClick={save} disabled={busy}>Save expense</Button>
      {!isNew && <Button variant="danger" className="w-full" onClick={remove}>Delete expense</Button>}
    </Sheet>
  );
}
