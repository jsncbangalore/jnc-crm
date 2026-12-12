/** The exact file uploaded for a bill (photo or PDF), shown in the page. */
import React, { useEffect, useRef, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { fetchPrivateFile } from '../../services/api';

const MAX_PAGES = 30;

/** Draws PDF pages from the file's bytes: the site's security policy blocks a PDF in a frame and loading by blob: link. */
function PdfPages({ file }: { file: Blob }) {
  const box = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [pages, setPages] = useState(0);

  useEffect(() => {
    let live = true;
    let worker: Worker | null = null;
    let task: { destroy: () => Promise<void> } | null = null;
    setState('loading');
    box.current?.replaceChildren();
    (async () => {
      const [pdfjs, { default: PdfWorker }, data] = await Promise.all([
        import('pdfjs-dist'),
        import('pdfjs-dist/build/pdf.worker.min.mjs?worker'),
        file.arrayBuffer(),
      ]);
      if (!live) return;
      worker = new PdfWorker();
      const loading = pdfjs.getDocument({ data, worker: new pdfjs.PDFWorker({ port: worker as any }) });
      task = loading;
      const pdf = await loading.promise;
      if (!live) return;
      setPages(pdf.numPages);
      for (let n = 1; n <= Math.min(pdf.numPages, MAX_PAGES); n++) {
        const page = await pdf.getPage(n);
        if (!live || !box.current) return;
        const width = Math.max(box.current.clientWidth, 280) * Math.min(window.devicePixelRatio || 1, 2);
        const viewport = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width });
        const canvas = document.createElement('canvas');
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        canvas.className = 'w-full rounded-lg bg-white';
        canvas.setAttribute('role', 'img');
        canvas.setAttribute('aria-label', `Page ${n} of ${pdf.numPages}`);
        box.current.appendChild(canvas);
        await page.render({ canvas, viewport }).promise;
        if (live) setState('ready');
      }
    })().catch(() => live && setState('failed'));
    return () => {
      live = false;
      void task?.destroy().catch(() => undefined);
      worker?.terminate();
    };
  }, [file]);

  return (
    <>
      {state === 'loading' && <p className="py-16 text-center text-sm text-slate-500">Opening the PDF...</p>}
      {state === 'failed' && (
        <p className="py-16 text-center text-sm text-slate-500">This PDF cannot be shown here. Use "Open full size".</p>
      )}
      <div ref={box} className="space-y-3" />
      {pages > MAX_PAGES && (
        <p className="mt-2 text-center text-sm text-slate-500">
          First {MAX_PAGES} of {pages} pages. Use "Open full size" to see all.
        </p>
      )}
    </>
  );
}

export function BillFile({ url, label, pdf = /\.pdf$/i.test(url), missing = 'The uploaded file is missing. Edit the bill to attach it again.' }: { url: string; label: string; pdf?: boolean; missing?: string }) {
  const [loaded, setLoaded] = useState<{ file: Blob; src: string } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    let made = '';
    setLoaded(null);
    setFailed(false);
    fetchPrivateFile(url)
      .then((file) => {
        if (!live) return;
        made = URL.createObjectURL(file);
        setLoaded({ file, src: made });
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [url]);

  if (failed) {
    return (
      <p className="py-16 text-center text-sm text-slate-500">
        {missing}
      </p>
    );
  }
  if (!loaded) return <p className="py-16 text-center text-sm text-slate-500">Loading the file...</p>;

  return (
    <div>
      <a
        href={loaded.src}
        target="_blank"
        rel="noreferrer"
        className="mb-3 inline-flex items-center gap-1.5 text-sm font-semibold text-crm-blue hover:underline"
      >
        <ExternalLink size={14} aria-hidden="true" /> Open full size
      </a>
      {pdf ? <PdfPages file={loaded.file} /> : <img src={loaded.src} alt={label} className="mx-auto max-w-full rounded-lg" />}
    </div>
  );
}
