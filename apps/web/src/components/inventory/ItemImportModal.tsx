/** Add or update many items from Excel or CSV. Only what the sheet says is saved. */
import React, { useEffect, useState } from 'react';
import { Download, FileSpreadsheet } from 'lucide-react';
import { AccessibleModal } from '../common/AccessibleModal';
import { inventoryApi } from '../../services/api';
import { ErrorNote, countOf, mainBtn, num, plainBtn, serverMessage, tableBox, tbodyCls, theadCls } from './inventoryUi';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onDone: (message: string) => void;
  /** Opens the upload for lists without codes */
  onSimple?: () => void;
  /** Opens the short sheet for a project */
  onProject?: () => void;
}

const COLUMNS = ['Item code', 'Name', 'Category', 'Unit', 'HSN', 'GST rate', 'Buying price', 'Selling price', 'Low level', 'Buy quantity', 'Quantity', 'Supplier'] as const;
type Column = (typeof COLUMNS)[number];
type Row = Partial<Record<Column, string>>;

/** The second page of the empty sheet: what each column is for, with an example */
const HELP: Record<Column, [string, string]> = {
  'Item code': ['Must fill. Your own short code', 'SMK-01'],
  Name: ['Must fill', 'Smoke detector'],
  Category: ['Optional', 'Detectors'],
  Unit: ['Optional', 'Nos'],
  HSN: ['Optional', '8531'],
  'GST rate': ['Optional', '18'],
  'Buying price': ['Optional. What you pay for one', '450'],
  'Selling price': ['Optional. What the customer pays for one', '700'],
  'Low level': ['Optional. The CRM warns you at this number', '10'],
  'Buy quantity': ['Optional. How many you usually buy', '50'],
  Quantity: ['Optional. How many you have now', '25'],
  Supplier: ['Optional. Who you usually buy from', 'ABC Traders'],
};

/** Other names people use for the same column */
const NAMES: Record<string, Column> = {
  itemcode: 'Item code', skucode: 'Item code', sku: 'Item code', code: 'Item code', partnumber: 'Item code',
  name: 'Name', itemname: 'Name', partvalue: 'Name', productname: 'Name', partname: 'Name', description: 'Name',
  category: 'Category', type: 'Category', unit: 'Unit', uom: 'Unit', hsn: 'HSN', hsncode: 'HSN', hsnsac: 'HSN',
  gstrate: 'GST rate', gst: 'GST rate', taxrate: 'GST rate', buyingprice: 'Buying price', costprice: 'Buying price', cost: 'Buying price',
  sellingprice: 'Selling price', unitprice: 'Selling price', price: 'Selling price', lowlevel: 'Low level', reorderpoint: 'Low level',
  minstock: 'Low level', lowstocklevel: 'Low level', buyquantity: 'Buy quantity', reorderqty: 'Buy quantity', quantity: 'Quantity', qty: 'Quantity',
  stock: 'Quantity', instock: 'Quantity', quantityonhand: 'Quantity', supplier: 'Supplier', suppliername: 'Supplier', usualsupplier: 'Supplier',
};
const plain = (s: unknown) => String(s ?? '').toLowerCase().replace(/\(.*?\)/g, '').replace(/[^a-z]/g, '');

function readSheet(cells: any[][]): Row[] {
  const at = cells.findIndex((r) => {
    const found = new Set(r.map((c) => NAMES[plain(c)]).filter(Boolean));
    return found.has('Item code') && found.has('Name');
  });
  if (at < 0) return [];
  const heads = cells[at].map((c) => NAMES[plain(c)]);
  return cells
    .slice(at + 1)
    .map((r) => {
      const row: Row = {};
      heads.forEach((h, i) => {
        const v = String(r[i] ?? '').trim();
        if (h && v && !row[h]) row[h] = v;
      });
      return row;
    })
    .filter((r) => r['Item code'] || r.Name);
}

export function ItemImportModal({ isOpen, onClose, onDone, onProject, onSimple }: Props) {
  const [rows, setRows] = useState<Row[]>([]);
  const [fileName, setFileName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [progress, setProgress] = useState<number | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setRows([]);
    setFileName('');
    setError(null);
    setProblems([]);
    setProgress(null);
  }, [isOpen]);

  const read = async (file?: File) => {
    if (!file) return;
    setError(null);
    setProblems([]);
    setRows([]);
    setFileName(file.name);
    try {
      const XLSX = await import('xlsx');
      const book = XLSX.read(await file.arrayBuffer(), { type: 'array' });
      const all = book.SheetNames.flatMap((n) => readSheet(XLSX.utils.sheet_to_json(book.Sheets[n], { header: 1, defval: '' }) as any[][]));
      if (!all.length) return setError('No items found. The sheet needs a heading row with at least "Item code" and "Name".');
      const wrong: string[] = [];
      const seen = new Map<string, number>();
      for (const r of all) {
        const code = (r['Item code'] || '').toUpperCase();
        if (!r['Item code'] || !r.Name) wrong.push(`${r['Item code'] || r.Name}: needs both a code and a name.`);
        else seen.set(code, (seen.get(code) || 0) + 1);
        for (const c of ['Quantity', 'Buying price', 'Selling price', 'GST rate', 'Low level', 'Buy quantity'] as Column[]) {
          if (r[c] && !/^₹?\s*[\d,]+(\.\d+)?\s*%?$/.test(r[c]!)) wrong.push(`${code || r.Name}: ${c} "${r[c]}" is not a number.`);
        }
      }
      for (const [code, n] of seen) if (n > 1) wrong.push(`${code} is on ${n} rows. Keep one row for each item.`);
      setRows(all);
      setProblems(wrong);
    } catch {
      setError('This file could not be read. Use an Excel (.xlsx) or CSV file.');
    }
  };

  const template = async () => {
    const XLSX = await import('xlsx');
    const book = XLSX.utils.book_new();
    const sheet = XLSX.utils.aoa_to_sheet([COLUMNS.map((c) => (c === 'Item code' || c === 'Name' ? `${c} (must fill)` : c))]);
    sheet['!cols'] = COLUMNS.map((c) => ({ wch: c === 'Name' ? 36 : 20 }));
    XLSX.utils.book_append_sheet(book, sheet, 'Items');
    const help = XLSX.utils.aoa_to_sheet([['Column', 'What to fill in', 'Example'], ...COLUMNS.map((c) => [c, ...HELP[c]])]);
    help['!cols'] = [{ wch: 16 }, { wch: 46 }, { wch: 20 }];
    XLSX.utils.book_append_sheet(book, help, 'How to fill');
    XLSX.writeFile(book, 'inventory-items.xlsx');
  };

  const save = async () => {
    setProgress(0);
    setError(null);
    let added = 0;
    let updated = 0;
    const failed: string[] = [];
    try {
      for (let i = 0; i < rows.length; i += 100) {
        const part = rows.slice(i, i + 100);
        const { data } = await inventoryApi.importSpreadsheetJson(part);
        added += data.importedCount || 0;
        updated += data.updatedCount || 0;
        for (const e of data.errors || []) {
          const n = /^Row (\d+): (.*)/.exec(e);
          failed.push(n ? `${part[Number(n[1]) - 1]?.['Item code'] || 'Row'}: ${n[2]}` : e);
        }
        setProgress(Math.min(rows.length, i + part.length));
      }
    } catch (err) {
      setProgress(null);
      setError(`${serverMessage(err, 'The import stopped.')} ${added + updated ? `${countOf(added + updated, 'item')} were already saved; you can import the same file again.` : ''}`);
      return;
    }
    const message = `${countOf(added, 'item')} added, ${updated} updated.`;
    if (failed.length) {
      setProgress(null);
      setRows([]);
      setProblems(failed);
      setError(`${message} ${countOf(failed.length, 'row')} could not be saved.`);
      return;
    }
    onDone(message);
    onClose();
  };

  const shown = COLUMNS.filter((c) => rows.some((r) => r[c]));

  return (
    <AccessibleModal isOpen={isOpen} onClose={onClose} title="Import full sheet" icon={<FileSpreadsheet size={20} className="text-crm-blue" />} maxWidth="max-w-3xl">
      <div className="space-y-4 p-4 sm:p-5">
        <p className="text-sm text-slate-700 dark:text-slate-300">
          Only Item code and Name must be filled. Items with a code you already use are updated. An empty cell changes nothing. Quantity is the total you have in the main warehouse.
        </p>
        {onSimple && <p className="text-sm text-slate-700 dark:text-slate-300">No item codes in your sheet? <button type="button" onClick={onSimple} className="font-bold text-crm-blue hover:underline">Upload a list with only names</button></p>}
        {onProject && <p className="text-sm text-slate-700 dark:text-slate-300">Buying for a project? <button type="button" onClick={onProject} className="font-bold text-crm-blue hover:underline">Use the short sheet with 3 columns</button></p>}
        <div className="flex flex-wrap gap-2">
          <label className={`${mainBtn} cursor-pointer focus-within:ring-2 focus-within:ring-crm-blue`}>
            Choose file
            <input type="file" accept=".xlsx,.xls,.csv" className="sr-only" onChange={(e) => { void read(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
          <button type="button" onClick={() => void template()} className={plainBtn}><Download size={15} aria-hidden="true" /> Empty sheet to fill in</button>
          {fileName && <span className="self-center text-sm">{fileName}</span>}
        </div>
        <ErrorNote>{error}</ErrorNote>
        {problems.length > 0 && (
          <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
            <p className="font-bold">{rows.length ? 'Correct these in the sheet, then choose it again' : 'Not saved'}</p>
            <ul className="mt-1 max-h-40 list-disc overflow-y-auto pl-5">
              {problems.slice(0, 50).map((p, n) => <li key={n}>{p}</li>)}
              {problems.length > 50 && <li>and {problems.length - 50} more</li>}
            </ul>
          </div>
        )}
        {rows.length > 0 && (
          <div className={`${tableBox} max-h-72`}>
            <table className="w-full text-sm">
              <thead className={`${theadCls} sticky top-0`}><tr>{shown.map((c) => <th key={c} className="whitespace-nowrap px-3 py-2">{c}</th>)}</tr></thead>
              <tbody className={tbodyCls}>
                {rows.slice(0, 20).map((r, n) => <tr key={n}>{shown.map((c) => <td key={c} className="max-w-[220px] truncate px-3 py-1.5">{r[c] || ''}</td>)}</tr>)}
              </tbody>
            </table>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 pt-4 dark:border-[#2A3042]">
          {rows.length > 0 && <span className="mr-auto text-sm">{countOf(rows.length, 'item')}{rows.length > 20 ? ', first 20 shown' : ''}</span>}
          <button type="button" onClick={onClose} className={plainBtn}>{problems.length && !rows.length ? 'Close' : 'Cancel'}</button>
          <button type="button" disabled={!rows.length || problems.length > 0 || progress !== null} onClick={() => void save()} className={mainBtn}>
            {progress !== null ? `Saving ${num(progress)} of ${num(rows.length)}...` : rows.length ? `Import ${countOf(rows.length, 'item')}` : 'Import'}
          </button>
        </div>
      </div>
    </AccessibleModal>
  );
}
