/** The project box on forms: pick a project, or add a new one without leaving the form. */
import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { projectsApi } from '../../services/api';
import { useAuth } from '../../contexts/AuthContext';
import { serverMessage } from '../../utils/billTotals';

interface Option {
  id: string;
  name: string;
}
interface Store {
  userId: string;
  at: number;
  projects: Option[];
  canAdd: boolean;
}

// One list for the whole page: a bill can have twenty lines, each with a project box
let store: Store = { userId: '', at: 0, projects: [], canAdd: false };
const listeners = new Set<() => void>();
const save = (next: Store) => {
  store = next;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

function load(userId: string) {
  const other = store.userId !== userId;
  if (!other && Date.now() - store.at < 5000) return;
  save(other ? { userId, at: Date.now(), projects: [], canAdd: false } : { ...store, at: Date.now() });
  projectsApi
    .options()
    .then(({ data }) => store.userId === userId && save({ userId, at: Date.now(), projects: data.projects, canAdd: data.canAdd }))
    .catch(() => store.userId === userId && save({ ...store, at: 0 }));
}

const NEW = '__new__';

interface Props {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  /** Bills and stock keep the project's name; every other form keeps its id */
  by?: 'id' | 'name';
  emptyLabel?: string;
  /** The value that means "no project" (bills use "General Inventory") */
  emptyValue?: string;
  className: string;
}

export function ProjectSelect({ id, value, onChange, by = 'id', emptyLabel = 'No project', emptyValue = '', className }: Props) {
  const { user } = useAuth();
  const { projects, canAdd } = useSyncExternalStore(subscribe, () => store);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (user?.id) load(user.id);
  }, [user?.id]);

  const add = async () => {
    const wanted = name.trim();
    if (!wanted || busy) return;
    const there = projects.find((p) => p.name.toLowerCase() === wanted.toLowerCase());
    if (there) {
      onChange(there[by]);
      setAdding(false);
      return;
    }
    setBusy(true);
    setError('');
    try {
      const { data } = await projectsApi.create({ name: wanted });
      save({ ...store, projects: [...store.projects, { id: data.id, name: data.name }].sort((a, b) => a.name.localeCompare(b.name)) });
      onChange(data[by]);
      setAdding(false);
    } catch (err) {
      setError(serverMessage(err, 'Could not add the project.'));
    } finally {
      setBusy(false);
    }
  };

  if (adding) {
    return (
      <span className="block">
        <span className="flex gap-1.5">
          <input
            id={id}
            autoFocus
            maxLength={120}
            aria-label="New project name"
            placeholder="New project name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              // Enter adds the project and must not send the form; Escape must not close it
              if (e.key === 'Enter') {
                e.preventDefault();
                void add();
              } else if (e.key === 'Escape') {
                e.stopPropagation();
                setAdding(false);
              }
            }}
            className={`${className} min-w-0 flex-1`}
          />
          <button type="button" onClick={add} disabled={busy || !name.trim()} className="btn-primary shrink-0 px-3 text-xs font-bold disabled:opacity-50">{busy ? 'Adding' : 'Add'}</button>
          <button type="button" onClick={() => setAdding(false)} className="btn-ghost shrink-0 px-2 text-xs">Cancel</button>
        </span>
        {error && <span role="alert" className="mt-1 block text-xs text-red-700 dark:text-red-300">{error}</span>}
      </span>
    );
  }

  const isEmpty = !value || value === emptyValue;
  const known = isEmpty || projects.some((p) => p[by] === value);
  return (
    <select
      id={id}
      value={isEmpty ? emptyValue : value}
      onChange={(e) => {
        if (e.target.value === NEW) {
          setName('');
          setError('');
          setAdding(true);
        } else onChange(e.target.value);
      }}
      className={className}
    >
      <option value={emptyValue}>{emptyLabel}</option>
      {!known && <option value={value}>{by === 'name' ? value : 'Archived project'}</option>}
      {projects.map((p) => <option key={p.id} value={p[by]}>{p.name}</option>)}
      {canAdd && <option value={NEW}>+ Add new project</option>}
    </select>
  );
}
