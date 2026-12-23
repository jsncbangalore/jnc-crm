import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { X, Printer, FileText, ZoomIn, ZoomOut } from 'lucide-react';
import RelatedDocumentsPanel from '../common/RelatedDocumentsPanel';

export interface QuoteViewAction {
  label: string;
  icon: React.ReactNode;
  onClick: () => void;
  /** The one main step for this quotation: drawn filled green */
  primary?: boolean;
  title?: string;
}

interface Props {
  quote: any;
  /** The same sheet that is printed (already escaped) */
  sheetHtml: string;
  statusLabel: string;
  statusClass: string;
  onPrint: () => void;
  actions?: QuoteViewAction[];
  onClose: () => void;
}

// One look for every toolbar button, the same as the invoice window
const TOOL_BTN =
  'inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-xs font-semibold whitespace-nowrap bg-white hover:bg-slate-100 dark:bg-white/5 dark:hover:bg-white/10 text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-white/10 transition-colors disabled:opacity-50';
const MAIN_BTN =
  'inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg text-xs font-bold whitespace-nowrap bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm transition-colors';

const SHEET_CSS = `
  html,body{margin:0;background:#fff;color:#111;}
  body{font-family:'Segoe UI',Arial,sans-serif;font-size:12px;line-height:1.45;padding:24px;box-sizing:border-box;}
  table{font-size:12px;}
`;

export default function QuotationViewModal({ quote, sheetHtml, statusLabel, statusClass, onPrint, actions = [], onClose }: Props) {
  const [zoom, setZoom] = useState(0.9);
  const [sheetHeight, setSheetHeight] = useState(1123);
  const bodyRef = useRef<HTMLDivElement>(null);
  // On a narrow screen start small enough that the whole page width shows
  useEffect(() => {
    const w = bodyRef.current?.clientWidth;
    if (w) setZoom(Math.max(0.4, Math.min(0.9, +((w - 32) / 794).toFixed(2))));
  }, []);
  const total = Number(quote.totalAmount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  return (
    <div className="!mt-0 fixed inset-0 z-[60] flex items-center justify-center p-2 sm:p-4 bg-black/80 backdrop-blur-sm" role="dialog" aria-label={`Quotation ${quote.quoteNumber}`}>
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 16 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        className="bg-white dark:bg-[#181B26] border border-slate-200 dark:border-[#2A3042] rounded-2xl w-full max-w-5xl h-[94vh] flex flex-col shadow-2xl overflow-hidden"
      >
        {/* Title and one row of buttons */}
        <div className="flex items-center justify-between p-3 sm:p-4 border-b border-slate-200 dark:border-[#2A3042] bg-slate-50 dark:bg-[#1E2230] flex-wrap gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-lg flex items-center justify-center bg-amber-50 dark:bg-crm-amber/20 text-amber-700 dark:text-crm-amber border border-amber-200 dark:border-transparent">
              <FileText size={16} />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-slate-950 dark:text-white flex items-center gap-2 flex-wrap">
                <span>Quotation</span>: <span className="font-mono text-amber-700 dark:text-crm-amber">{quote.quoteNumber}</span>
                <span className={`px-2 py-0.5 rounded text-[10px] font-black uppercase border ${statusClass}`}>{statusLabel}</span>
              </h3>
              <p className="text-[11px] text-slate-600 dark:text-slate-400 font-medium truncate">
                {quote.customerName || quote.lead?.customerName || quote.contact?.name || 'No customer'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap justify-end">
            <button type="button" onClick={onPrint} className={TOOL_BTN} title="Print or save as PDF">
              <Printer size={14} className="text-crm-blue" /> Print
            </button>
            {actions.map((a) => (
              <button key={a.label} type="button" onClick={a.onClick} className={a.primary ? MAIN_BTN : TOOL_BTN} title={a.title || a.label}>
                {a.icon} {a.label}
              </button>
            ))}
            <button
              type="button"
              aria-label="Close"
              onClick={onClose}
              className="w-8 h-8 rounded-lg hover:bg-slate-200 dark:hover:bg-white/10 text-slate-700 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white flex items-center justify-center ml-1"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Linked documents: one thin line under the buttons */}
        <div className="px-3 sm:px-4 py-2 border-b border-slate-200 dark:border-[#2A3042] bg-white dark:bg-[#181B26] shrink-0 empty:hidden">
          <RelatedDocumentsPanel key={`${quote.id}-${quote.status}-${quote.updatedAt || ''}`} type="quotation" id={quote.id} compact />
        </div>

        {/* The quotation sheet, exactly as it prints */}
        <div ref={bodyRef} className="p-3 sm:p-6 overflow-auto min-h-0 flex-1 bg-[#0B0D14]">
          <div style={{ width: 794 * zoom, height: sheetHeight * zoom }} className="mx-auto">
            <iframe
              title={`Quotation ${quote.quoteNumber}`}
              sandbox="allow-same-origin"
              srcDoc={`<!DOCTYPE html><html><head><meta charset="utf-8"><style>${SHEET_CSS}</style></head><body>${sheetHtml}</body></html>`}
              onLoad={(e) => {
                const h = e.currentTarget.contentDocument?.documentElement.scrollHeight;
                if (h) setSheetHeight(Math.max(h, 1123));
              }}
              style={{ width: 794, height: sheetHeight, transform: `scale(${zoom})`, transformOrigin: 'top left', border: 0, background: '#fff' }}
              className="shadow-2xl rounded-sm"
            />
          </div>
        </div>

        {/* Footer: total and zoom */}
        <div className="p-3 border-t border-slate-200 dark:border-[#2A3042] bg-slate-50 dark:bg-[#1E2230] flex justify-between items-center text-xs text-slate-500 dark:text-slate-400 shrink-0 gap-2">
          <span className="font-mono truncate">
            Quotation #{quote.quoteNumber} | Total: ₹{total}
          </span>
          <div className="flex items-center gap-3">
            <div className="flex items-center bg-slate-200/80 dark:bg-[#141722] rounded-lg p-0.5 border border-slate-300 dark:border-[#2A3042]">
              <button type="button" onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.1).toFixed(2)))} disabled={zoom <= 0.5} className="p-1 rounded text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-white/10 disabled:opacity-30" title="Zoom out">
                <ZoomOut size={13} />
              </button>
              <span className="text-[11px] font-mono font-bold px-2 text-slate-800 dark:text-slate-200 min-w-[38px] text-center">{Math.round(zoom * 100)}%</span>
              <button type="button" onClick={() => setZoom((z) => Math.min(1.5, +(z + 0.1).toFixed(2)))} disabled={zoom >= 1.5} className="p-1 rounded text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-white/10 disabled:opacity-30" title="Zoom in">
                <ZoomIn size={13} />
              </button>
              <button type="button" onClick={() => setZoom(0.8)} className={`px-2 py-0.5 rounded text-[10px] font-semibold ${zoom === 0.8 ? 'bg-crm-blue text-white' : 'text-slate-700 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'}`}>
                Fit Page
              </button>
              <button type="button" onClick={() => setZoom(1)} className={`px-2 py-0.5 rounded text-[10px] font-semibold ${zoom === 1 ? 'bg-crm-blue text-white' : 'text-slate-700 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'}`}>
                100%
              </button>
            </div>
            <button type="button" onClick={onClose} className="btn-ghost text-xs px-5">Close</button>
          </div>
        </div>
      </motion.div>
    </div>
  );
}

