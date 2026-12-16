/**
 * One box to type in or pick from. Typing shortens the list; the arrow shows all of it.
 * - With `onText` people may also keep their own words (an item that is not in the list).
 * - Without it only something from the list counts: other words are cleared when they leave the box.
 */
import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown } from 'lucide-react';

export interface TypeOption {
  value: string;
  label: string;
  hint?: string;
}
interface Props {
  options: TypeOption[];
  value: string;
  onChange: (value: string) => void;
  /** own words: what is shown while nothing from the list is chosen */
  text?: string;
  onText?: (text: string) => void;
  /** Takes out what does not belong here, so the box always shows what is kept */
  clean?: (text: string) => string;
  /** Only a row that is clicked counts, not the same words typed by hand: two people can have one name */
  clickOnly?: boolean;
  placeholder?: string;
  /** a first line that empties the choice, for example "Not set" */
  empty?: string;
  id?: string;
  label?: string;
  className?: string;
  boxClassName?: string;
  disabled?: boolean;
  required?: boolean;
  maxLength?: number;
  /** a small arrow, for a narrow column */
  tight?: boolean;
}

const MAX_SHOWN = 100;

export function TypeSelect({ options, value, onChange, text = '', onText, clean = (t) => t, clickOnly, placeholder, empty, id, label, className = 'input w-full text-sm', boxClassName = '', disabled, required, maxLength, tight }: Props) {
  const own = useId();
  const listId = `${id || own}-list`;
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState<string | null>(null); // the search while typing; null = show everything
  const [at, setAt] = useState(-1);
  const [place, setPlace] = useState<React.CSSProperties>({});

  const chosen = options.find((o) => o.value === value && value !== '');
  const shown = typed !== null ? typed : chosen ? chosen.label : onText ? text : '';
  const words = (typed || '').toLowerCase().split(/\s+/).filter(Boolean);
  const matches = words.length ? options.filter((o) => words.every((w) => `${o.label} ${o.hint || ''}`.toLowerCase().includes(w))) : options;
  const rows: TypeOption[] = [...(empty && !words.length ? [{ value: '', label: empty }] : []), ...matches.slice(0, MAX_SHOWN)];

  useLayoutEffect(() => {
    if (!open) return;
    const put = () => {
      const box = input.current?.getBoundingClientRect();
      if (!box) return;
      const below = window.innerHeight - box.bottom - 12;
      const up = below < 200 && box.top > below;
      const width = Math.min(Math.max(box.width, 220), window.innerWidth - 16);
      setPlace({
        left: Math.max(8, Math.min(box.left, window.innerWidth - width - 8)), width, maxHeight: Math.min(320, up ? box.top - 12 : below),
        ...(up ? { bottom: window.innerHeight - box.top + 4 } : { top: box.bottom + 4 }),
      });
    };
    put();
    window.addEventListener('resize', put);
    window.addEventListener('scroll', put, true);
    return () => {
      window.removeEventListener('resize', put);
      window.removeEventListener('scroll', put, true);
    };
  }, [open]);
  useEffect(() => {
    list.current?.querySelector('[data-at]')?.scrollIntoView({ block: 'nearest' });
  }, [at]);

  const close = () => {
    setOpen(false);
    setTyped(null);
    setAt(-1);
  };
  const pick = (o: TypeOption) => {
    onChange(o.value);
    if (!o.value && onText) onText('');
    close();
  };
  const leave = () => {
    if (typed !== null && !clickOnly) {
      const same = options.filter((o) => o.label.toLowerCase() === typed.trim().toLowerCase());
      const exact = same.length === 1 ? same[0] : undefined; // two with one name: the person has to choose
      if (exact) {
        if (exact.value !== value) onChange(exact.value);
      } else if (!onText && !typed.trim() && value) onChange('');
    }
    close();
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) return setOpen(true);
      setAt((n) => Math.max(0, Math.min(rows.length - 1, n + (e.key === 'ArrowDown' ? 1 : -1))));
    } else if (e.key === 'Enter' && open) {
      const row = rows[at] || (!onText && words.length && matches.length ? matches[0] : undefined);
      if (row || onText) e.preventDefault(); // Enter picks here; it must not send the form
      if (row) pick(row);
      else if (onText) leave();
    } else if (e.key === 'Escape' && open) {
      e.preventDefault();
      e.stopPropagation(); // closes the list, not the window under it
      close();
    }
  };

  return (
    <div className={`relative min-w-0 ${boxClassName}`}>
      <input
        ref={input} id={id} type="text" role="combobox" aria-label={label} aria-expanded={open} aria-controls={listId} aria-autocomplete="list" autoComplete="off"
        aria-activedescendant={open && at >= 0 ? `${listId}-${at}` : undefined}
        className={`${className} ${tight ? '!pl-1.5 !pr-4' : '!pr-8'}`} placeholder={placeholder || (empty ?? (onText ? 'Type or pick' : 'Type to search'))} value={shown} disabled={disabled} required={required} maxLength={maxLength}
        onFocus={(e) => e.currentTarget.select()}
        onClick={() => setOpen(true)}
        onChange={(e) => {
          const next = clean(e.target.value);
          setTyped(next);
          setOpen(true);
          setAt(-1);
          onText?.(next);
        }}
        onKeyDown={onKey}
        onBlur={leave}
      />
      <button
        type="button" tabIndex={-1} aria-label="Show the list" disabled={disabled}
        onMouseDown={(e) => {
          e.preventDefault();
          if (open) return close();
          input.current?.focus();
          setTyped(null);
          setOpen(true);
        }}
        className={`absolute inset-y-0 right-0 flex ${tight ? 'w-4' : 'w-8'} items-center justify-center text-slate-500 dark:text-slate-400`}
      >
        <ChevronDown size={tight ? 11 : 15} className={`transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {open && !disabled &&
        createPortal(
          <ul
            ref={list} id={listId} role="listbox" aria-label={label || placeholder || 'List'} style={{ position: 'fixed', zIndex: 1000, ...place }}
            className="overflow-y-auto rounded-xl border border-slate-300 bg-white p-1 text-left text-sm shadow-2xl dark:border-[#2A3042] dark:bg-[#181B26]"
            onMouseDown={(e) => e.preventDefault()} // the box keeps the cursor
          >
            {rows.map((o, i) => (
              <li
                key={o.value || 'empty'} id={`${listId}-${i}`} role="option" aria-selected={o.value === value} data-at={i === at ? '' : undefined}
                onClick={() => pick(o)} onMouseMove={() => at !== i && setAt(i)}
                className={`cursor-pointer rounded-lg px-3 py-2 ${i === at ? 'bg-crm-blue text-white' : o.value && o.value === value ? 'bg-crm-blue/10 font-semibold text-slate-900 dark:text-white' : o.value ? 'text-slate-900 dark:text-slate-100' : 'text-slate-600 dark:text-slate-400'}`}
              >
                {o.label}
                {o.hint && <span className={`ml-2 text-xs ${i === at ? 'text-white/80' : 'text-slate-600 dark:text-slate-400'}`}>{o.hint}</span>}
              </li>
            ))}
            {!matches.length && <li className="px-3 py-2.5 text-slate-600 dark:text-slate-400">{onText && typed?.trim() ? `Not in the list. "${typed.trim()}" is kept as your own text.` : 'Nothing found.'}</li>}
            {matches.length > MAX_SHOWN && <li className="px-3 py-2 text-xs text-slate-600 dark:text-slate-400">{matches.length - MAX_SHOWN} more. Type to find them.</li>}
          </ul>,
          document.body,
        )}
    </div>
  );
}
