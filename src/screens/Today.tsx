import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { Button, Card, Field, Header, Input, inputCls } from '../components/ui';
import { addDays, lineTitle, toYmd, todayYmd, weekStart } from '../lib/dates';
import { db, uid } from '../lib/db';
import { clearTimerNotification, notificationPermission, requestNotificationPermission, restoreTimerNotification, showTimerNotification } from '../lib/notify';
import { entryHours, formatClock, formatHours2, minutesToHours, parseTimeInput, punchInDate, toTimeInput } from '../lib/hours';
import type { TimeEntry } from '../lib/types';
import { EntryEditor, useRecentNotes } from './EntryEditor';
import { EntryRow } from './Entries';

function useNow(ms = 1000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

function minutesOfDay(d: Date) {
  return d.getHours() * 60 + d.getMinutes();
}

/** "7:02 AM", or "yesterday 10:00 PM" */
function startedLabel(d: Date, now: Date) {
  const yesterday = toYmd(d) !== toYmd(now);
  return `${yesterday ? 'yesterday ' : ''}${formatClock(minutesOfDay(d))}`;
}

function startHint(hhmm: string, now: Date) {
  const d = punchInDate(parseTimeInput(hhmm), now);
  const mins = Math.round((now.getTime() - d.getTime()) / 60000);
  const ago = mins < 60 ? `${mins} min ago` : `${Math.floor(mins / 60)} h ${mins % 60} min ago`;
  return `${toYmd(d) !== toYmd(now) ? 'Yesterday, ' : ''}${ago}. Leave the end time open and tap Stop when you finish.`;
}

export function Today({ goTo }: { goTo: (tab: 'settings') => void }) {
  const timer = useLiveQuery(() => db.timer.get('timer'));
  const clients = useLiveQuery(() => db.clients.filter((c) => !c.archived).toArray()) ?? [];
  const settings = useLiveQuery(() => db.settings.get('settings'));
  const today = todayYmd();
  const ws = weekStart(today);
  const weekEntries = useLiveQuery(() => db.entries.where('date').between(ws, addDays(ws, 6), true, true).toArray(), [ws]) ?? [];
  const entryCount = useLiveQuery(() => db.entries.count()) ?? 0;
  const notes = useRecentNotes();
  const now = useNow();

  const [clientId, setClientId] = useState('');
  const [note, setNote] = useState('');
  const [editing, setEditing] = useState<Partial<TimeEntry> | null>(null);
  // Punch-in time chosen before starting: null = now
  const [startAt, setStartAt] = useState<string | null>(null);
  // Editing the start time / job of the running timer
  const [fix, setFix] = useState<{ time: string; note: string } | null>(null);

  const effectiveClient = clientId || clients[0]?.id || '';
  const todays = weekEntries.filter((e) => e.date === today).sort((a, b) => a.startMinutes - b.startMinutes);
  const weekHours = weekEntries.reduce((a, e) => a + Math.round(entryHours(e) * 100), 0) / 100;

  const notifyOn = settings?.timerNotification !== false;
  const clientName = (id: string) => clients.find((c) => c.id === id)?.name;
  const [perm, setPerm] = useState(notificationPermission());

  // Put the lock-screen notification back if it was swiped away while the timer runs.
  useEffect(() => {
    if (timer && notifyOn) restoreTimerNotification(timer, clientName(timer.clientId));
  }, [timer?.startedAt, notifyOn]);

  const start = async () => {
    // Ask for notification permission first, while still inside the tap (iPhone requires that).
    const permission = notifyOn ? requestNotificationPermission() : null;
    const startedAt = startAt ? punchInDate(parseTimeInput(startAt), new Date()) : new Date();
    const t = { id: 'timer' as const, clientId: effectiveClient, note: note.trim(), startedAt: startedAt.toISOString() };
    await db.timer.put(t);
    setStartAt(null);
    if (permission) {
      setPerm(await permission);
      showTimerNotification(t, clientName(t.clientId)).catch(() => {});
    }
    setNote('');
  };

  const stop = async () => {
    if (!timer) return;
    const started = new Date(timer.startedAt);
    const end = new Date();
    const entry: TimeEntry = {
      id: uid(),
      clientId: timer.clientId || effectiveClient,
      date: toYmd(started),
      startMinutes: minutesOfDay(started),
      endMinutes: minutesOfDay(end),
      breakMinutes: 0,
      note: timer.note,
    };
    await db.transaction('rw', db.entries, db.timer, async () => {
      await db.entries.put(entry);
      await db.timer.delete('timer');
    });
    clearTimerNotification();
    // open the saved entry so a break or note can be added
    setEditing(entry);
  };

  const saveFix = async () => {
    if (!timer || !fix) return;
    const startedAt = punchInDate(parseTimeInput(fix.time), new Date());
    const t = { ...timer, note: fix.note.trim(), startedAt: startedAt.toISOString() };
    await db.timer.put(t);
    setFix(null);
    if (notifyOn) showTimerNotification(t, clientName(t.clientId)).catch(() => {});
  };

  const cancelTimer = async () => {
    if (confirm('Discard the running timer without saving?')) {
      await db.timer.delete('timer');
      clearTimerNotification();
    }
  };

  const elapsedMin = timer ? Math.max(0, Math.floor((now.getTime() - new Date(timer.startedAt).getTime()) / 60000)) : 0;
  const elapsedSec = timer ? Math.max(0, Math.floor((now.getTime() - new Date(timer.startedAt).getTime()) / 1000)) : 0;
  const hh = Math.floor(elapsedSec / 3600);
  const mm = Math.floor((elapsedSec % 3600) / 60);
  const ss = elapsedSec % 60;

  const lastBackup = settings?.lastBackupAt ? new Date(settings.lastBackupAt) : undefined;
  const needsBackup = entryCount >= 3 && (!lastBackup || now.getTime() - lastBackup.getTime() > 14 * 864e5);

  return (
    <>
      <Header title={lineTitle(today)} />
      <div className="max-w-xl mx-auto p-4 space-y-4">
        {needsBackup && (
          <button onClick={() => goTo('settings')} className="w-full text-left rounded-2xl bg-amber-50 border border-amber-200 p-3 text-sm">
            <b>Back up your data.</b> Everything lives only on this phone. {lastBackup ? `Last backup ${lastBackup.toLocaleDateString()}.` : 'No backup yet.'} Tap to open Settings &rsaquo; Backup.
          </button>
        )}

        <Card className="p-5">
          {timer ? (
            <div className="space-y-4 text-center">
              {fix ? (
                <div className="space-y-3 text-left">
                  <Field label="Punch in time" hint={startHint(fix.time, now)}>
                    <Input type="time" value={fix.time} onChange={(e) => e.target.value && setFix({ ...fix, time: e.target.value })} />
                  </Field>
                  <Field label="Job / site">
                    <Input list="today-notes" value={fix.note} onChange={(e) => setFix({ ...fix, note: e.target.value })} />
                  </Field>
                  <div className="grid grid-cols-2 gap-2">
                    <Button onClick={() => setFix(null)}>Cancel</Button>
                    <Button variant="primary" onClick={saveFix}>Save</Button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  className="text-sm text-neutral-500 active:text-ink"
                  onClick={() => setFix({ time: toTimeInput(minutesOfDay(new Date(timer.startedAt))), note: timer.note })}
                >
                  Started {startedLabel(new Date(timer.startedAt), now)}
                  {timer.note ? ` · ${timer.note}` : ''} · <span className="text-brand font-semibold underline">Edit</span>
                </button>
              )}
              <div className="tabular text-6xl font-bold tracking-tight">
                {hh}:{String(mm).padStart(2, '0')}
                <span className="text-3xl text-neutral-400">:{String(ss).padStart(2, '0')}</span>
              </div>
              <div className="text-neutral-500 tabular">{formatHours2(minutesToHours(elapsedMin))} h</div>
              <Button variant="primary" size="lg" className="w-full !min-h-20 !text-2xl" onClick={stop}>Stop</Button>
              <button className="text-sm text-neutral-500 underline" onClick={cancelTimer}>Discard timer</button>
              {notifyOn && perm === 'denied' && (
                <p className="text-xs text-neutral-500">Lock screen notification is blocked. Turn it on in iPhone Settings › Notifications › Timesheet.</p>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {clients.length > 1 && (
                <Field label="Client">
                  <select className={inputCls} value={effectiveClient} onChange={(e) => setClientId(e.target.value)}>
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </Field>
              )}
              <Field label="Job / site">
                <Input list="today-notes" value={note} placeholder="e.g. Eagle Ridge Unit 50" onChange={(e) => setNote(e.target.value)} />
                <datalist id="today-notes">
                  {notes.map((n) => (
                    <option key={n} value={n} />
                  ))}
                </datalist>
              </Field>
              <Field label="Punch in time" hint={startAt ? startHint(startAt, now) : undefined}>
                {startAt === null ? (
                  <div className="flex items-center justify-between min-h-11">
                    <span className="font-medium">Now ({formatClock(minutesOfDay(now))})</span>
                    <Button variant="ghost" onClick={() => setStartAt(toTimeInput(minutesOfDay(now)))}>Change</Button>
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <Input type="time" value={startAt} onChange={(e) => e.target.value && setStartAt(e.target.value)} />
                    <Button variant="ghost" onClick={() => setStartAt(null)}>Now</Button>
                  </div>
                )}
              </Field>
              <Button variant="primary" size="lg" className="w-full !min-h-20 !text-2xl" onClick={start} disabled={!effectiveClient}>
                {startAt ? `Punch in at ${formatClock(parseTimeInput(startAt))}` : 'Start'}
              </Button>
              {!effectiveClient && <p className="text-sm text-center text-neutral-500">Add a client in Settings to start.</p>}
            </div>
          )}
        </Card>

        <Button className="w-full" onClick={() => setEditing({ date: today })}>+ Add entry manually</Button>

        <div className="flex items-baseline justify-between px-1 pt-2">
          <h2 className="font-bold">Today</h2>
          <span className="text-sm text-neutral-500">
            This week <b className="tabular text-ink">{formatHours2(weekHours)} h</b>
          </span>
        </div>
        <Card className="divide-y divide-neutral-100 overflow-hidden">
          {todays.length === 0 ? (
            <div className="p-4 text-sm text-neutral-500">No time logged today yet.</div>
          ) : (
            todays.map((e) => <EntryRow key={e.id} e={e} onClick={() => setEditing(e)} />)
          )}
        </Card>
        {settings && !settings.business.gstNumber && (
          <button onClick={() => goTo('settings')} className="w-full text-left text-sm text-neutral-500 px-1 underline">
            Add your GST number in Settings so it prints on invoices.
          </button>
        )}
      </div>
      {editing && <EntryEditor entry={editing} onClose={() => setEditing(null)} />}
    </>
  );
}

