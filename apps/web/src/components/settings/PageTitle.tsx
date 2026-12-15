/** The same heading on every Settings page */
import React from 'react';

export const PageTitle = ({ title, text, children }: { title: string; text?: string; children?: React.ReactNode }) => (
  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4 dark:border-[#2A3042]">
    <div className="min-w-0">
      <h1 className="text-2xl font-black tracking-tight text-slate-900 dark:text-white">{title}</h1>
      {text && <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{text}</p>}
    </div>
    {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
  </div>
);
