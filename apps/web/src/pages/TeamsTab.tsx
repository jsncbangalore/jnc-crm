import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Shield, Plus, Edit2, X, Users } from 'lucide-react';
import api from '../services/api';
import TableSearch, { matchesSearch } from '../components/common/TableSearch';

export default function TeamsTab() {
  const [teams, setTeams] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  const [showModal, setShowModal] = useState(false);
  const [editingTeam, setEditingTeam] = useState<any>(null);
  const [formName, setFormName] = useState('');
  const [saving, setSaving] = useState(false);

  const fetchTeams = async () => {
    try {
      const { data } = await api.get('/teams');
      setTeams(data);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTeams();
  }, []);

  const openCreate = () => {
    setEditingTeam(null);
    setFormName('');
    setShowModal(true);
  };

  const openEdit = (team: any) => {
    setEditingTeam(team);
    setFormName(team.name);
    setShowModal(true);
  };

  const handleSave = async () => {
    if (!formName.trim()) return;
    setSaving(true);
    try {
      if (editingTeam) {
        await api.patch(`/teams/${editingTeam.id}`, { name: formName.trim() });
      } else {
        await api.post('/teams', { name: formName.trim(), allowedPages: [] });
      }
      setShowModal(false);
      fetchTeams();
    } catch (e) {
      alert('Error saving team');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">Access Teams</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Organize users into department groups. Full module permissions are automatically granted by each user&apos;s assigned Role.
          </p>
        </div>
        <div className="flex items-center gap-2">
        {teams.length > 0 && <TableSearch value={search} onChange={setSearch} placeholder="Search teams…" />}
        <button type="button" onClick={openCreate} className="btn-primary">
          <Plus size={16} className="mr-2" /> Create Team
        </button>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {loading ? (
          <p className="text-slate-500 dark:text-slate-400">Loading teams...</p>
        ) : teams.length === 0 ? (
          <p className="text-slate-500 dark:text-slate-500">No teams created yet.</p>
        ) : (
          teams.filter((t) => matchesSearch({ name: t.name }, search)).length === 0 ? (
          <p className="text-slate-500 dark:text-slate-400">No team matches “{search}”.</p>
        ) : (
          teams.filter((t) => matchesSearch({ name: t.name }, search)).map(team => (
            <div key={team.id} className="bg-white dark:bg-[#1E2230] border border-slate-200 dark:border-[#2A3042] rounded-xl p-5 hover:border-crm-violet/50 shadow-sm dark:shadow-none transition-colors">
              <div className="flex items-start justify-between mb-3">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 bg-crm-violet/10 rounded-lg text-crm-violet dark:text-crm-violet-light">
                    <Shield size={20} />
                  </div>
                  <div>
                    <h3 className="font-bold text-slate-900 dark:text-white text-lg">{team.name}</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1">
                      <Users size={12} /> {team.userCount || 0} Members
                    </p>
                  </div>
                </div>
                <button type="button" onClick={() => openEdit(team)} className="text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer" title="Edit Team">
                  <Edit2 size={16} />
                </button>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Role-based full access applies automatically to every member in this team.
              </p>
            </div>
          ))
        )
        )}
      </div>

      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-white dark:bg-[#181B26] border border-slate-200 dark:border-[#2A3042] rounded-2xl w-full max-w-md p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between mb-5">
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                {editingTeam ? 'Edit Team' : 'Create Team'}
              </h3>
              <button aria-label="Close" type="button" onClick={() => setShowModal(false)} className="text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer">
                <X size={20} />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-2">Team Name *</label>
                <input
                  type="text"
                  value={formName}
                  onChange={e => setFormName(e.target.value)}
                  className="input"
                  placeholder="e.g. Sales Team, Inventory Operations"
                />
              </div>

              <p className="text-xs text-slate-500 dark:text-slate-400">
                Module permissions come automatically from each user&apos;s assigned Role (with full access and no manual page checkboxes).
              </p>

              <div className="flex justify-end gap-3 pt-4 border-t border-slate-200 dark:border-[#2A3042]">
                <button type="button" onClick={() => setShowModal(false)} className="btn-ghost">Cancel</button>
                <button type="button"
                  onClick={handleSave}
                  disabled={!formName.trim() || saving}
                  className="btn-primary"
                >
                  {saving ? 'Saving...' : 'Save Team'}
                </button>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </div>
  );
}
