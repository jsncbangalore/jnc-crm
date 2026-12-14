/** "Install app": the phone's own install window, or the steps when the browser has none (iPhone, some Android browsers) */
import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, MoreVertical, Share, PlusSquare } from 'lucide-react';
import { AccessibleModal } from './AccessibleModal';
import { PRODUCT_NAME } from '../../config/brand';
import { askToInstall, isApple, useCanInstall } from '../../utils/installApp';

const Step = ({ n, children }: { n: number; children: React.ReactNode }) => (
  <li className="flex items-start gap-3">
    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-crm-blue text-sm font-bold text-white">{n}</span>
    <span className="pt-0.5">{children}</span>
  </li>
);

export default function InstallAppButton({ className = '' }: { className?: string }) {
  const canInstall = useCanInstall();
  const [steps, setSteps] = useState(false);
  if (!canInstall) return null;

  const icon = 'mx-0.5 inline-block align-text-bottom text-crm-blue';
  return (
    <>
      <button type="button" onClick={async () => { if (!(await askToInstall())) setSteps(true); }} className={className}>
        <Download size={17} className="text-crm-blue" aria-hidden="true" /> Install app
      </button>
      {/* On the page itself: the More sheet moves, and would carry the window with it */}
      {steps && createPortal(<div className="relative z-[110]"><AccessibleModal isOpen onClose={() => setSteps(false)} title={`Install ${PRODUCT_NAME}`} icon={<Download size={20} className="text-crm-blue" />} maxWidth="max-w-md">
        <div className="space-y-4 p-5 text-left text-sm text-slate-800 dark:text-slate-200">
          <p>{PRODUCT_NAME} gets its own icon on your phone and opens full screen, like any other app.</p>
          {isApple() ? (
            <ol className="space-y-3">
              <Step n={1}>Open this page in <b>Safari</b>.</Step>
              <Step n={2}>Tap the Share button <Share size={17} className={icon} aria-hidden="true" />.</Step>
              <Step n={3}>Tap <b>Add to Home Screen</b> <PlusSquare size={17} className={icon} aria-hidden="true" />, then <b>Add</b>.</Step>
            </ol>
          ) : (
            <ol className="space-y-3">
              <Step n={1}>Open this page in <b>Chrome</b>.</Step>
              <Step n={2}>Tap the menu <MoreVertical size={17} className={icon} aria-hidden="true" /> at the top right.</Step>
              <Step n={3}>Tap <b>Add to Home screen</b> or <b>Install app</b>, then <b>Install</b>.</Step>
            </ol>
          )}
          <button type="button" onClick={() => setSteps(false)} className="btn-primary w-full justify-center py-2.5 text-sm">OK</button>
        </div>
      </AccessibleModal></div>, document.body)}
    </>
  );
}
