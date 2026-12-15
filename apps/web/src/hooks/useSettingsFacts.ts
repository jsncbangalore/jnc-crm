/** What is set up and what is still missing, for the Settings overview. Asks the server only for pages this person may open. */
import { useEffect, useState } from 'react';
import api, { authApi, bankAccountsApi, brandingApi, flowsApi, mailAccountsApi, usersApi, webhooksApi, whatsappApi } from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import { HIDEABLE_PAGES } from '../utils/business';
import type { SettingsGroup } from './useSettingsMenu';

export interface Todo {
  text: string;
  to: string;
  done: boolean;
}
export interface Facts {
  text: Record<string, string>; // one short line for each menu page
  todo: Todo[];
}

const rows = (data: any): any[] => (Array.isArray(data) ? data : data?.items || data?.data || data?.accounts || []);
const many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;

export function useSettingsFacts(groups: SettingsGroup[], on: boolean): Facts | null {
  const { user } = useAuth();
  const [facts, setFacts] = useState<Facts | null>(null);

  useEffect(() => {
    if (!on) return;
    let live = true;
    const may = new Set(groups.flatMap((g) => g.links.map((l) => l.key)));
    const ask = async <T,>(key: string, call: () => Promise<{ data: T }>): Promise<any> => {
      if (!may.has(key)) return null;
      try {
        return (await call()).data;
      } catch {
        return null; // a line that could not be read is left out, never guessed
      }
    };
    void Promise.all([
      ask('security', () => authApi.getTwoFactorStatus()), ask('details', () => brandingApi.getProfile()), ask('banks', () => bankAccountsApi.getAll()), ask('mail', () => mailAccountsApi.list()),
      ask('people', () => usersApi.list()), ask('teams', () => api.get('/teams')), ask('flows', () => flowsApi.list()), ask('indiamart', () => webhooksApi.getConfig()), ask('meta', () => api.get('/webhooks/facebook/status')), ask('whatsapp', () => whatsappApi.status()),
    ]).then(([two, company, banks, mails, people, teams, flows, leads, page, wa]) => {
      if (!live) return;
      const text: Record<string, string> = {};
      const todo: Todo[] = [];
      const check = (done: unknown, words: string, to: string) => todo.push({ text: words, to, done: Boolean(done) });
      if (company) {
        const address = Boolean(company.address && company.state);
        text.details = !company.gstin ? 'No GSTIN yet' : !address ? 'No address yet' : `GSTIN ${company.gstin}`;
        text.logo = company.logoUrl ? (company.signatoryName || company.stampUrl ? 'Added' : 'Logo added') : 'No logo yet';
        text.numbers = `Starts with ${company.invoicePrefix || 'INV'}`;
        check(address, 'Add your address', '/settings/branding');
        check(company.gstin, 'Add your GSTIN', '/settings/branding');
        check(company.logoUrl, 'Add your logo', '/settings/branding?tab=logo');
        check(company.signatoryName, 'Add who signs', '/settings/branding?tab=logo');
        const hidden = HIDEABLE_PAGES.filter(([key]) => user?.tenant?.hiddenPages?.includes(key)).length;
        text.pages = hidden ? `${many(hidden, 'page')} hidden` : 'All pages shown';
      }
      if (banks) {
        const n = rows(banks).length;
        text.banks = n ? many(n, 'account') : 'None yet';
        check(n, 'Add a bank account', '/settings/branding?tab=banks');
      }
      if (mails) {
        const n = rows(mails).length;
        text.mail = n ? many(n, 'account') : 'Not connected';
        check(n, 'Connect your email', '/settings/mail');
      }
      if (two) {
        text.security = two.enabled ? 'Two-step sign-in is on' : 'Two-step sign-in is off';
        check(two.enabled, 'Turn on two-step sign-in', '/account?tab=security');
      }
      if (people) text.people = many(people.total ?? rows(people).length, 'person', 'people');
      if (teams) text.teams = rows(teams).length ? many(rows(teams).length, 'team') : 'None yet';
      if (flows) text.flows = `${rows(flows.flows).filter((f) => f.isOn).length} on`;
      if (leads) {
        const s = leads.stats || {};
        text.indiamart = s.indiamartCount > 0 ? 'Receiving leads' : 'No leads yet';
        text.website = s.websiteCount > 0 ? 'Receiving leads' : 'No leads yet';
        text.meta = page?.isConnected || s.facebookCount > 0 ? 'Connected' : 'Not connected';
      }
      if (wa) text.whatsapp = wa.connected ? wa.account?.phone || 'Connected' : 'Not connected';
      setFacts({ text, todo });
    });
    return () => {
      live = false;
    };
  }, [groups, on, user?.tenant?.hiddenPages]);

  return facts;
}
