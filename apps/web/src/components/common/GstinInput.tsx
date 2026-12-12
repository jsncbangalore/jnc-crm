/**
 * A GST number box that the browser does not treat as a form field. Chrome and Edge take a GSTIN for a
 * driving licence number and offer to save it, and they ignore autocomplete="off" for that.
 */
import React, { forwardRef, useImperativeHandle, useLayoutEffect, useRef } from 'react';

interface Props {
  value: string;
  /** Gives back what was typed or pasted, already cleaned */
  onChange: (value: string) => void;
  clean: (text: string) => string;
  label: string;
  placeholder?: string;
  className?: string;
  id?: string;
  invalid?: boolean;
}

/** Letters before the cursor, so it stays in place when the text is cleaned */
function cursorIn(el: HTMLElement): number {
  const sel = window.getSelection();
  if (!sel?.rangeCount || !el.contains(sel.focusNode)) return (el.textContent || '').length;
  const range = document.createRange();
  range.selectNodeContents(el);
  range.setEnd(sel.focusNode!, sel.focusOffset);
  return range.toString().length;
}

export const GstinInput = forwardRef<HTMLDivElement, Props>(function GstinInput({ value, onChange, clean, label, placeholder, className = '', id, invalid }, ref) {
  const box = useRef<HTMLDivElement>(null);
  useImperativeHandle(ref, () => box.current as HTMLDivElement);

  const show = (text: string) => {
    const el = box.current;
    if (el && el.textContent !== text) el.textContent = text;
  };
  useLayoutEffect(() => show(value), [value]);

  const typed = () => {
    const el = box.current!;
    const raw = el.textContent || '';
    const text = clean(raw);
    if (text !== raw || el.childElementCount) {
      const at = clean(raw.slice(0, cursorIn(el))).length;
      el.textContent = text;
      if (el.firstChild) window.getSelection()?.collapse(el.firstChild, Math.min(at, text.length));
    }
    onChange(text);
  };

  return (
    <div
      ref={box}
      id={id}
      role="textbox"
      tabIndex={0}
      aria-label={label}
      aria-invalid={invalid || undefined}
      contentEditable
      suppressContentEditableWarning
      spellCheck={false}
      data-placeholder={placeholder}
      onInput={typed}
      onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
      onPaste={(e) => {
        e.preventDefault();
        document.execCommand('insertText', false, clean(e.clipboardData.getData('text/plain')));
      }}
      onDrop={(e) => e.preventDefault()}
      className={`cursor-text overflow-hidden whitespace-nowrap empty:before:text-slate-400 empty:before:content-[attr(data-placeholder)] ${className}`}
    />
  );
});
