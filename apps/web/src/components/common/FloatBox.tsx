/** A small box next to its parent element that is never cut off by a scrolling list: it is drawn on top of the page and kept inside the screen. */
import React, { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export function FloatBox({ anchor, side = 'below', onClose, className = '', children, ...rest }: {
  anchor: React.RefObject<HTMLElement>;
  /** beside = left or right of it, where there is room; below = under its right end, or above when there is no room */
  side?: 'beside' | 'below';
  /** A click outside, Escape or scrolling closes it */
  onClose: () => void;
} & React.HTMLAttributes<HTMLDivElement>) {
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useLayoutEffect(() => {
    if (!anchor.current || !box.current) return;
    const a = anchor.current.getBoundingClientRect();
    const { offsetWidth: w, offsetHeight: h } = box.current;
    const within = (v: number, size: number, screen: number) => Math.max(8, Math.min(v, screen - size - 8));
    const left = side === 'below' ? a.right - w : a.right + 8 + w <= window.innerWidth ? a.right + 8 : a.left - w - 8;
    const top = side === 'beside' ? a.top : a.bottom + 4 + h <= window.innerHeight ? a.bottom + 4 : a.top - h - 4;
    setAt({ left: within(left, w, window.innerWidth), top: within(top, h, window.innerHeight) });
  }, [anchor, side]);

  useLayoutEffect(() => {
    const out = (e: Event) => {
      const t = e.target as Node;
      if (!box.current?.contains(t) && !(e.type === 'mousedown' && anchor.current?.contains(t))) close.current();
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && close.current();
    document.addEventListener('mousedown', out);
    document.addEventListener('scroll', out, true);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('mousedown', out);
      document.removeEventListener('scroll', out, true);
      document.removeEventListener('keydown', key);
    };
  }, [anchor]);

  return createPortal(
    <div ref={box} {...rest} style={{ position: 'fixed', left: at?.left ?? 0, top: at?.top ?? 0, visibility: at ? 'visible' : 'hidden' }} className={`z-40 rounded-lg border border-slate-200 bg-white text-xs text-slate-800 shadow-xl dark:border-[#2A3042] dark:bg-[#1E2230] dark:text-slate-100 ${className}`}>
      {children}
    </div>,
    document.body
  );
}
