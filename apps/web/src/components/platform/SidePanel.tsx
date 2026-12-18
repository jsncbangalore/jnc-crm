/**
 * A window that slides in from the right and leaves the page where it is. On a phone it uses the whole screen.
 * Escape, the X or a click beside it closes it; the key focus goes back where it was.
 */
import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

export function SidePanel({ title, subtitle, onClose, children, wide }: { title: string; subtitle?: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  // Only when the window opens and closes: a page that passes a new onClose on every key press
  // must not move the cursor out of the box being typed in
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus();
    const key = (e: KeyboardEvent) => e.key === 'Escape' && !document.querySelector('[role=dialog][aria-modal=true]:not([data-side-panel])') && close.current();
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('keydown', key); before?.focus?.(); };
  }, []);
  return (
    <div className="fixed inset-0 z-[90] flex justify-end" data-side-panel-host>
      <button type="button" aria-label="Close" tabIndex={-1} onClick={onClose} className="absolute inset-0 cursor-default bg-black/30" />
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} data-side-panel
        className={`relative flex h-full w-full flex-col bg-white shadow-2xl outline-none dark:bg-[#181B26] sm:border-l sm:border-slate-200 sm:dark:border-[#2A3042] ${wide ? 'sm:max-w-2xl' : 'sm:max-w-md'}`}>
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-4 py-3 dark:border-[#2A3042]">
          <div className="min-w-0">
            <h2 className="truncate text-base font-bold text-slate-900 dark:text-white">{title}</h2>
            {subtitle && <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-white/10"><X size={18} /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}
