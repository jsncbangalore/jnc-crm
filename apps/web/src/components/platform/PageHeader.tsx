/** The same top of every platform page: an optional way back, the title, one line of text, and the page's buttons */
import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';

export function PageHeader({ title, text, back, children }: { title: React.ReactNode; text?: React.ReactNode; back?: { to: string; label: string }; children?: React.ReactNode }) {
  return (
    <div className="space-y-2">
      {back && <Link to={back.to} className="inline-flex items-center gap-1 text-sm font-semibold text-crm-blue hover:underline"><ArrowLeft size={16} aria-hidden="true" /> {back.label}</Link>}
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-200 pb-4 dark:border-[#2A3042]">
        <div className="min-w-0">
          <h1 className="text-2xl font-black tracking-tight text-slate-900 dark:text-white">{title}</h1>
          {text && <p className="mt-1 max-w-3xl text-sm text-slate-600 dark:text-slate-400">{text}</p>}
        </div>
        {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
      </div>
    </div>
  );
}
