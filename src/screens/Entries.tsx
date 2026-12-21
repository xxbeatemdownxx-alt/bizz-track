import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { Button, Empty, Header, inputCls } from '../components/ui';
import { dayOfWeekShort, monthShort, parseYmd, todayYmd, weekLabel, weekStart } from '../lib/dates';
import { db } from '../lib/db';
import { entryHours, formatClock, formatHours2 } from '../lib/hours';
import { autoTitleCase } from '../lib/invoice';
import type { TimeEntry } from '../lib/types';
import { EntryEditor } from './EntryEditor';

export function EntryRow({ e, onClick, invoiceNumber }: { e: TimeEntry; onClick: () => void; invoiceNumber?: string }) {
  const { d } = parseYmd(e.date);
  return (
    <button onClick={onClick} className="w-full flex items-center gap-3 p-3 text-left active:bg-neutral-50">
      <div className="w-12 shrink-0 text-center rounded-lg bg-blush py-1">
        <div className="text-[11px] font-bold uppercase text-brand">{dayOfWeekShort(e.date)}</div>
        <div className="text-xl font-bold leading-6">{d}</div>
        <div className="text-[11px] uppercase text-neutral-500">{monthShort(e.date)}</div>
      </div>
      <div className="flex-1 min-w-0">
        <div className="text-sm text-neutral-500 tabular">
          {formatClock(e.startMinutes)} – {formatClock(e.endMinutes)}
          {e.breakMinutes ? ` · ${e.breakMinutes}m break` : ''}
        </div>
        {e.jobs?.length ? (
          <div className="space-y-0.5">
            {e.jobs.map((j, i) => (
              <div key={i} className="flex items-baseline gap-2">
                <span className="font-medium truncate">{autoTitleCase(j.note)}</span>
                <span className="text-sm text-neutral-500 tabular shrink-0">{formatHours2(j.hours)} h</span>
              </div>
            ))}
          </div>
        ) : (
          <div className="font-medium truncate">{autoTitleCase(e.note) || <span className="text-neutral-400">No note</span>}</div>
        )}
        <div className="flex gap-1 flex-wrap mt-0.5">
          {e.driveHours ? <span className="text-[11px] bg-sky-100 text-sky-800 rounded px-1.5">{formatHours2(e.driveHours)} h drive</span> : null}
          {e.durationOverrideHours != null ? <span className="text-[11px] bg-amber-100 text-amber-800 rounded px-1.5">manual total</span> : null}
          {e.invoiceId ? <span className="text-[11px] bg-green-100 text-green-800 rounded px-1.5">Invoiced {invoiceNumber ?? ''}</span> : null}
        </div>
      </div>
      <div className="tabular text-lg font-bold">{formatHours2(entryHours(e, false))}</div>
    </button>
  );
}

export function Entries() {
  const entries = useLiveQuery(() => db.entries.orderBy('date').reverse().toArray()) ?? [];
  const invoices = useLiveQuery(() => db.invoices.toArray()) ?? [];
  const clients = useLiveQuery(() => db.clients.toArray()) ?? [];
  const [clientFilter, setClientFilter] = useState('');
  const [onlyUnbilled, setOnlyUnbilled] = useState(false);
  const [editing, setEditing] = useState<Partial<TimeEntry> | null>(null);

  const invNum = useMemo(() => new Map(invoices.map((i) => [i.id, i.number])), [invoices]);
  const weeks = useMemo(() => {
    const filtered = entries.filter((e) => (!clientFilter || e.clientId === clientFilter) && (!onlyUnbilled || !e.invoiceId));
    const map = new Map<string, TimeEntry[]>();
    for (const e of filtered.sort((a, b) => b.date.localeCompare(a.date) || b.startMinutes - a.startMinutes)) {
      const w = weekStart(e.date);
      map.set(w, [...(map.get(w) ?? []), e]);
    }
    return [...map.entries()];
  }, [entries, clientFilter, onlyUnbilled]);

  return (
    <>
      <Header title="Entries" right={<Button variant="ghost" onClick={() => setEditing({ date: todayYmd() })}>+ Add</Button>} />
      <div className="max-w-xl mx-auto p-4 space-y-4">
        <div className="flex gap-2">
          {clients.length > 1 && (
            <select className={inputCls} value={clientFilter} onChange={(e) => setClientFilter(e.target.value)}>
              <option value="">All clients</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          )}
          <Button variant={onlyUnbilled ? 'primary' : 'secondary'} onClick={() => setOnlyUnbilled(!onlyUnbilled)} className="shrink-0">
            Not invoiced
          </Button>
        </div>
        {weeks.length === 0 && <Empty>No entries yet. Start the timer on the Today tab or add one with + Add.</Empty>}
        {weeks.map(([ws, list]) => {
          const total = list.reduce((a, e) => a + Math.round(entryHours(e, false) * 100), 0) / 100;
          return (
            <section key={ws}>
              <div className="flex items-baseline justify-between px-1 mb-2">
                <h2 className="text-sm font-bold text-neutral-600">{weekLabel(ws)}</h2>
                <span className="tabular text-sm font-bold">{formatHours2(total)} h</span>
              </div>
              <div className="bg-white rounded-2xl shadow-sm border border-neutral-200 divide-y divide-neutral-100 overflow-hidden">
                {list.map((e) => (
                  <EntryRow key={e.id} e={e} invoiceNumber={e.invoiceId ? invNum.get(e.invoiceId) : undefined} onClick={() => setEditing(e)} />
                ))}
              </div>
            </section>
          );
        })}
      </div>
      {editing && <EntryEditor entry={editing} onClose={() => setEditing(null)} />}
    </>
  );
}
