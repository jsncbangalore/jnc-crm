/** The text of a lead's task or note. A WhatsApp link made by a flow becomes a button that opens the typed message. */
import React from 'react';
import { MessageCircle } from 'lucide-react';

const LINK = /\s*(https:\/\/wa\.me\/\d{11,15}\?text=\S+)\s*$/;

export default function ActivityText({ text, className }: { text: string; className: string }) {
  const link = LINK.exec(text)?.[1];
  return (
    <>
      <p className={`${className} whitespace-pre-line break-words`}>{link ? text.replace(LINK, '') : text}</p>
      {link && (
        <a href={link} target="_blank" rel="noopener noreferrer" className="mt-1.5 inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-800">
          <MessageCircle size={14} aria-hidden="true" /> Open WhatsApp
        </a>
      )}
    </>
  );
}
