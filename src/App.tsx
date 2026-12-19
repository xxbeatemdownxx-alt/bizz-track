import { useState } from 'react';
import { Entries } from './screens/Entries';
import { Expenses } from './screens/Expenses';
import { Invoices } from './screens/Invoices';
import { Settings } from './screens/Settings';
import { Today } from './screens/Today';

type Tab = 'today' | 'entries' | 'invoices' | 'expenses' | 'settings';

const ICONS: Record<Tab, string> = {
  today: 'M12 7v5l3 2m6-2a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  entries: 'M4 6h16M4 12h16M4 18h10',
  invoices: 'M7 3h7l5 5v13H7V3Zm7 0v5h5M10 13h6M10 17h6',
  expenses: 'M6 3h12v18l-3-2-3 2-3-2-3 2V3Zm3 5h6M9 12h6M9 16h3',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm7.4-3a7.4 7.4 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7.5 7.5 0 0 0-2-1.2L14.5 3h-4l-.4 2.6a7.5 7.5 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6a7.4 7.4 0 0 0 0 2.4l-2 1.6 2 3.4 2.4-1a7.5 7.5 0 0 0 2 1.2l.4 2.6h4l.4-2.6a7.5 7.5 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2Z',
};
const LABELS: Record<Tab, string> = { today: 'Today', entries: 'Entries', invoices: 'Invoices', expenses: 'Expenses', settings: 'Settings' };

export default function App() {
  const [tab, setTab] = useState<Tab>('today');
  return (
    <div className="min-h-full flex flex-col">
      <main className="flex-1 pb-24">
        {tab === 'today' && <Today goTo={setTab} />}
        {tab === 'entries' && <Entries />}
        {tab === 'invoices' && <Invoices />}
        {tab === 'expenses' && <Expenses />}
        {tab === 'settings' && <Settings />}
      </main>
      <nav className="fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur border-t border-neutral-200 pb-safe">
        <div className="max-w-xl mx-auto grid grid-cols-5">
          {(Object.keys(LABELS) as Tab[]).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`flex flex-col items-center justify-center gap-0.5 h-16 text-[11px] font-semibold ${tab === t ? 'text-brand' : 'text-neutral-500'}`}
            >
              <svg viewBox="0 0 24 24" className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
                <path d={ICONS[t]} />
              </svg>
              {LABELS[t]}
            </button>
          ))}
        </div>
      </nav>
    </div>
  );
}
