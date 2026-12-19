import { useRef, useState, type ReactNode } from 'react';

/**
 * A list row you can swipe right to reveal actions on its left side.
 * Vertical scrolling still works: the row only moves once the finger clearly goes sideways.
 */
export function SwipeRow({
  open,
  onOpenChange,
  actions,
  actionsWidth,
  onTap,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  actions: ReactNode;
  actionsWidth: number;
  onTap: () => void;
  children: ReactNode;
}) {
  const [drag, setDrag] = useState<number | null>(null);
  const g = useRef<{ x0: number; y0: number; base: number; lock: 'h' | 'v' | null; moved: boolean }>({ x0: 0, y0: 0, base: 0, lock: null, moved: false });

  const offset = drag ?? (open ? actionsWidth : 0);

  return (
    <div className="relative overflow-hidden">
      <div className="absolute inset-y-0 left-0 flex" style={{ width: actionsWidth }} aria-hidden={!open}>
        {actions}
      </div>
      <div
        className="relative bg-white"
        style={{
          transform: `translateX(${offset}px)`,
          transition: drag === null ? 'transform 200ms ease' : 'none',
          touchAction: 'pan-y',
        }}
        onTouchStart={(e) => {
          const t = e.touches[0];
          g.current = { x0: t.clientX, y0: t.clientY, base: open ? actionsWidth : 0, lock: null, moved: false };
          if (!open) onOpenChange(false); // touching another row closes whichever row is open
        }}
        onTouchMove={(e) => {
          const t = e.touches[0];
          const dx = t.clientX - g.current.x0;
          const dy = t.clientY - g.current.y0;
          if (!g.current.lock && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) g.current.lock = Math.abs(dx) > Math.abs(dy) ? 'h' : 'v';
          if (g.current.lock === 'h') {
            g.current.moved = true;
            setDrag(Math.max(0, Math.min(actionsWidth, g.current.base + dx)));
          }
        }}
        onTouchEnd={(e) => {
          if (open && g.current.lock === null) {
            // a tap on an open row closes it (handled here so it never opens the invoice)
            e.preventDefault();
            onOpenChange(false);
            setDrag(null);
            return;
          }
          if (g.current.lock === 'h' && drag !== null) onOpenChange(drag > actionsWidth * 0.35 + (open ? actionsWidth * 0.3 : 0));
          setDrag(null);
        }}
        onTouchCancel={() => setDrag(null)}
        onClickCapture={(e) => {
          // a swipe is not a tap; a tap on an open row closes it
          if (g.current.moved || open) {
            e.stopPropagation();
            e.preventDefault();
            g.current.moved = false;
            if (open) onOpenChange(false);
          }
        }}
      >
        <button type="button" onClick={onTap} className="w-full text-left active:bg-neutral-50">
          {children}
        </button>
      </div>
    </div>
  );
}
