import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { Button, Card, Field, Input, Sheet, Toggle, inputCls } from '../components/ui';
import { todayYmd } from '../lib/dates';
import { db, uid } from '../lib/db';
import { entryHours, formatClock, formatHours2, localDateTime, minutesToHours, parseTimeInput, toTimeInput, workedMinutes } from '../lib/hours';
import { showTimerNotification } from '../lib/notify';
import { toHundredths } from '../lib/money';
import type { Job, TimeEntry } from '../lib/types';
import { autoTitleCase, jobsSummary } from '../lib/invoice';

export function useRecentNotes(): string[] {
  return (
    useLiveQuery(async () => {
      const all = await db.entries.orderBy('date').reverse().toArray();
      const seen = new Set<string>();
      const out: string[] = [];
      for (const e of all) {
        for (const raw of e.jobs?.length ? e.jobs.map((j) => j.note) : [e.note]) {
          const n = raw.trim();
          const key = n.toLowerCase();
          if (n && !seen.has(key)) {
            seen.add(key);
            out.push(n);
          }
        }
      }
      return out.slice(0, 50);
    }) ?? []
  );
}

export function EntryEditor({ entry, onClose }: { entry?: Partial<TimeEntry>; onClose: () => void }) {
  const clients = useLiveQuery(() => db.clients.filter((c) => !c.archived).toArray()) ?? [];
  const notes = useRecentNotes();
  const isNew = !entry?.id;
  const timerRunning = useLiveQuery(async () => !!(await db.timer.get('timer')));
  // "Still working": no end time yet, so this starts the timer from the chosen start time
  const [open, setOpen] = useState(false);
  const canOpen = isNew && timerRunning === false;
  const invoice = useLiveQuery(() => (entry?.invoiceId ? db.invoices.get(entry.invoiceId) : undefined), [entry?.invoiceId]);

  const [date, setDate] = useState(entry?.date ?? todayYmd());
  const [clientId, setClientId] = useState(entry?.clientId ?? '');
  const [start, setStart] = useState(toTimeInput(entry?.startMinutes ?? 7 * 60));
  const [end, setEnd] = useState(toTimeInput(entry?.endMinutes ?? 15 * 60));
  const [breakMin, setBreakMin] = useState(String(entry?.breakMinutes ?? 0));
  const [note, setNote] = useState(entry?.jobs?.length ? '' : (entry?.note ?? ''));
  // Hours split between jobs; null = one job for the whole entry
  const [jobs, setJobs] = useState<{ key: string; note: string; hours: string }[] | null>(
    entry?.jobs?.length ? entry.jobs.map((j) => ({ key: uid(), note: j.note, hours: String(j.hours) })) : null,
  );
  const [drive, setDrive] = useState(entry?.driveHours ? String(entry.driveHours) : '');
  const [typed, setTyped] = useState(entry?.durationOverrideHours != null ? String(entry.durationOverrideHours) : '');
  const [keepTyped, setKeepTyped] = useState(entry?.durationOverrideHours != null);
  const [error, setError] = useState('');

  const effectiveClient = clientId || clients[0]?.id || '';
  const s = parseTimeInput(start);
  const e = parseTimeInput(end);
  const br = Math.max(0, parseInt(breakMin || '0', 10) || 0);
  const fromTimes = useMemo(() => minutesToHours(workedMinutes(s, e, br)), [s, e, br]);
  const typedNum = typed.trim() === '' ? undefined : Number(typed);
  const typedValid = typedNum === undefined || (Number.isFinite(typedNum) && typedNum >= 0 && typedNum <= 24);
  const mismatch = typedNum !== undefined && typedValid && toHundredths(typedNum) !== toHundredths(fromTimes);
  const driveNum = drive.trim() === '' ? undefined : Number(drive);
  const driveValid = driveNum === undefined || (Number.isFinite(driveNum) && driveNum >= 0 && driveNum <= 24);

  const save = async () => {
    setError('');
    if (open && canOpen) {
      if (!effectiveClient) return setError('Add a client in Settings first.');
      const startedAt = localDateTime(date, s);
      if (startedAt.getTime() > Date.now()) return setError('The start time is in the future.');
      const t = { id: 'timer' as const, clientId: effectiveClient, note: note.trim(), startedAt: startedAt.toISOString() };
      await db.timer.put(t);
      const settings = await db.settings.get('settings');
      if (settings?.timerNotification !== false) showTimerNotification(t).catch(() => {});
      onClose();
      return;
    }
    if (!effectiveClient) return setError('Add a client in Settings first.');
    if (!typedValid) return setError('Total hours must be a number between 0 and 24.');
    if (!driveValid) return setError('Drive hours must be a number.');
    if (mismatch && !keepTyped) return setError('Choose which total is right before saving.');
    let savedJobs: Job[] | undefined;
    let savedNote = note.trim();
    if (jobs) {
      const r = resolveJobs();
      if (typeof r === 'string') return setError(r);
      if (r.length >= 2) {
        savedJobs = r;
        savedNote = jobsSummary(r);
      } else savedNote = r[0]?.note ?? '';
    }
    const rec: TimeEntry = {
      id: entry?.id ?? uid(),
      clientId: effectiveClient,
      date,
      startMinutes: s,
      endMinutes: e,
      breakMinutes: br,
      note: savedNote,
      jobs: savedJobs,
      driveHours: driveNum ? Math.round(driveNum * 100) / 100 : undefined,
      durationOverrideHours: mismatch && keepTyped ? Math.round(typedNum! * 100) / 100 : undefined,
      invoiceId: entry?.invoiceId,
    };
    await db.entries.put(rec);
    onClose();
  };

  // Hours for the split come from the work time (drive time is separate).
  const workHundredths = toHundredths(mismatch && keepTyped && typedNum !== undefined ? typedNum : fromTimes);
  const rowHundredths = (h: string) => (h.trim() === '' ? null : Number.isFinite(Number(h)) ? toHundredths(Number(h)) : NaN);
  const filledSum = (jobs ?? []).reduce((a, j) => a + (rowHundredths(j.hours) || 0), 0);
  const blanks = (jobs ?? []).filter((j) => j.hours.trim() === '' && j.note.trim() !== '').length;
  const remainder = workHundredths - filledSum;

  /** The split as saved: empty rows dropped, one blank row gets the remaining hours. */
  const resolveJobs = (): Job[] | string => {
    const rows = (jobs ?? []).filter((j) => j.note.trim() || j.hours.trim());
    if (rows.some((j) => !j.note.trim())) return 'Every job in the split needs a job or site name.';
    if (rows.some((j) => Number.isNaN(rowHundredths(j.hours)))) return 'Job hours must be numbers, like 4.5.';
    const blank = rows.filter((j) => j.hours.trim() === '');
    if (rows.length >= 2 && blank.length > 1) return 'Enter the hours for each job (you can leave one blank for the rest).';
    const out = rows.map((j) => ({
      note: j.note.trim(),
      hours: (j.hours.trim() === '' ? (rows.length === 1 ? workHundredths : remainder) : rowHundredths(j.hours)!) / 100,
    }));
    if (rows.length >= 2) {
      const sum = out.reduce((a, j) => a + toHundredths(j.hours), 0);
      if (out.some((j) => j.hours <= 0)) return 'Each job needs more than 0 hours.';
      if (sum !== workHundredths) return `The jobs add up to ${formatHours2(sum / 100)} h, but this entry is ${formatHours2(workHundredths / 100)} h. Adjust the hours so they match.`;
    }
    return out;
  };

  // Removing down to one job ends the split; that job becomes the note.
  const removeJob = (key: string) => {
    if (!jobs) return;
    const left = jobs.filter((x) => x.key !== key);
    if (left.length >= 2) return setJobs(left);
    setNote(left[0]?.note ?? '');
    setJobs(null);
  };

  const remove = async () => {
    if (!entry?.id) return;
    if (!confirm(entry.invoiceId ? 'This entry is on an invoice. Delete it anyway? The invoice keeps its line.' : 'Delete this entry?')) return;
    await db.entries.delete(entry.id);
    onClose();
  };

  const billed = entryHours({ id: '', clientId: '', date, startMinutes: s, endMinutes: e, breakMinutes: br, note, driveHours: driveNum, durationOverrideHours: mismatch && keepTyped ? typedNum : undefined }, true);

  return (
    <Sheet title={isNew ? 'New Entry' : 'Edit Entry'} onClose={onClose} right={<Button variant="ghost" onClick={save}>Save</Button>}>
      {invoice && (
        <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-sm">
          This entry is on invoice <b>{invoice.number}</b>. Changes here do not change that invoice; edit the invoice to update it.
        </div>
      )}
      <Card className="p-4 space-y-4">
        <Field label="Date">
          <Input type="date" value={date} onChange={(ev) => setDate(ev.target.value)} />
        </Field>
        {clients.length > 1 && (
          <Field label="Client">
            <select className={inputCls} value={effectiveClient} onChange={(ev) => setClientId(ev.target.value)}>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </Field>
        )}
        {canOpen && (
          <Toggle
            checked={open}
            onChange={setOpen}
            label="Still working (no end time yet)"
            hint="Starts the timer from your start time. Tap Stop on the Today screen when you finish."
          />
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Start">
            <Input type="time" value={start} onChange={(ev) => ev.target.value && setStart(ev.target.value)} />
          </Field>
          {open && canOpen ? (
            <Field label="End">
              <div className="min-h-11 flex items-center px-3 rounded-xl border border-dashed border-neutral-300 text-neutral-500">Open</div>
            </Field>
          ) : (
            <Field label="End">
              <Input type="time" value={end} onChange={(ev) => ev.target.value && setEnd(ev.target.value)} />
            </Field>
          )}
        </div>
        {!(open && canOpen) && (
          <Field label="Break (minutes)">
            <Input type="number" inputMode="numeric" min={0} value={breakMin} onChange={(ev) => setBreakMin(ev.target.value)} />
          </Field>
        )}
        <datalist id="note-suggestions">
          {notes.map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
        {jobs && !(open && canOpen) ? (
          <div className="space-y-2">
            <span className="block text-xs font-bold uppercase tracking-wide text-neutral-500">Jobs and hours</span>
            {jobs.map((j, i) => (
              <div key={j.key} className="flex items-center gap-2">
                <Input
                  list="note-suggestions"
                  value={j.note}
                  placeholder={i === 0 ? 'e.g. Eagle Ridge Unit 50' : 'Another job or site'}
                  onChange={(ev) => setJobs(jobs.map((x) => (x.key === j.key ? { ...x, note: ev.target.value } : x)))}
                />
                <Input
                  className="!w-20 shrink-0 text-right"
                  inputMode="decimal"
                  value={j.hours}
                  placeholder={j.hours.trim() === '' && blanks === 1 && j.note.trim() && remainder > 0 ? formatHours2(remainder / 100) : 'hrs'}
                  onChange={(ev) => setJobs(jobs.map((x) => (x.key === j.key ? { ...x, hours: ev.target.value } : x)))}
                />
                <button
                  type="button"
                  aria-label="Remove job"
                  className="w-9 h-11 shrink-0 text-neutral-400 text-xl"
                  onClick={() => removeJob(j.key)}
                >
                  ×
                </button>
              </div>
            ))}
            <div className="flex items-center justify-between">
              <Button variant="ghost" className="!px-0" onClick={() => setJobs([...jobs, { key: uid(), note: '', hours: '' }])}>+ Add another job</Button>
              {(() => {
                const total = filledSum + (blanks === 1 && remainder > 0 ? remainder : 0);
                const ok = total === workHundredths;
                return (
                  <span className={`text-sm tabular ${ok ? 'text-green-700' : 'text-amber-800'}`}>
                    {formatHours2(total / 100)} of {formatHours2(workHundredths / 100)} h{ok ? ' ✓' : ''}
                  </span>
                );
              })()}
            </div>
            <p className="text-xs text-neutral-500">Leave one job's hours blank and it gets the rest. Each job shows with its hours on the invoice.</p>
          </div>
        ) : (
          <Field label="Job / site note">
            <Input list="note-suggestions" value={note} placeholder="e.g. Eagle Ridge Unit 50" onChange={(ev) => setNote(ev.target.value)} />
            {!(open && canOpen) && (
              <button
                type="button"
                className="mt-2 text-sm font-semibold text-brand"
                onClick={() => setJobs([{ key: uid(), note: autoTitleCase(note.trim()), hours: '' }, { key: uid(), note: '', hours: '' }])}
              >
                + Worked at more than one job? Split the hours
              </button>
            )}
          </Field>
        )}
      </Card>

      {!(open && canOpen) && (
      <Card className="p-4 space-y-4">
        <div className="flex items-baseline justify-between">
          <span className="text-sm text-neutral-500">From times</span>
          <span className="tabular font-semibold">{formatHours2(fromTimes)} h</span>
        </div>
        <Field label="Total hours (only if correcting)" hint="Leave blank to use start and end times.">
          <Input
            type="number"
            inputMode="decimal"
            step="0.01"
            value={typed}
            placeholder={formatHours2(fromTimes)}
            onChange={(ev) => {
              setTyped(ev.target.value);
              setKeepTyped(false);
            }}
          />
        </Field>
        {mismatch && (
          <div className={`rounded-xl p-3 text-sm space-y-2 ${keepTyped ? 'bg-neutral-50 border border-neutral-200' : 'bg-amber-50 border border-amber-300'}`}>
            <p>
              {formatClock(s)} to {formatClock(e)}
              {br ? ` minus ${br} min break` : ''} is <b>{formatHours2(fromTimes)} h</b>, but you entered <b>{formatHours2(typedNum!)} h</b>. Which is right?
            </p>
            <div className="flex gap-2 flex-wrap">
              <Button onClick={() => { setTyped(''); setKeepTyped(false); }}>Use {formatHours2(fromTimes)} from times</Button>
              <Button variant={keepTyped ? 'primary' : 'secondary'} onClick={() => setKeepTyped(true)}>Keep {formatHours2(typedNum!)}</Button>
            </div>
            <p className="text-xs text-neutral-500">Or fix the start and end times above.</p>
          </div>
        )}
        <Field label="Drive hours (optional)" hint='Shown on the invoice as "1 hr drive". You choose per invoice whether to bill it.'>
          <Input type="number" inputMode="decimal" step="0.25" min={0} value={drive} placeholder="0" onChange={(ev) => setDrive(ev.target.value)} />
        </Field>
        <div className="flex items-baseline justify-between border-t border-neutral-200 pt-3">
          <span className="font-semibold">Billed hours{driveNum ? ' (with drive)' : ''}</span>
          <span className="tabular text-xl font-bold">{formatHours2(billed)}</span>
        </div>
      </Card>
      )}

      {error && <p className="text-red-700 text-sm font-medium">{error}</p>}
      <Button variant="primary" size="lg" className="w-full" onClick={save}>{open && canOpen ? `Start timer from ${formatClock(s)}` : 'Save entry'}</Button>
      {!isNew && <Button variant="danger" className="w-full" onClick={remove}>Delete entry</Button>}
    </Sheet>
  );
}
