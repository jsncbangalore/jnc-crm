/** Shows a temporary password once: after a new team member is made, or after a password reset. */
import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { AlertTriangle, Check, CheckCircle2, Copy } from 'lucide-react';
import type { User } from '../../types';
import { getProductName } from '../../config/brand';
import { COMPANY_PAGE_REGISTRY } from '../../config/page-registry';

export interface NewPassword {
  user: User;
  tempPassword: string;
  message: string;
}

export function NewPasswordModal({ made, onClose }: { made: NewPassword | null; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  if (!made) return null;
  const copy = () => {
    void navigator.clipboard.writeText(`${getProductName()} Login Credentials:\nPortal: ${window.location.origin}/login\nEmployee Code: ${made.user.employeeCode}\nTemporary Password: ${made.tempPassword}\nNote: Please change your password on first login.`);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-md">
      <motion.div
        initial={{ opacity: 0, scale: 0.9, y: 16 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.9, y: 16 }}
        className="bg-white dark:bg-[#181B26] border border-green-500/30 rounded-2xl w-full max-w-md shadow-2xl overflow-hidden"
      >
        <div className="p-6 text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-green-500/15 border border-green-500/30 text-green-500 flex items-center justify-center mx-auto">
            <CheckCircle2 size={30} />
          </div>

          <div>
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">Credentials Provisioned!</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {made.message}
            </p>
          </div>

          {/* Credential Box */}
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#0F1117] border border-slate-200 dark:border-[#2A3042] text-left space-y-3 font-mono text-xs">
            <div className="flex justify-between items-center border-b border-slate-200 dark:border-[#2A3042] pb-2">
              <span className="text-slate-500">Employee Code:</span>
              <strong className="text-purple-600 dark:text-crm-violet-light text-sm">
                {made.user.employeeCode}
              </strong>
            </div>
            <div className="flex justify-between items-center border-b border-slate-200 dark:border-[#2A3042] pb-2">
              <span className="text-slate-500">Temporary Password:</span>
              <strong className="text-amber-600 dark:text-crm-amber text-sm font-bold tracking-wider">
                {made.tempPassword}
              </strong>
            </div>
            <div className="flex justify-between items-center border-b border-slate-200 dark:border-[#2A3042] pb-2">
              <span className="text-slate-500">Landing Page:</span>
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                {made.user.homePage
                  ? `${COMPANY_PAGE_REGISTRY[made.user.homePage]?.label || made.user.homePage} (${COMPANY_PAGE_REGISTRY[made.user.homePage]?.frontendRoutes[0] || '/'})`
                  : 'None (No Access screen)'}
              </span>
            </div>
            <div className="border-b border-slate-200 dark:border-[#2A3042] pb-2">
              <div className="flex justify-between items-center mb-1">
                <span className="text-slate-500">Saved Modules:</span>
                <span className="font-bold text-crm-blue">
                  {(made.user.pages || made.user.effectivePages || []).length} pages
                </span>
              </div>
              <div className="flex flex-wrap gap-1 mt-1 font-sans">
                {(made.user.pages || made.user.effectivePages || []).map((pk: string) => (
                  <span key={pk} className="px-1.5 py-0.5 rounded text-[10px] bg-crm-blue/10 text-crm-blue border border-crm-blue/20">
                    {COMPANY_PAGE_REGISTRY[pk]?.label || pk}
                  </span>
                ))}
              </div>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-slate-500">Login Portal:</span>
              <span className="text-crm-blue text-[11px]">{window.location.origin}/login</span>
            </div>
          </div>

          <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-left text-xs text-amber-700 dark:text-crm-amber flex items-start gap-2">
            <AlertTriangle size={15} className="shrink-0 mt-0.5" />
            <p className="text-[11px] leading-relaxed">
              <strong>One-Time Display:</strong> This temporary password is not stored in plaintext and cannot be retrieved later. The user will be required to choose a new password upon first login.
            </p>
          </div>

          <div className="flex gap-2 pt-2">
            <button type="button"
              onClick={copy}
              className="btn bg-slate-100 dark:bg-[#1E2230] hover:bg-slate-200 dark:hover:bg-[#2A3042] text-slate-800 dark:text-white text-xs flex-1 gap-1.5 justify-center py-2.5"
            >
              {copied ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} />}
              {copied ? 'Copied to Clipboard!' : 'Copy Credentials'}
            </button>
            <button type="button"
              onClick={() => onClose()}
              className="btn-primary text-xs px-6"
            >
              Done
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
