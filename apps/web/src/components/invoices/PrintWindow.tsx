/** Print, download or email a document: the pages on the left, the choices on the right. What you see is what comes out. */
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Download, Mail, Minus, Plus, Printer } from 'lucide-react';
import { Invoice } from '../../types';
import { invoicesApi } from '../../services/api';
import { executeDirectPrint, isMobileOrTabletDevice } from '../../utils/directPrint';
import { canStore } from '../../utils/cookieConsent';
import { COPY_LABELS, DOC_NAME } from '../../utils/documentNames';
import { AccessibleModal } from '../common/AccessibleModal';
import { ErrorNote, Loading, control, countOf, mainBtn, plainBtn, serverMessage } from '../inventory/inventoryUi';
import InvoiceDocumentTemplate from './InvoiceDocumentTemplate';

const KEY = 'crm_print_choices';
interface Choices {
  paper: 'A4' | 'A5';
  mono: boolean;
  /** False: the paper has the company's head printed on it */
  head: boolean;
  /** How many of each copy, by its place in the list of the document type */
  copies: Record<string, number[]>;
}
const START: Choices = { paper: 'A4', mono: false, head: true, copies: {} };
const remembered = (): Choices => {
  try {
    const c = JSON.parse(localStorage.getItem(KEY) || '{}');
    return { ...START, ...c, paper: c.paper === 'A5' ? 'A5' : 'A4', copies: c.copies && typeof c.copies === 'object' ? c.copies : {} };
  } catch {
    return START;
  }
};

const PAGE = 733; // 194 mm: the printed width
const MAX = 10;
const soft = 'text-slate-600 dark:text-slate-400';

export function PrintWindow({ document: doc, onClose }: { document: Invoice; onClose: () => void }) {
  const [full, setFull] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [choice, setChoice] = useState<Choices>(remembered);
  const [busy, setBusy] = useState<'print' | 'pdf' | 'mail' | null>(null);
  const [mail, setMail] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const pages = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.7);
  const mobile = isMobileOrTabletDevice();

  useEffect(() => {
    let live = true;
    invoicesApi
      .get(doc.id)
      .then((r) => live && setFull(r.data))
      .catch((err) => live && setError(serverMessage(err, 'The document could not be loaded.')));
    return () => {
      live = false;
    };
  }, [doc.id]);
  useEffect(() => {
    try {
      if (canStore('preferences')) localStorage.setItem(KEY, JSON.stringify(choice));
    } catch {
      /* private window: the choices count for this time only */
    }
  }, [choice]);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => setScale(Math.min(1, (el.clientWidth - 24) / PAGE));
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    return () => watch.disconnect();
  }, [full]);

  const type = doc.docType === 'tax_invoice' && doc.isSez ? 'sez_invoice' : doc.docType || 'tax_invoice';
  const labels = COPY_LABELS[type] || COPY_LABELS.tax_invoice;
  const counts = labels.map((_, i) => choice.copies[type]?.[i] ?? (i === 0 ? 1 : 0));
  const total = counts.reduce((a, b) => a + b, 0);
  const setCount = (i: number, n: number) => {
    setNotice(null);
    setChoice((c) => ({ ...c, copies: { ...c.copies, [type]: counts.map((x, j) => (j === i ? Math.max(0, Math.min(MAX, n)) : x)) } }));
  };
  const chosen = labels.flatMap((label, i) => Array.from({ length: counts[i] }, () => label));
  const name = `${(DOC_NAME[type] || 'Document').replace(/ /g, '_')}_${doc.invoiceNumber.replace(/[/\\]/g, '_')}`;

  const pdf = async () => (await invoicesApi.downloadPdf(doc.id, { copyLabel: chosen.join('|'), paperSize: choice.paper, ...(choice.head ? {} : { letterhead: '0' }), ...(choice.mono ? { mono: '1' } : {}) })).data as Blob;
  const run = async (what: 'print' | 'pdf' | 'mail', work: () => Promise<void>) => {
    setBusy(what);
    setError(null);
    setNotice(null);
    try {
      await work();
    } catch (err) {
      setError(serverMessage(err, what === 'mail' ? 'The email could not be sent.' : what === 'pdf' ? 'The PDF could not be made.' : 'Printing did not start. Download the PDF and print that.'));
    }
    setBusy(null);
  };
  const save = (data: Blob) => {
    const url = URL.createObjectURL(data);
    const a = window.document.createElement('a');
    a.href = url;
    a.download = `${name}.pdf`;
    window.document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  };

  const print = () => {
    // A phone prints from its own PDF viewer. The tab is opened now, while the press still counts as a press.
    const tab = mobile ? window.open('', '_blank') : null;
    void run('print', async () => {
      if (mobile) {
        const data = await pdf().catch((err) => {
          tab?.close();
          throw err;
        });
        if (tab) tab.location.href = URL.createObjectURL(new Blob([data], { type: 'application/pdf' }));
        else save(data);
        return;
      }
      const a5 = choice.paper === 'A5';
      const sheets = [...(pages.current?.querySelectorAll<HTMLElement>('[data-sheet]') || [])];
      const html = labels
        .flatMap((_, i) => Array.from({ length: counts[i] }, () => sheets.find((s) => s.dataset.sheet === String(i))?.innerHTML || ''))
        .map((sheet, n) => `<div class="${n ? 'print-sheet-break' : ''}" style="width:${PAGE}px;margin:0 auto;${a5 ? 'zoom:0.7117;' : ''}${choice.head ? '' : `padding-top:${a5 ? 42 : 30}mm;`}">${sheet}</div>`)
        .join('');
      const high = choice.head ? 278 : 278 - (a5 ? 42 : 30);
      const ok = await executeDirectPrint(html, { title: name, paperSize: choice.paper, monochrome: choice.mono, customCss: `#printable-tax-invoice { min-height: ${high}mm !important; box-shadow: none !important; }` });
      if (!ok) throw new Error('not printed');
    });
  };
  const send = (e: React.FormEvent) => {
    e.preventDefault();
    const to = (mail || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return setError('Enter a valid email address.');
    void run('mail', async () => {
      await invoicesApi.emailInvoice(doc.id, { recipientEmail: to });
      setMail(null);
      setNotice(`Sent to ${to}.`);
    });
  };

  const pick = (label: string, options: [string, boolean, () => void][]) => (
    <div>
      <p className="mb-1.5 text-sm font-bold text-slate-900 dark:text-white">{label}</p>
      <div className="flex gap-2" role="radiogroup" aria-label={label}>
        {options.map(([text, on, press]) => (
          <button key={text} type="button" role="radio" aria-checked={on} onClick={press} className={`${plainBtn} flex-1 ${on ? '!border-crm-blue ring-1 ring-crm-blue' : ''}`}>{text}</button>
        ))}
      </div>
    </div>
  );
  const set = (patch: Partial<Choices>) => setChoice((c) => ({ ...c, ...patch }));
  const profile = full?.companyProfile;
  const shown = labels.map((label, i) => [label, i, counts[i]] as const).filter(([, , n]) => n > 0);
  const sheetHeight = 1062;

  return (
    <AccessibleModal isOpen onClose={onClose} title="Print" subtitle={`${DOC_NAME[type] || 'Document'} ${doc.invoiceNumber}`} icon={<Printer size={20} />} maxWidth="max-w-6xl">
      <div className="flex flex-col-reverse gap-4 p-4 lg:h-[calc(90vh-96px)] lg:flex-row">
        {/* The pages */}
        <div ref={box} className="min-w-0 flex-1 overflow-y-auto rounded-xl bg-slate-200 p-3 dark:bg-[#0E1119]" aria-label="Pages">
          {!full ? (
            !error && <Loading label="Loading the pages..." />
          ) : !shown.length ? (
            <p className="py-16 text-center text-sm text-slate-700 dark:text-slate-300">Choose at least one copy.</p>
          ) : (
            <div ref={pages} className="space-y-4">
              {shown.map(([label, i, n]) => (
                <figure key={label} className="mx-auto" style={{ width: PAGE * scale }}>
                  <figcaption className="mb-1 text-xs font-semibold text-slate-700 dark:text-slate-300">{label}{n > 1 && ` × ${n}`}</figcaption>
                  <div className="overflow-hidden bg-white shadow-lg" style={{ filter: choice.mono ? 'grayscale(1)' : undefined }}>
                    <div style={{ zoom: scale, width: PAGE, minHeight: sheetHeight } as React.CSSProperties}>
                      {!choice.head && <div className="flex h-[113px] items-center justify-center text-sm text-slate-400">Free for the head printed on your paper</div>}
                      <div data-sheet={i}>
                        <InvoiceDocumentTemplate
                          invoice={full} profile={profile} signatoryConfig={full.signatorySettings} activeTemplate={type as any} invoiceLogo={profile?.logoUrl} copyLabel={label.toUpperCase()}
                          showLogoNotice={false} includeHeader={choice.head}
                        />
                      </div>
                    </div>
                  </div>
                </figure>
              ))}
            </div>
          )}
        </div>

        {/* The choices */}
        <div className="flex shrink-0 flex-col gap-5 lg:w-72 lg:overflow-y-auto lg:pr-1">
          <div>
            <p className="mb-1.5 text-sm font-bold text-slate-900 dark:text-white">Which copies?</p>
            <ul className="space-y-2">
              {labels.map((label, i) => (
                <li key={label} className="flex items-center justify-between gap-2">
                  <label className="flex min-w-0 cursor-pointer items-center gap-2 text-sm text-slate-900 dark:text-slate-100">
                    <input type="checkbox" className="h-4 w-4 shrink-0" checked={counts[i] > 0} onChange={(e) => setCount(i, e.target.checked ? 1 : 0)} />
                    {label}
                  </label>
                  <span className={`flex items-center gap-1 ${counts[i] ? '' : 'invisible'}`}>
                    <button type="button" aria-label={`One less: ${label}`} onClick={() => setCount(i, counts[i] - 1)} className={`${plainBtn} !p-1.5`}><Minus size={13} /></button>
                    <span className="w-6 text-center text-sm font-bold tabular-nums text-slate-900 dark:text-white">{counts[i]}</span>
                    <button type="button" aria-label={`One more: ${label}`} disabled={counts[i] >= MAX} onClick={() => setCount(i, counts[i] + 1)} className={`${plainBtn} !p-1.5`}><Plus size={13} /></button>
                  </span>
                </li>
              ))}
            </ul>
          </div>
          {pick('Paper', [['A4', choice.paper === 'A4', () => set({ paper: 'A4' })], ['A5', choice.paper === 'A5', () => set({ paper: 'A5' })]])}
          {pick('Colour', [['Colour', !choice.mono, () => set({ mono: false })], ['Black and white', choice.mono, () => set({ mono: true })]])}
          {pick('Company head', [['Print it', choice.head, () => set({ head: true })], ['On my paper', !choice.head, () => set({ head: false })]])}

          <ErrorNote>{error}</ErrorNote>
          {notice && <p role="status" className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-200">{notice}</p>}

          <div className="space-y-2 lg:mt-auto">
            <button type="button" disabled={!full || !total || busy !== null} onClick={print} className={`${mainBtn} w-full !py-2.5`}><Printer size={16} aria-hidden="true" /> {busy === 'print' ? 'Opening' : mobile ? 'Open to print' : `Print ${countOf(total, 'copy').replace('copys', 'copies')}`}</button>
            <button type="button" disabled={!full || !total || busy !== null} onClick={() => void run('pdf', async () => save(await pdf()))} className={`${plainBtn} w-full`}><Download size={15} aria-hidden="true" /> {busy === 'pdf' ? 'Making the PDF' : 'Download PDF'}</button>
            {mail === null ? (
              <button type="button" disabled={!full || busy !== null || doc.isVoided} onClick={() => setMail(full?.company?.billingEmail || full?.customerEmail || '')} className={`${plainBtn} w-full`}><Mail size={15} aria-hidden="true" /> Email</button>
            ) : (
              <form onSubmit={send} noValidate className="space-y-2">
                <label className="block text-sm font-semibold text-slate-800 dark:text-slate-200">Send to<input type="email" autoFocus value={mail} onChange={(e) => setMail(e.target.value)} className={`${control} mt-1 w-full font-normal`} /></label>
                <div className="flex gap-2"><button type="submit" disabled={busy !== null} className={`${mainBtn} flex-1`}>{busy === 'mail' ? 'Sending' : 'Send'}</button><button type="button" onClick={() => setMail(null)} className={plainBtn}>Cancel</button></div>
                <p className={`text-xs ${soft}`}>The customer gets one copy as a PDF.</p>
              </form>
            )}
            {!mobile && <p className={`text-xs ${soft}`}>After Print, Windows asks for the printer.{canStore('preferences') && ' Your choices here are remembered.'}</p>}
          </div>
        </div>
      </div>
    </AccessibleModal>
  );
}
