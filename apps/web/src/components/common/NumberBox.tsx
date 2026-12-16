/** A number box that can be emptied while typing. It only falls back to a number when you leave it. */
import React, { useEffect, useState } from 'react';

interface Props extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> {
  value: number;
  onChange: (value: number) => void;
  /** Used when the box is left empty */
  fallback?: number;
  whole?: boolean;
}

export function NumberBox({ value, onChange, fallback = 0, whole, min, max, onBlur, ...rest }: Props) {
  const [text, setText] = useState(String(value ?? ''));
  useEffect(() => {
    setText((now) => (now !== '' && Number(now) === Number(value) ? now : String(value ?? '')));
  }, [value]);

  return (
    <input
      {...rest} type="text" inputMode={whole ? 'numeric' : 'decimal'} value={text}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => {
        // Keep the digits and one dot, with two places after it
        const [front, ...back] = e.target.value.replace(/[^\d.]/g, '').split('.');
        const next = (front + (whole || !back.length ? '' : `.${back.join('').slice(0, 2)}`)).replace(/^0+(?=\d)/, '');
        if (max !== undefined && Number(next) > Number(max)) return;
        setText(next);
        if (next !== '' && next !== '.') onChange(Number(next));
      }}
      onBlur={(e) => {
        const n = text === '' || text === '.' ? fallback : Number(text);
        const done = min !== undefined && n < Number(min) ? Number(min) : n;
        setText(String(done));
        if (done !== value) onChange(done);
        onBlur?.(e);
      }}
    />
  );
}
