import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button, Card, Field, Header, Input, Sheet, Toggle } from '../components/ui';
import { notificationPermission, requestNotificationPermission, showTimerNotification } from '../lib/notify';
import { db, DEFAULT_SETTINGS, exportBackup, importBackup, markBackedUp, uid, validateBackup } from '../lib/db';
import { formatInvoiceNumber } from '../lib/invoice';
import { formatMoney, formatRatePercent, parseMoney } from '../lib/money';
import { readFileAsDataUrl, shareFile } from '../lib/share';
import type { Client, Settings as S } from '../lib/types';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="text-sm font-bold uppercase tracking-wide text-neutral-500 px-1">{title}</h2>
      <Card className="p-4 space-y-4">{children}</Card>
    </section>
  );
}

function ImagePicker({ label, value, onChange }: { label: string; value?: string; onChange: (v: string) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <Field label={label}>
      <div className="flex items-center gap-3">
        <div className="w-20 h-16 rounded-lg border border-neutral-200 bg-white flex items-center justify-center overflow-hidden">
          {value ? <img src={value} alt="" className="max-w-full max-h-full" /> : <span className="text-xs text-neutral-400">None</span>}
        </div>
        <Button onClick={() => ref.current?.click()}>Choose…</Button>
        {value && <Button variant="ghost" onClick={() => onChange('')}>Remove</Button>}
        <input
          ref={ref}
          type="file"
          accept="image/png,image/jpeg"
          className="hidden"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (f) onChange(await readFileAsDataUrl(f));
            e.target.value = '';
          }}
        />
      </div>
    </Field>
  );
}

export function Settings() {
  const stored = useLiveQuery(() => db.settings.get('settings'));
  const clients = useLiveQuery(() => db.clients.toArray()) ?? [];
  const counts = useLiveQuery(async () => ({ entries: await db.entries.count(), invoices: await db.invoices.count() }));
  const [s, setS] = useState<S | null>(null);
  const [rate, setRate] = useState('');
  const [tax, setTax] = useState('');
  // clean: nothing changed yet; dirty: unsaved edits; saved: just saved
  const [status, setStatus] = useState<'clean' | 'dirty' | 'saved'>('clean');
  const setSaved = (v: boolean) => setStatus(v ? 'saved' : 'dirty');
  const [toast, setToast] = useState<{ text: string; ok: boolean } | null>(null);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2500);
    return () => clearTimeout(t);
  }, [toast]);
  const [editingClient, setEditingClient] = useState<Partial<Client> | null>(null);
  const [backupMsg, setBackupMsg] = useState('');
  const importRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (stored && !s) {
      setS(stored);
      setRate((stored.defaults.hourlyRateCents / 100).toFixed(2));
      setTax(formatRatePercent(stored.defaults.taxRate));
    }
  }, [stored, s]);

  if (!s) return <Header title="Settings" />;

  const setBiz = (patch: Partial<S['business']>) => { setS({ ...s, business: { ...s.business, ...patch } }); setSaved(false); };
  const setPay = (patch: Partial<S['payment']>) => { setS({ ...s, payment: { ...s.payment, ...patch } }); setSaved(false); };
  const setDef = (patch: Partial<S['defaults']>) => { setS({ ...s, defaults: { ...s.defaults, ...patch } }); setSaved(false); };

  const rateCents = parseMoney(rate);
  const taxNum = Number(tax);
  const valid = !Number.isNaN(rateCents) && rateCents >= 0 && Number.isFinite(taxNum) && taxNum >= 0 && taxNum < 100 && s.defaults.nextInvoiceNumber > 0;

  const save = async () => {
    if (!valid) {
      setToast({ text: 'Not saved: check the rate, tax % and invoice number.', ok: false });
      return;
    }
    const latest = (await db.settings.get('settings')) ?? DEFAULT_SETTINGS;
    await db.settings.put({
      ...s,
      lastBackupAt: latest.lastBackupAt,
      pastInvoicesImported: latest.pastInvoicesImported,
      timerNotification: latest.timerNotification,
      defaults: { ...s.defaults, hourlyRateCents: rateCents, taxRate: Math.round(taxNum * 100) / 10000 },
    });
    setSaved(true);
    setToast({ text: 'Settings saved', ok: true });
  };

  const doExport = async () => {
    const data = await exportBackup();
    const name = `timesheet-backup-${new Date().toISOString().slice(0, 10)}.json`;
    const r = await shareFile(JSON.stringify(data, null, 2), name, 'application/json', 'Timesheet backup');
    if (r !== 'cancelled') {
      await markBackedUp();
      setBackupMsg(r === 'shared' ? 'Backup shared. Save it to Files or email it to yourself.' : 'Backup downloaded.');
    }
  };

  const doImport = async (file: File) => {
    try {
      const b = validateBackup(JSON.parse(await file.text()));
      if (!confirm(`Replace everything on this phone with this backup (${b.entries.length} entries, ${b.invoices.length} invoices)?`)) return;
      await importBackup(b);
      setS(null);
      setBackupMsg('Backup restored.');
    } catch (e) {
      setBackupMsg((e as Error).message || 'Could not read that file.');
    }
  };

  return (
    <>
      <Header
        title="Settings"
        right={
          <Button variant="ghost" onClick={save} className={status === 'saved' ? '!text-green-700' : status === 'clean' ? '!text-neutral-400' : ''}>
            {status === 'saved' ? 'Saved ✓' : 'Save'}
          </Button>
        }
      />
      {toast && (
        <div className="fixed inset-x-0 z-50 flex justify-center px-4 pointer-events-none" style={{ top: 'calc(env(safe-area-inset-top) + 64px)' }}>
          <div role="status" className={`rounded-full px-5 py-3 font-semibold shadow-lg text-white ${toast.ok ? 'bg-green-700' : 'bg-red-700'}`}>
            {toast.ok ? '✓ ' : ''}
            {toast.text}
          </div>
        </div>
      )}
      {status === 'dirty' && (
        <div className="sticky z-10 bg-amber-50 border-b border-amber-200 text-amber-900 text-sm text-center py-2" style={{ top: 'calc(env(safe-area-inset-top) + 52px)' }}>
          You have unsaved changes
        </div>
      )}
      <div className="max-w-xl mx-auto p-4 space-y-6">
        <Section title="Business">
          <Field label="Business name"><Input value={s.business.name} onChange={(e) => setBiz({ name: e.target.value })} /></Field>
          <Field label="Owner"><Input value={s.business.owner} onChange={(e) => setBiz({ owner: e.target.value })} /></Field>
          <Field label="Phone"><Input type="tel" value={s.business.phone} onChange={(e) => setBiz({ phone: e.target.value })} /></Field>
          <Field label="Email"><Input type="email" value={s.business.email} onChange={(e) => setBiz({ email: e.target.value })} /></Field>
          <Field label="GST number" hint="Printed in the invoice header. Leave blank to hide.">
            <Input value={s.business.gstNumber} placeholder="123456789 RT0001" onChange={(e) => setBiz({ gstNumber: e.target.value })} />
          </Field>
          <ImagePicker label="Logo" value={s.business.logoPngDataUrl} onChange={(v) => setBiz({ logoPngDataUrl: v })} />
          <ImagePicker label="Signature" value={s.business.signaturePngDataUrl} onChange={(v) => setBiz({ signaturePngDataUrl: v })} />
        </Section>

        <Section title="Payment info">
          <Field label="Payment instructions"><Input value={s.payment.instructions} onChange={(e) => setPay({ instructions: e.target.value })} /></Field>
          <Field label="Cheques payable to"><Input value={s.payment.chequePayableTo} onChange={(e) => setPay({ chequePayableTo: e.target.value })} /></Field>
          <Field label="E-transfer email" hint="Leave blank to hide."><Input type="email" value={s.payment.etransferEmail} onChange={(e) => setPay({ etransferEmail: e.target.value })} /></Field>
        </Section>

        <Section title="Invoice defaults">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Hourly rate $" hint={Number.isNaN(rateCents) ? 'Not a valid amount' : `${formatMoney(rateCents || 0)}/hr`}>
              <Input inputMode="decimal" value={rate} onChange={(e) => { setRate(e.target.value); setSaved(false); }} />
            </Field>
            <Field label="Due">
              <Input value={s.defaults.dueText} onChange={(e) => setDef({ dueText: e.target.value })} />
            </Field>
            <Field label="Tax name"><Input value={s.defaults.taxName} onChange={(e) => setDef({ taxName: e.target.value })} /></Field>
            <Field label="Tax %"><Input inputMode="decimal" value={tax} onChange={(e) => { setTax(e.target.value); setSaved(false); }} /></Field>
            <Field label="Next invoice #" hint={`Next: ${formatInvoiceNumber(s.defaults.nextInvoiceNumber, s.defaults.invoicePrefix)}`}>
              <Input type="number" inputMode="numeric" value={s.defaults.nextInvoiceNumber} onChange={(e) => setDef({ nextInvoiceNumber: parseInt(e.target.value || '0', 10) })} />
            </Field>
            <Field label="Number prefix" hint='Optional, e.g. "INV"'>
              <Input value={s.defaults.invoicePrefix} onChange={(e) => setDef({ invoicePrefix: e.target.value.trim() })} />
            </Field>
          </div>
        </Section>

        <Button variant="primary" size="lg" className={`w-full ${status === 'saved' ? '!bg-green-700' : ''}`} onClick={save}>
          {status === 'saved' ? 'Saved ✓' : 'Save settings'}
        </Button>

        <TimerNotificationSetting on={stored?.timerNotification !== false} />

        <section className="space-y-2">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-sm font-bold uppercase tracking-wide text-neutral-500">Clients</h2>
            <Button variant="ghost" onClick={() => setEditingClient({ addressLines: [] })}>+ Add</Button>
          </div>
          <Card className="divide-y divide-neutral-100 overflow-hidden">
            {clients.map((c) => (
              <button key={c.id} onClick={() => setEditingClient(c)} className="w-full text-left p-3 active:bg-neutral-50">
                <div className="font-semibold">{c.name} {c.archived && <span className="text-xs text-neutral-400">(archived)</span>}</div>
                <div className="text-sm text-neutral-500 truncate">{[...c.addressLines, c.email].filter(Boolean).join(' · ')}</div>
                {c.hourlyRateCents != null && <div className="text-xs text-neutral-500">Rate {formatMoney(c.hourlyRateCents)}/hr</div>}
              </button>
            ))}
            {clients.length === 0 && <div className="p-3 text-sm text-neutral-500">No clients.</div>}
          </Card>
        </section>

        <Section title="Backup">
          <p className="text-sm text-neutral-600">
            Your data is stored only on this phone ({counts?.entries ?? 0} entries, {counts?.invoices ?? 0} invoices). Export a backup regularly and keep it in Files, iCloud Drive, or email.
            {stored?.lastBackupAt && <> Last backup: <b>{new Date(stored.lastBackupAt).toLocaleString()}</b>.</>}
          </p>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="primary" onClick={doExport}>Export backup</Button>
            <Button onClick={() => importRef.current?.click()}>Restore…</Button>
          </div>
          <input ref={importRef} type="file" accept="application/json,.json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) doImport(f); e.target.value = ''; }} />
          {backupMsg && <p className="text-sm font-medium">{backupMsg}</p>}
        </Section>
        <p className="text-center text-xs text-neutral-400 pb-4">Timesheet · works offline</p>
      </div>
      {editingClient && <ClientEditor client={editingClient} onClose={() => setEditingClient(null)} />}
    </>
  );
}

function TimerNotificationSetting({ on }: { on: boolean }) {
  const [perm, setPerm] = useState(notificationPermission());
  const setOn = async (v: boolean) => {
    // ask right away, inside the tap
    const p = v ? requestNotificationPermission() : null;
    const latest = (await db.settings.get('settings')) ?? DEFAULT_SETTINGS;
    await db.settings.put({ ...latest, timerNotification: v });
    if (p) setPerm(await p);
  };
  const test = async () => {
    const p = await requestNotificationPermission();
    setPerm(p);
    const timer = await db.timer.get('timer');
    await showTimerNotification(timer ?? { id: 'timer', clientId: '', note: 'Test: this is how it looks while the timer runs.', startedAt: new Date().toISOString() });
  };
  return (
    <Section title="Timer">
      <Toggle
        checked={on}
        onChange={setOn}
        label="Lock screen notification"
        hint="While the timer runs, a notification shows the start time and job. It goes away when you tap Stop."
      />
      {on && perm === 'unsupported' && (
        <p className="text-sm text-amber-800">Open the app from its Home Screen icon (not Safari) to use notifications. Needs iOS 16.4 or later.</p>
      )}
      {on && perm === 'denied' && <p className="text-sm text-amber-800">Notifications are blocked. Turn them on in iPhone Settings › Notifications › Timesheet.</p>}
      {on && perm !== 'unsupported' && perm !== 'denied' && (
        <Button className="w-full" onClick={test}>Send a test notification</Button>
      )}
    </Section>
  );
}

function ClientEditor({ client, onClose }: { client: Partial<Client>; onClose: () => void }) {
  const [name, setName] = useState(client.name ?? '');
  const [address, setAddress] = useState((client.addressLines ?? []).join('\n'));
  const [email, setEmail] = useState(client.email ?? '');
  const [rate, setRate] = useState(client.hourlyRateCents != null ? (client.hourlyRateCents / 100).toFixed(2) : '');
  const [archived, setArchived] = useState(!!client.archived);
  const [err, setErr] = useState('');

  const save = async () => {
    if (!name.trim()) return setErr('Name is required.');
    const r = rate.trim() ? parseMoney(rate) : undefined;
    if (r !== undefined && Number.isNaN(r)) return setErr('Rate is not a valid amount.');
    await db.clients.put({
      id: client.id ?? uid(),
      name: name.trim(),
      addressLines: address.split('\n').map((l) => l.trim()).filter(Boolean),
      email: email.trim(),
      hourlyRateCents: r,
      archived,
    });
    onClose();
  };

  return (
    <Sheet title={client.id ? 'Edit Client' : 'New Client'} onClose={onClose} right={<Button variant="ghost" onClick={save}>Save</Button>}>
      <Card className="p-4 space-y-4">
        <Field label="Name"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Address (one line each)">
          <textarea className="w-full min-h-20 rounded-xl border border-neutral-300 bg-white px-3 py-2" value={address} onChange={(e) => setAddress(e.target.value)} />
        </Field>
        <Field label="Email"><Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field label="Hourly rate $ (optional)" hint="Leave blank to use the default rate."><Input inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} /></Field>
        {client.id && (
          <label className="flex items-center gap-3">
            <input type="checkbox" className="w-6 h-6 accent-brand" checked={archived} onChange={(e) => setArchived(e.target.checked)} />
            <span>Archived (hide from pickers)</span>
          </label>
        )}
      </Card>
      {err && <p className="text-red-700 text-sm">{err}</p>}
      <Button variant="primary" size="lg" className="w-full" onClick={save}>Save client</Button>
    </Sheet>
  );
}
