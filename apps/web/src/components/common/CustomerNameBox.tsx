/** A name box that knows earlier customers: pick one and the form gets the details that were saved last time. */
import React, { useMemo } from 'react';
import { RememberedCustomer } from '../../hooks/useRemembered';
import { TypeSelect } from './TypeSelect';

interface Props {
  id: string;
  label: string;
  value: string;
  people: RememberedCustomer[];
  onText: (name: string) => void;
  clean?: (name: string) => string;
  onPick: (customer: RememberedCustomer) => void;
  onBlur?: () => void;
  error?: string | null;
  placeholder?: string;
  maxLength?: number;
  required?: boolean;
  className?: string;
  labelClassName?: string;
}

export function CustomerNameBox({ id, label, value, people, onText, clean, onPick, onBlur, error, placeholder, maxLength = 100, required, className, labelClassName = 'mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300' }: Props) {
  const options = useMemo(() => people.map((p, i) => ({ value: String(i), label: p.name, hint: [p.company !== p.name && p.company, p.phone, p.gstin].filter(Boolean).join(' · ') || undefined })), [people]);
  return (
    <div onBlur={onBlur}>
      <label htmlFor={id} className={labelClassName}>{label} {required && <span className="text-red-500" aria-hidden="true">*</span>}</label>
      <TypeSelect
        id={id} options={options} value="" onChange={(i) => people[Number(i)] && i !== '' && onPick(people[Number(i)])} text={value} onText={onText} clean={clean} clickOnly placeholder={placeholder} maxLength={maxLength} required={required}
        className={`${className || 'h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs font-medium text-slate-900 outline-none focus:border-crm-blue dark:border-[#2A3042] dark:bg-[#1E2230] dark:text-white'} ${error ? '!border-red-500' : ''}`}
      />
      {error && <p className="mt-1 text-[11px] font-semibold text-red-600 dark:text-red-400">{error}</p>}
    </div>
  );
}
