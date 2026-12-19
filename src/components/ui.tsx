import { useEffect, type ReactNode, type ButtonHTMLAttributes, type InputHTMLAttributes } from 'react';

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'ghost' | 'danger'; size?: 'md' | 'lg' };

export function Button({ variant = 'secondary', size = 'md', className = '', ...rest }: BtnProps) {
  const v = {
    primary: 'bg-brand text-white active:bg-brand-dark disabled:opacity-40',
    secondary: 'bg-white text-ink border border-neutral-300 active:bg-neutral-100 disabled:opacity-40',
    ghost: 'text-brand active:bg-blush disabled:opacity-40',
    danger: 'bg-white text-red-700 border border-red-300 active:bg-red-50',
  }[variant];
  const s = size === 'lg' ? 'min-h-14 px-6 text-lg rounded-2xl' : 'min-h-11 px-4 rounded-xl';
  return <button type="button" className={`${v} ${s} font-semibold whitespace-nowrap inline-flex items-center justify-center gap-2 ${className}`} {...rest} />;
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <label className="block">
      <span className="block text-xs font-bold uppercase tracking-wide text-neutral-500 mb-1">{label}</span>
      {children}
      {hint && <span className="block text-xs text-neutral-500 mt-1">{hint}</span>}
    </label>
  );
}

export const inputCls = 'w-full min-h-11 rounded-xl border border-neutral-300 bg-white px-3 py-2 outline-none focus:border-brand focus:ring-2 focus:ring-brand/20';

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={`${inputCls} ${props.className ?? ''}`} />;
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`bg-white rounded-2xl shadow-sm border border-neutral-200 ${className}`}>{children}</div>;
}

export function Header({ title, left, right }: { title: string; left?: ReactNode; right?: ReactNode }) {
  return (
    <header className="sticky top-0 z-10 bg-white/95 backdrop-blur border-b border-neutral-200 pt-safe">
      <div className="h-13 flex items-center px-2 gap-2">
        <div className="w-24 flex justify-start">{left}</div>
        <h1 className="flex-1 text-center font-bold text-lg truncate">{title}</h1>
        <div className="w-24 flex justify-end">{right}</div>
      </div>
    </header>
  );
}

/** Full-screen sheet that slides over the current screen. */
export function Sheet({ title, onClose, children, right }: { title: string; onClose: () => void; children: ReactNode; right?: ReactNode }) {
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);
  return (
    <div className="fixed inset-0 z-40 bg-[#f6f4f3] flex flex-col">
      <Header title={title} left={<Button variant="ghost" onClick={onClose}>Cancel</Button>} right={right} />
      <div className="flex-1 overflow-y-auto pb-safe">
        <div className="max-w-xl mx-auto p-4 pb-24 space-y-4">{children}</div>
      </div>
    </div>
  );
}

export function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; hint?: ReactNode }) {
  return (
    <button type="button" onClick={() => onChange(!checked)} className="w-full flex items-center gap-3 text-left min-h-11">
      <span className="flex-1">
        <span className="block font-medium">{label}</span>
        {hint && <span className="block text-xs text-neutral-500">{hint}</span>}
      </span>
      <span className={`relative w-12 h-7 rounded-full transition-colors ${checked ? 'bg-brand' : 'bg-neutral-300'}`}>
        <span className={`absolute top-0.5 w-6 h-6 rounded-full bg-white shadow transition-all ${checked ? 'left-5.5' : 'left-0.5'}`} />
      </span>
    </button>
  );
}

export function StatusChip({ status }: { status: 'draft' | 'sent' | 'paid' | 'cash' }) {
  const c = { draft: 'bg-neutral-200 text-neutral-700', sent: 'bg-amber-100 text-amber-800', paid: 'bg-green-100 text-green-800', cash: 'bg-emerald-100 text-emerald-900' }[status];
  return <span className={`text-xs font-bold uppercase px-2 py-0.5 rounded-full whitespace-nowrap ${c}`}>{status === 'cash' ? 'Paid · Cash' : status}</span>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="text-center text-neutral-500 py-12 px-6">{children}</div>;
}
