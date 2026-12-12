/** A yes/no question inside the app, in place of the browser's own popup: `if (await askConfirm({ ... }))`. */
import React, { useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';

interface Question {
  title: string;
  text?: string;
  /** The button that goes on, for example "Clear list" */
  yes: string;
  no?: string;
  danger?: boolean;
}

function ConfirmDialog({ title, text, yes, no = 'Cancel', danger, onAnswer }: Question & { onAnswer: (yes: boolean) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => ref.current?.showModal(), []);
  return (
    <dialog
      ref={ref}
      aria-labelledby="confirm-title"
      // Escape answers "no" here and must not close the form underneath
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => {
        e.preventDefault();
        onAnswer(false);
      }}
      onClick={(e) => e.target === ref.current && onAnswer(false)}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-slate-200 bg-white p-0 text-left text-slate-900 shadow-2xl backdrop:bg-black/60 dark:border-[#2A3042] dark:bg-[#181B26] dark:text-slate-100"
    >
      <div className="p-5">
        <h2 id="confirm-title" className="text-base font-bold">{title}</h2>
        {text && <p className="mt-2 whitespace-pre-line text-sm text-slate-700 dark:text-slate-300">{text}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            autoFocus
            onClick={() => onAnswer(false)}
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold hover:bg-slate-100 dark:border-[#2A3042] dark:hover:bg-white/5"
          >
            {no}
          </button>
          <button
            type="button"
            onClick={() => onAnswer(true)}
            className={danger ? 'rounded-lg bg-red-600 px-4 py-2 text-sm font-bold text-white hover:bg-red-700' : 'btn-primary px-4 py-2 text-sm font-bold'}
          >
            {yes}
          </button>
        </div>
      </div>
    </dialog>
  );
}

export function askConfirm(question: Question): Promise<boolean> {
  return new Promise((resolve) => {
    const before = document.activeElement as HTMLElement | null;
    const box = document.body.appendChild(document.createElement('div'));
    const root = createRoot(box);
    root.render(
      <ConfirmDialog
        {...question}
        onAnswer={(yes) => {
          root.unmount();
          box.remove();
          before?.focus?.();
          resolve(yes);
        }}
      />,
    );
  });
}
