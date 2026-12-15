/** Make a new document from a saved one: choose what, choose the items, check the filled-in form and save. */
import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Copy, FileMinus, FileText, Receipt, Truck } from 'lucide-react';
import { invoicesApi } from '../services/api';
import CreateDocumentModal, { DocumentPrefill } from '../components/invoices/CreateDocumentModal';
import { ErrorNote, Loading, control, dayOf, mainBtn, num, plainBtn, serverMessage, tableBox, tbodyCls, theadCls } from '../components/inventory/inventoryUi';
import { useAllowedPages } from '../hooks/useAllowedPages';
import { inr } from '../utils/billTotals';
import { DOC_NAME } from '../utils/documentNames';

type Group = 'billed' | 'sent' | 'credited';
interface Paper {
  id: string;
  number: string;
  docType: string;
  isVoided: boolean;
  total: number;
  date: string;
}
interface View {
  source: Paper & Omit<DocumentPrefill, 'docType' | 'lines'>;
  targets: string[];
  why: string | null;
  from: Paper | null;
  made: Paper[];
  alsoBilledBy: Paper[];
  paid: number;
  stock: { by: string; direct: boolean } | null;
  lines: (DocumentPrefill['lines'][number] & { key: string; left: Record<Group, number> })[];
}

const soft = 'text-slate-600 dark:text-slate-400';
const GROUP: Record<string, Group> = { tax_invoice: 'billed', sez_invoice: 'billed', delivery_challan: 'sent', credit_note: 'credited' };
const DONE: Record<Group, string> = { billed: 'billed', sent: 'sent', credited: 'credited' };
const CHOICE: Record<string, [string, string, typeof FileText]> = {
  tax_invoice: ['Tax invoice', 'Bill the customer with GST', Receipt],
  sez_invoice: ['SEZ invoice', 'Bill an SEZ customer without GST, under LUT', Receipt],
  delivery_challan: ['Delivery challan', 'Send the goods', Truck],
  credit_note: ['Credit note', 'Goods came back, or the price was wrong', FileMinus],
  copy: ['A copy', 'The same document for a new sale', Copy],
};

const PaperLink = ({ p }: { p: Paper }) => (
  <Link to={`/invoices?invoiceId=${p.id}`} className={`font-semibold text-crm-blue hover:underline ${p.isVoided ? 'line-through' : ''}`}>{DOC_NAME[p.docType] || 'Document'} {p.number}</Link>
);

export default function ConvertDocumentPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { canCreateEdit } = useAllowedPages();
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [to, setTo] = useState('');
  const [picked, setPicked] = useState<{ on: boolean; quantity: string }[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [prefill, setPrefill] = useState<DocumentPrefill | null>(null);

  const load = useCallback(async () => {
    try {
      const { data } = await invoicesApi.convertView(id);
      setView(data);
      setError(null);
    } catch (err) {
      setError(serverMessage(err, 'The document could not be loaded.'));
    }
  }, [id]);
  useEffect(() => {
    setView(null);
    setTo('');
    void load();
  }, [load]);

  const back = <Link to={`/invoices?invoiceId=${id}`} className="inline-flex items-center gap-1.5 text-sm font-semibold text-crm-blue hover:underline"><ArrowLeft size={15} aria-hidden="true" /> Back to the document</Link>;
  if (!view) return <div className="space-y-4">{back}{error ? <ErrorNote>{error}</ErrorNote> : <Loading label="Loading the document..." />}</div>;

  const { source, lines } = view;
  const canCopy = !['credit_note', 'debit_note'].includes(source.docType);
  const choices = canCreateEdit('invoices') ? [...view.targets, ...(canCopy ? ['copy'] : [])] : [];
  const group = GROUP[to];
  const made = view.made.filter((p) => !p.isVoided && GROUP[p.docType] === group);
  const nothingLeft = Boolean(group) && lines.every((l) => l.left[group] <= 0);

  const choose = (next: string) => {
    const g = GROUP[next];
    setTo(next);
    setProblem(null);
    setPicked(lines.map((l) => {
      const n = next === 'copy' ? l.quantity : l.left[g];
      return { on: n > 0, quantity: String(n > 0 ? n : l.quantity) };
    }));
  };
  const change = (n: number, patch: Partial<{ on: boolean; quantity: string }>) => setPicked((all) => all.map((p, i) => (i === n ? { ...p, ...patch } : p)));

  const go = () => {
    const chosen = lines.map((l, i) => ({ l, p: picked[i] })).filter((x) => x.p.on);
    if (!chosen.length) return setProblem('Tick at least one item.');
    const wrong = chosen.find((x) => !Number.isInteger(Number(x.p.quantity)) || !(Number(x.p.quantity) > 0));
    if (wrong) return setProblem(`Enter a whole number for ${wrong.l.description.split('\n')[0]}.`);
    setProblem(null);
    const copy = to === 'copy';
    const toChallan = (copy ? source.docType : to) === 'delivery_challan';
    const { id: _id, number: _number, docType: _type, isVoided: _void, total: _total, date: _date, ...details } = source;
    setPrefill({
      ...details,
      docType: (copy ? source.docType : to) as DocumentPrefill['docType'],
      // A copy is a new sale: nothing of the old one is tied to it
      ...(copy
        ? { orderId: undefined, buyerOrderNo: undefined, poDate: undefined }
        : {
            convertFromId: source.id, convertFromNumber: source.number, paid: GROUP[to] === 'billed' ? view.paid : 0,
            orderId: to === 'credit_note' ? undefined : details.orderId,
            stockTakenBy: to !== 'credit_note' ? view.stock?.by : undefined, stockDone: to !== 'credit_note' && Boolean(view.stock?.direct),
          }),
      referenceNo: to === 'credit_note' ? source.number : undefined,
      notes: to === 'credit_note' ? '' : details.notes,
      // The terms of a challan say nothing about paying the bill, and a proforma asks for an advance
      paymentTerms: !copy && (toChallan || source.docType === 'delivery_challan' || source.docType === 'proforma_invoice') ? undefined : details.paymentTerms,
      lines: chosen.map(({ l, p }) => ({ skuId: l.skuId, description: l.description, hsnCode: l.hsnCode, unit: l.unit, unitPrice: l.unitPrice, taxRate: l.taxRate, quantity: Number(p.quantity), sourceKey: copy ? undefined : l.key })),
    });
  };

  return (
    <div className="space-y-5">
      {back}
      <div>
        <h1 className="text-xl font-bold text-slate-950 dark:text-white sm:text-2xl">Convert {DOC_NAME[source.docType] || 'document'} {source.number}</h1>
        <p className={`text-sm ${soft}`}>The old document stays as it is. The new one gets its own number.</p>
      </div>
      <ErrorNote>{error}</ErrorNote>

      <div className="grid items-start gap-5 lg:grid-cols-[320px_minmax(0,1fr)]">
        <section aria-label="The document you have" className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-900 dark:border-[#2A3042] dark:bg-[#181B26] dark:text-slate-100">
          <h2 className="mb-3 font-bold">What you have</h2>
          <dl className="space-y-2">
            {([
              ['Customer', source.customerName], ['Date', dayOf(source.date)], ['Total', inr(source.total)], ...(view.paid > 0 ? [['Paid on it', inr(view.paid)]] : []),
            ] as [string, string][]).map(([k, v]) => <div key={k}><dt className={`text-xs ${soft}`}>{k}</dt><dd className="break-words font-semibold">{v}</dd></div>)}
          </dl>
          {(view.from || view.made.length > 0) && (
            <div className="mt-4 space-y-2 border-t border-slate-200 pt-3 dark:border-[#2A3042]">
              {view.from && <p><span className={`block text-xs ${soft}`}>Made from</span><PaperLink p={view.from} /></p>}
              {view.made.length > 0 && <div><span className={`block text-xs ${soft}`}>Already made from it</span><ul className="space-y-1">{view.made.map((p) => <li key={p.id}><PaperLink p={p} />{p.isVoided && <span className={soft}> (void)</span>}</li>)}</ul></div>}
            </div>
          )}
        </section>

        <div className="space-y-5">
          <section aria-label="What do you want to make?">
            <h2 className="mb-2 font-bold text-slate-950 dark:text-white">What do you want to make?</h2>
            {view.why && <p className="mb-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">{view.why}</p>}
            {!choices.length ? (
              <p className={`text-sm ${soft}`}>{canCreateEdit('invoices') ? `A ${(DOC_NAME[source.docType] || 'document').toLowerCase()} cannot become another document.` : 'You can look at documents, but not make them. Ask your administrator.'}</p>
            ) : (
              <div role="radiogroup" aria-label="New document" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {choices.map((c) => {
                  const [title, text, Icon] = CHOICE[c];
                  const all = GROUP[c] && lines.every((l) => l.left[GROUP[c]] <= 0);
                  return (
                    <button key={c} type="button" role="radio" aria-checked={to === c} onClick={() => choose(c)} className={`rounded-xl border bg-white p-4 text-left dark:bg-[#181B26] ${to === c ? 'border-crm-blue ring-1 ring-crm-blue' : 'border-slate-200 hover:border-slate-400 dark:border-[#2A3042] dark:hover:border-slate-500'}`}>
                      <Icon size={20} className="mb-2 text-crm-blue" aria-hidden="true" />
                      <span className="block font-bold text-slate-950 dark:text-white">{title}</span>
                      <span className={`block text-sm ${soft}`}>{text}</span>
                      {all && <span className="mt-1 block text-xs font-bold text-amber-800 dark:text-amber-300">Everything is {DONE[GROUP[c]]} already</span>}
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {to && (
            <section aria-label="Items" className="space-y-3">
              <h2 className="font-bold text-slate-950 dark:text-white">Which items?</h2>
              {nothingLeft && (
                <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
                  <b>Everything here is {DONE[group]} already.</b> Open {made.length ? made.map((p, i) => <React.Fragment key={p.id}>{i > 0 && ', '}<PaperLink p={p} /></React.Fragment>) : 'the documents made from it'} first. Tick an item only if you really need another one.
                </div>
              )}
              {group === 'billed' && view.alsoBilledBy.length > 0 && (
                <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
                  <b>Check first:</b> there is an invoice for the same order or proforma: {view.alsoBilledBy.map((p, i) => <React.Fragment key={p.id}>{i > 0 && ', '}<PaperLink p={p} /></React.Fragment>)}. Do not bill the same goods twice.
                </div>
              )}
              <div className={tableBox}>
                <table className="w-full text-sm">
                  <thead className={theadCls}>
                    <tr>
                      <th className="w-10 px-3 py-2.5"><span className="sr-only">Use</span></th>
                      <th className="px-2 py-2.5">Item</th>
                      {group && <th className="px-2 py-2.5 text-right">Left</th>}
                      <th className="px-3 py-2.5 text-right">Quantity</th>
                    </tr>
                  </thead>
                  <tbody className={tbodyCls}>
                    {lines.map((l, i) => (
                      <tr key={i}>
                        <td className="px-3 py-2.5"><input type="checkbox" aria-label={`Use ${l.description.split('\n')[0]}`} checked={picked[i]?.on || false} onChange={(e) => change(i, { on: e.target.checked })} /></td>
                        <td className="px-2 py-2.5"><span className="break-words font-semibold">{l.description.split('\n')[0]}</span><span className={`block text-xs ${soft}`}>{inr(l.unitPrice)} each</span></td>
                        {group && <td className="whitespace-nowrap px-2 py-2.5 text-right tabular-nums">{num(l.left[group])} of {num(l.quantity)}</td>}
                        <td className="px-3 py-2.5 text-right"><input type="number" min={1} step={1} inputMode="numeric" aria-label={`Quantity of ${l.description.split('\n')[0]}`} disabled={!picked[i]?.on} value={picked[i]?.quantity || ''} onChange={(e) => change(i, { quantity: e.target.value })} className={`${control} w-20 text-right tabular-nums`} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {group === 'billed' && view.paid > 0 && <p className="text-sm text-slate-800 dark:text-slate-200">The {inr(view.paid)} paid on this proforma is taken over to the new invoice.</p>}
              <ErrorNote>{problem}</ErrorNote>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => navigate(`/invoices?invoiceId=${id}`)} className={plainBtn}>Cancel</button>
                <button type="button" onClick={go} className={mainBtn}>Fill in the form <ArrowRight size={15} aria-hidden="true" /></button>
              </div>
            </section>
          )}
        </div>
      </div>

      {prefill && (
        <CreateDocumentModal
          isOpen prefill={prefill} onClose={() => { setPrefill(null); void load(); }}
          onCreated={(doc: any) => navigate(`/invoices?invoiceId=${doc.id}`, { replace: true })}
        />
      )}
    </div>
  );
}
