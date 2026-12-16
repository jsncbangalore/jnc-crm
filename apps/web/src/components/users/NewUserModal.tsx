/** Add a team member. After saving, the temporary password is shown once. */
import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { CheckCircle2, Shield, UserPlus, X } from 'lucide-react';
import api, { usersApi } from '../../services/api';
import type { Role } from '../../types';
import { useAuth } from '../../contexts/AuthContext';
import { NameField, PhoneField } from '../common/forms';
import { ROLE_DESCRIPTIONS, ROLE_LABELS, getAllowedAssignableRoles } from '../../utils/roles';
import { COMPANY_PAGE_REGISTRY, getLegacyPagesForRole } from '../../config/page-registry';
import { getDefaultHomePageForRole } from '../../config/roles-permissions';
import { NewPassword, NewPasswordModal } from './NewPasswordModal';

const ROLE_CODE_MAP: Record<string, string> = {
  platform_super_admin: 'PSA',
  platform_admin: 'PSA',
  tenant_admin: 'ADM',
  administrator: 'ADM',
  admin: 'ADM',
  sub_administrator: 'SUB',
  sub_admin: 'SUB',
  project_manager: 'PM',
  developer_lead: 'LEAD',
  store_inventory_manager: 'STM',
  store_manager: 'STM',
  finance_specialist: 'FIN',
  finance: 'FIN',
  accountant: 'ACC',
  sales_representative: 'EMP',
  employee: 'EMP',
  developer: 'DEV',
};

const homeFor = (role: Role, pages: string[]) => {
  const home = getDefaultHomePageForRole(role);
  return pages.includes(home) ? home : pages.find((p) => p !== 'notifications') || pages[0] || '';
};

export function NewUserModal({ isOpen, onClose, onSaved }: { isOpen: boolean; onClose: () => void; onSaved: (user: any) => void }) {
  const { user } = useAuth();
  const assignableRoles = getAllowedAssignableRoles(user?.role);
  const [form, setForm] = useState({ name: '', email: '', phone: '', role: 'sales_representative' as Role, teamId: '', warehouseId: '' });
  const [pages, setPages] = useState<string[]>([]);
  const [homePage, setHomePage] = useState('');
  const [teams, setTeams] = useState<any[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [made, setMade] = useState<NewPassword | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const role = (assignableRoles[0] || 'sales_representative') as Role;
    const all = getLegacyPagesForRole(role);
    setForm({ name: '', email: '', phone: '', role, teamId: '', warehouseId: '' });
    setPages(all);
    setHomePage(homeFor(role, all));
    setError(null);
    setMade(null);
    api.get('/teams').then((r) => setTeams(r.data || [])).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once each time it opens
  }, [isOpen]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const { data } = await usersApi.create({ ...form, pages: getLegacyPagesForRole(form.role), homePage });
      setMade({ user: data.user, tempPassword: data.tempPassword, message: data.message });
      onSaved(data.user);
    } catch (err: any) {
      setError([err?.response?.data?.message || err?.message || 'Unable to create user'].flat().join('. '));
    } finally {
      setSaving(false);
    }
  };

  if (!isOpen) return null;
  if (made) return <NewPasswordModal made={made} onClose={onClose} />;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm overflow-y-auto">
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 16 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 16 }}
        className="bg-white dark:bg-[#181B26] border border-slate-200 dark:border-[#2A3042] rounded-2xl w-full max-w-2xl max-h-[90vh] shadow-2xl overflow-y-auto my-auto"
      >
        <div className="flex items-center justify-between p-5 border-b border-slate-200 dark:border-[#2A3042] bg-slate-50 dark:bg-[#1E2230] sticky top-0 z-10">
          <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <UserPlus size={18} className="text-crm-blue" /> Create New CRM User
          </h2>
          <button aria-label="Close" type="button"
            onClick={() => onClose()}
            className="w-7 h-7 rounded-lg hover:bg-slate-200 dark:hover:bg-white/10 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white flex items-center justify-center"
          >
            <X size={16} />
          </button>
        </div>

        <form onSubmit={submit} className="p-6 space-y-4">
          <NameField
            label="Full Name"
            required
            placeholder="Enter full name"
            value={form.name}
            onChange={(val) => setForm({ ...form, name: val })}
            maxLength={60}
          />

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="label">Official Email Address *</label>
              <input
                type="email"
                className="input text-xs"
                placeholder="user@company.com"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                required
              />
            </div>
            <div>
              <PhoneField
                label="Phone Number"
                required
                placeholder="10-digit mobile number"
                value={form.phone}
                onChange={(val) => setForm({ ...form, phone: val })}
              />
            </div>
          </div>

          {/* Role Dropdown Constrained by Creator Role */}
          <div>
            <label className="label">Access Role *</label>
            <select
              className="input text-xs font-medium"
              value={form.role}
              onChange={(e) => {
                const newRole = e.target.value as Role;
                setForm({
                  ...form,
                  role: newRole,
                });
                const defaultPages = getLegacyPagesForRole(newRole);
                setPages(defaultPages);
                const defaultHome = getDefaultHomePageForRole(newRole);
                setHomePage(
                  defaultPages.includes(defaultHome)
                    ? defaultHome
                    : (defaultPages.find(p => p !== 'notifications') || defaultPages[0] || '')
                );
              }}
              required
            >
              {assignableRoles.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS[r] || r}
                </option>
              ))}
            </select>
            <p className="text-[11px] font-medium text-blue-600 dark:text-blue-400 mt-1">
              {ROLE_DESCRIPTIONS[form.role] || 'Standard organizational role capabilities.'}
            </p>
          </div>

          {/* Live Role Capabilities & Granted Pages Preview */}
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200 dark:border-white/10 space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Shield size={13} className="text-crm-blue" />
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Full Access Modules for This Role ({pages.length})
                </span>
              </div>
              <span className="text-[10px] text-slate-500 font-medium">
                Landing: <span className="font-semibold text-crm-blue">{COMPANY_PAGE_REGISTRY[homePage]?.label || homePage || 'None'}</span>
              </span>
            </div>
            <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto p-1.5 rounded-lg bg-white dark:bg-black/20 border border-slate-200/60 dark:border-white/5">
              {pages.map((pgKey) => {
                const pageDef = COMPANY_PAGE_REGISTRY[pgKey];
                return (
                  <span
                    key={pgKey}
                    className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-slate-100 dark:bg-white/5 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-white/10"
                  >
                    {pageDef?.label || pgKey}
                  </span>
                );
              })}
            </div>
          </div>

          {/* Live Auto-Generated ID Preview */}
          <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10 flex items-center justify-between">
            <span className="text-[11px] text-slate-500 font-medium">Auto-Generated Employee ID:</span>
            <span className="font-mono text-xs font-bold text-crm-blue bg-crm-blue/10 px-2 py-0.5 rounded border border-crm-blue/20">
              {(user?.tenant?.code || 'TENANT')}-{ROLE_CODE_MAP[form.role] || 'EMP'}-XXX
            </span>
          </div>

          {/* Team & Warehouse Scoping */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Team Group (Optional)</label>
              <select className="input text-xs" value={form.teamId} onChange={(e) => setForm({ ...form, teamId: e.target.value })}>
                <option value="">No Team Group</option>
                {teams.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </div>
            <div>
              <label className="label">Assigned Warehouse</label>
              <select
                className="input text-xs"
                value={form.warehouseId}
                onChange={(e) => setForm({ ...form, warehouseId: e.target.value })}
              >
                <option value="MAIN-01">MAIN-01 (Headquarters)</option>
              </select>
            </div>
          </div>

          {/* Default Landing Page Select (Derived from Selected Role) */}
          <div className="pt-2 border-t border-slate-200 dark:border-[#2A3042] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <label className="text-[11px] font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                Default Landing / Home Page
              </label>
              <p className="text-[11px] text-slate-500">
                Role automatically grants Full Access to all {pages.length} modules shown above.
              </p>
            </div>
            <select
              className="input text-xs w-full sm:w-60 py-1.5"
              value={homePage}
              onChange={(e) => setHomePage(e.target.value)}
            >
              {pages.map((pageKey) => {
                const def = COMPANY_PAGE_REGISTRY[pageKey];
                return (
                  <option key={pageKey} value={pageKey}>
                    {def ? `${def.label} (${def.frontendRoutes[0]})` : pageKey}
                  </option>
                );
              })}
            </select>
          </div>

          <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#141722] border border-slate-200 dark:border-[#2A3042] text-xs text-slate-600 dark:text-slate-400 space-y-1">
            <p className="font-semibold text-slate-800 dark:text-slate-300 flex items-center gap-1">
              <CheckCircle2 size={13} className="text-crm-teal" /> Automatic Credential Provisioning:
            </p>
            <p className="text-[11px] leading-relaxed">
              An employee code will be automatically generated alongside a cryptographically secure temporary password. Credentials will be securely dispatched to the user's email address.
            </p>
          </div>

          {error && <p role="alert" className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-200">{error}</p>}
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-[#2A3042] sticky bottom-0 bg-white dark:bg-[#181B26] py-2">
            <button
              type="button"
              onClick={() => onClose()}
              className="btn-ghost text-xs"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="btn-primary text-xs px-5 shadow-glow-blue"
            >
              {saving ? 'Creating User...' : 'Provision User & Dispatch Email'}
            </button>
          </div>
        </form>
      </motion.div>
    </div>
  );
}
