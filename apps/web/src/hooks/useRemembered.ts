/** What was saved before (customers, own items, couriers, terms), so forms can be filled from it. */
import { useEffect, useSyncExternalStore } from 'react';
import { rememberApi } from '../services/api';
import { useAuth } from '../contexts/AuthContext';

export interface RememberedCustomer {
  /** null: typed on a paper, but not saved as a customer */
  id: string | null;
  name: string;
  company?: string;
  phone?: string;
  email?: string;
  gstin?: string;
  state?: string;
  city?: string;
  billingAddress?: string;
  deliveryAddress?: string;
  paymentTerms?: string;
  terms?: string;
}
export interface RememberedItem {
  name: string;
  description: string;
  hsnCode: string;
  unit: string;
  unitPrice: number;
  taxRate: number;
}
export interface Remembered {
  customers: RememberedCustomer[];
  vendors: RememberedCustomer[];
  items: RememberedItem[];
  couriers: { name: string; link: string }[];
  units: string[];
  terms: string[];
}

const NOTHING: Remembered = { customers: [], vendors: [], items: [], couriers: [], units: [], terms: [] };
// One copy for the whole page: a form can have twenty boxes that need it
let store = { userId: '', at: 0, data: NOTHING };
const listeners = new Set<() => void>();
const put = (next: typeof store) => {
  store = next;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

/** `open`: read again each time a form opens, so what was saved a moment ago is there */
export function useRemembered(open = true): Remembered {
  const { user } = useAuth();
  const userId = user?.id || '';
  const now = useSyncExternalStore(subscribe, () => store);
  useEffect(() => {
    if (!open || !userId) return;
    const other = store.userId !== userId;
    if (!other && Date.now() - store.at < 3000) return;
    put({ userId, at: Date.now(), data: other ? NOTHING : store.data });
    rememberApi
      .all()
      .then(({ data }) => store.userId === userId && put({ ...store, data: { ...NOTHING, ...data } }))
      .catch(() => undefined); // forms work without it
  }, [open, userId]);
  return now.userId === userId ? now.data : NOTHING;
}
