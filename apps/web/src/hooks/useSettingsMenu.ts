/** The Settings menu: every page in its group, the words it can be found by, and only what this person may open. */
import { useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import {
  BarChart3, Building2, Cookie, EyeOff, Globe, Hash, History, KeyRound, Landmark, Layers, LayoutTemplate, LucideIcon, Mail, MessageCircle, Stamp, User, Users, UsersRound, Zap, LifeBuoy, Inbox } from 'lucide-react';
import { useAllowedPages } from './useAllowedPages';

export interface SettingsLink {
  key: string;
  label: string;
  /** shorter, for the tabs of a `onePage` group */
  short?: string;
  to: string;
  icon: LucideIcon;
  /** other words people may type to find it */
  words: string;
  /** more ?tab= values that belong to this page */
  tabs?: string[];
}
export interface SettingsGroup {
  key: string;
  title: string;
  icon: LucideIcon;
  /** One button in the menu; its pages are tabs at the top of the page itself */
  onePage?: boolean;
  links: SettingsLink[];
}

type Entry = SettingsLink & { needs?: string[]; companyOnly?: boolean };
const GROUPS: (Omit<SettingsGroup, 'links'> & { links: Entry[] })[] = [
  {
    key: 'you', title: 'You', icon: User,
    links: [
      { key: 'profile', label: 'Profile', to: '/account', icon: User, words: 'my account name photo mobile phone email' },
      { key: 'security', label: 'Password and devices', to: '/account?tab=security', tabs: ['devices', 'activity'], icon: KeyRound, words: 'security two-step 2fa otp sign-in login session sign out' },
      { key: 'privacy', label: 'Privacy and cookies', to: '/account?tab=privacy', icon: Cookie, words: 'cookie preferences remember' },
    ],
  },
  {
    key: 'company', title: 'Company', icon: Building2,
    links: [
      { key: 'details', label: 'Company details', to: '/settings/branding', icon: Building2, words: 'gst gstin pan tax address city state pincode name phone email website branding', needs: ['branding'] },
      { key: 'logo', label: 'Logo and stamp', to: '/settings/branding?tab=logo', icon: Stamp, words: 'signature signatory picture image branding', needs: ['branding'] },
      { key: 'numbers', label: 'Invoice numbers', to: '/settings/branding?tab=numbers', icon: Hash, words: 'prefix series sequence lut bond sez export advance', needs: ['branding'] },
      { key: 'banks', label: 'Bank accounts', to: '/settings/branding?tab=banks', icon: Landmark, words: 'ifsc upi account number payment', needs: ['branding'] },
      { key: 'pages', label: 'Pages to show', to: '/settings/branding?tab=pages', icon: EyeOff, words: 'hide menu business type orders shipments inventory suppliers simple stock materials products hospital store', needs: ['branding'] },
    ],
  },
  {
    key: 'team', title: 'Team', icon: Users,
    links: [
      { key: 'people', label: 'People', to: '/users', tabs: ['signins', 'audit'], icon: Users, words: 'users employees staff role access invite create password reset', needs: ['users', 'teams'] },
      { key: 'teams', label: 'Teams', to: '/users?tab=teams', icon: UsersRound, words: 'access pages permission group', needs: ['users', 'teams'] },
      { key: 'requests', label: 'Access requests', to: '/settings/requests', icon: Inbox, words: 'access request ask page permission accept decline crm team enter', companyOnly: true },
    ],
  },
  {
    key: 'leads', title: 'Leads and email', icon: Zap, onePage: true,
    links: [
      { key: 'analytics', label: 'Lead analytics', short: 'Analytics', to: '/start-setup?tab=analytics', icon: BarChart3, words: 'numbers report today month won not contacted source problems indiamart facebook whatsapp website', needs: ['lead_setup'] },
      { key: 'flows', label: 'Flows', to: '/start-setup', icon: Zap, words: 'automatic automation follow up reminder lead setup', needs: ['lead_setup'] },
      { key: 'indiamart', label: 'IndiaMART', to: '/start-setup?tab=indiamart', icon: Layers, words: 'lead source link push', needs: ['lead_setup'] },
      { key: 'whatsapp', label: 'WhatsApp', to: '/start-setup?tab=whatsapp', icon: MessageCircle, words: 'whatsapp send message template meta token phone number automation', needs: ['lead_setup'] },
      { key: 'meta', label: 'Facebook and Instagram', short: 'Facebook', to: '/start-setup?tab=meta', icon: Globe, words: 'meta instagram lead ads webhook token', needs: ['lead_setup'] },
      { key: 'website', label: 'Website form', short: 'Website', to: '/start-setup?tab=website', icon: LayoutTemplate, words: 'enquiry embed code web lead', needs: ['lead_setup'] },
      { key: 'mail', label: 'Mail accounts', short: 'Mail', to: '/settings/mail', icon: Mail, words: 'email smtp gmail outlook send', needs: ['mail_settings'] },
    ],
  },
  // One button: Help opens its own page (/support) with the helper, the chat, bookings and access
  { key: 'help', title: 'Help', icon: LifeBuoy, onePage: true, links: [
    { key: 'help', label: 'Help', to: '/support', icon: LifeBuoy, words: 'support guide question contact problem feedback message chat idea answer reply book booking call meeting video appointment access login as look inside crm team', companyOnly: true },
  ] },
  { key: 'safety', title: 'Safety', icon: History, links: [{ key: 'audit', label: 'Activity log', to: '/audit-logs', icon: History, words: 'audit security who did what history sign-in', needs: ['audit_logs'] }] },
];

const tabOf = (search: string) => new URLSearchParams(search).get('tab') || '';

export function useSettingsMenu() {
  const { user, isPlatform, hasAnyPage } = useAllowedPages();
  const { pathname, search } = useLocation();

  const groups = useMemo<SettingsGroup[]>(
    () =>
      GROUPS.map((g) => ({ ...g, links: g.links.filter((l) => (!l.needs || (!isPlatform && hasAnyPage(l.needs))) && !(isPlatform && l.companyOnly)).map((l) => (isPlatform ? { ...l, to: `/platform${l.to}` } : l)) })).filter((g) => g.links.length > 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isPlatform, user],
  );

  const here = useMemo(() => {
    const links = groups.flatMap((g) => g.links).filter((l) => l.to.split('?')[0] === pathname);
    const tab = tabOf(search);
    return links.find((l) => tabOf(l.to.split('?')[1] || '') === tab || l.tabs?.includes(tab)) || links.find((l) => !l.to.includes('?')) || links[0];
  }, [groups, pathname, search]);

  return { groups, here, openGroup: groups.find((g) => here && g.links.includes(here))?.key };
}

/** Every word typed must be in the name, the group or the extra words */
export function findSettings(groups: SettingsGroup[], text: string): SettingsLink[] {
  const typed = text.toLowerCase().split(/\s+/).filter(Boolean);
  return groups.flatMap((g) => g.links.filter((l) => typed.every((w) => `${l.label} ${g.title} ${l.words}`.toLowerCase().includes(w))));
}
