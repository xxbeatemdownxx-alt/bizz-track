import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { Button, Card, Sheet, inputCls } from '../components/ui';
import { invoiceDate, todayYmd } from '../lib/dates';
import { db, getSettings } from '../lib/db';
import { buildGstReport, gstReportCsv, gstReportPdf, quarterLabel, quarterOf, taxLabel, type Quarter, type Sums } from '../lib/gst';
import { formatMoney } from '../lib/money';
import { shareFile } from '../lib/share';

const key = (q: Quarter) => `${q.year}-Q${q.q}`;
const parseKey = (k: string): Quarter => ({ year: parseInt(k.slice(0, 4), 10), q: parseInt(k.slice(-1), 10) as Quarter['q'] });

export function GstReport({ onClose }: { onClose: () => void }) {
  const invoices = useLiveQuery(() => db.invoices.toArray()) ?? [];
  const clients = useLiveQuery(() => db.clients.toArray()) ?? [];
  const [msg, setMsg] = useState('');

  // Quarters with issued invoices, plus the current quarter, newest first.
  const quarters = useMemo(() => {
    const set = new Set<string>([key(quarterOf(todayYmd()))]);
    for (const i of invoices) if (i.status !== 'draft') set.add(key(quarterOf(i.date)));
    return [...set].sort().reverse();
  }, [invoices]);
  const [selected, setSelected] = useState('');
  const current = selected || quarters[0];
  const quarter = parseKey(current);

  const rep = useMemo(
    () => buildGstReport(invoices, quarter, (id) => clients.find((c) => c.id === id)?.name ?? ''),
    [invoices, clients, current],
  );
  const fileBase = `GST_${quarter.year}_Q${quarter.q}`;

  const sharePdf = async () => {
    const s = await getSettings();
    const bytes = await gstReportPdf(rep, s.business, todayYmd());
    const r = await shareFile(bytes, `${fileBase}.pdf`, 'application/pdf', `GST summary ${quarterLabel(quarter, false)}`);
    if (r === 'downloaded') setMsg('PDF downloaded.');
  };
  const shareCsv = async () => {
    const r = await shareFile(gstReportCsv(rep), `${fileBase}.csv`, 'text/csv', `GST summary ${quarterLabel(quarter, false)}`);
    if (r === 'downloaded') setMsg('Spreadsheet downloaded.');
  };

  const Row = ({ label, s, strong, indent }: { label: string; s: Sums; strong?: boolean; indent?: boolean }) => (
    <div className={`grid grid-cols-[1fr_auto_auto] gap-x-3 items-baseline ${strong ? 'font-bold' : ''} ${indent ? 'pl-3 text-sm' : ''}`}>
      <span>
        {label} <span className="text-xs font-normal text-neutral-500">({s.count})</span>
      </span>
      <span className="tabular text-right">{formatMoney(s.subtotalCents)}</span>
      <span className="tabular text-right w-20">{formatMoney(s.taxCents)}</span>
    </div>
  );

  return (
    <Sheet title="GST Report" onClose={onClose}>
      <select className={inputCls} value={current} onChange={(e) => setSelected(e.target.value)}>
        {quarters.map((k) => (
          <option key={k} value={k}>{quarterLabel(parseKey(k))}</option>
        ))}
      </select>

      <Card className="p-4 space-y-3">
        <div className="text-sm text-neutral-500">{taxLabel(rep)} charged this quarter</div>
        <div className="text-3xl font-bold tabular">{formatMoney(rep.all.taxCents)}</div>
        <div className="grid grid-cols-[1fr_auto_auto] gap-x-3 text-[11px] font-bold uppercase text-neutral-500 border-t border-neutral-200 pt-3">
          <span>Invoices</span>
          <span className="text-right">Sales</span>
          <span className="text-right w-20">{rep.taxName}</span>
        </div>
        <Row label="All issued" s={rep.all} strong />
        <Row label="Paid in cash" s={rep.cash} indent />
        <Row label="Not cash" s={rep.nonCash} indent />
        <Row label="Unpaid so far" s={rep.outstanding} indent />
        <p className="text-xs text-neutral-500">Counted by invoice date. Drafts are not included. Sales are before {rep.taxName}.</p>
      </Card>

      <div className="grid grid-cols-2 gap-2">
        <Button variant="primary" size="lg" onClick={sharePdf}>Share PDF</Button>
        <Button size="lg" onClick={shareCsv}>Spreadsheet</Button>
      </div>
      {msg && <p className="text-sm text-neutral-500">{msg}</p>}

      <Card className="divide-y divide-neutral-100 overflow-hidden">
        {rep.rows.length === 0 && <div className="p-4 text-sm text-neutral-500">No invoices issued in this quarter.</div>}
        {rep.rows.map((r) => (
          <div key={r.number} className="flex items-center gap-3 p-3">
            <div className="flex-1 min-w-0">
              <div className="font-bold tabular">
                {r.number} <span className={`ml-1 text-xs font-semibold ${r.cash ? 'text-emerald-800' : 'text-neutral-500'}`}>{r.status}</span>
              </div>
              <div className="text-sm text-neutral-500 truncate">{invoiceDate(r.date)} · {r.client}</div>
            </div>
            <div className="text-right tabular">
              <div className="font-semibold">{formatMoney(r.totalCents)}</div>
              <div className="text-xs text-neutral-500">{rep.taxName} {formatMoney(r.taxCents)}</div>
            </div>
          </div>
        ))}
      </Card>
    </Sheet>
  );
}
