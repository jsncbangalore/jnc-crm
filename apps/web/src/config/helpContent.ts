/**
 * What Settings > Help shows: short answers to common questions, and "What's new".
 * Add to these lists to grow the Help page; the search finds every word of question, answer and `words`.
 */

export interface HelpAnswer {
  key: string;
  topic: 'Start' | 'Sales' | 'Your company' | 'People' | 'Account';
  q: string;
  a: string;
  /** other words people may type */
  words?: string;
  link?: { to: string; label: string };
}

export const HELP_TOPICS: HelpAnswer['topic'][] = ['Start', 'Sales', 'Your company', 'People', 'Account'];

const ADMIN = ' Only admins can open it.';

export const HELP_ANSWERS: HelpAnswer[] = [
  { key: 'tour', topic: 'Start', q: 'Where to start', a: 'Take the short tour: it shows what each part of the CRM is for.', words: 'begin first tour new start guide' },
  { key: 'search', topic: 'Start', q: 'Find a setting', a: 'Open Settings and type in "Find a setting", for example "logo".', words: 'find search setting menu' },
  { key: 'app', topic: 'Start', q: 'Use the CRM on my phone', a: 'Yes. Sign in on your phone\'s browser. To add it like an app: More > Install app.', words: 'mobile phone android iphone install app home screen' },
  { key: 'lead', topic: 'Sales', q: 'Add a lead', a: 'Leads > press +. Only a name and a phone or email are needed.', words: 'lead enquiry inquiry new add customer prospect', link: { to: '/leads', label: 'Open Leads' } },
  { key: 'indiamart', topic: 'Sales', q: 'Get IndiaMART leads', a: 'Connect IndiaMART in Settings > Leads and email. New enquiries come in as leads.' + ADMIN, words: 'indiamart enquiry import automatic', link: { to: '/start-setup?tab=indiamart', label: 'Open IndiaMART setup' } },
  { key: 'quote', topic: 'Sales', q: 'Make a quotation', a: 'Quotations > press +. Choose the customer, add items, save. Download as PDF.', words: 'quotation quote estimate pdf price offer', link: { to: '/quotations', label: 'Open Quotations' } },
  { key: 'gst', topic: 'Sales', q: 'How GST works', a: 'Same state: CGST + SGST. Other state: IGST. Check your GST number and state in Company details.', words: 'gst tax cgst sgst igst hsn rate', link: { to: '/settings/branding', label: 'Open Company details' } },
  { key: 'invoice', topic: 'Sales', q: 'Make an invoice', a: 'Invoices > press +. Logo, bank and numbers come from Settings.', words: 'invoice bill tax invoice pdf', link: { to: '/invoices', label: 'Open Invoices' } },
  { key: 'numbers', topic: 'Your company', q: 'Change invoice numbers', a: 'Settings > Invoice numbers: set the start and the next number.' + ADMIN, words: 'number series prefix invoice number format', link: { to: '/settings/branding?tab=numbers', label: 'Open Invoice numbers' } },
  { key: 'logo', topic: 'Your company', q: 'Add logo and stamp', a: 'Settings > Logo and stamp. They print on quotations and invoices.' + ADMIN, words: 'logo stamp signature seal letterhead', link: { to: '/settings/branding?tab=logo', label: 'Open Logo and stamp' } },
  { key: 'bank', topic: 'Your company', q: 'Add a bank account', a: 'Settings > Bank accounts. It prints on invoices.' + ADMIN, words: 'bank account ifsc upi payment details', link: { to: '/settings/branding?tab=banks', label: 'Open Bank accounts' } },
  { key: 'pages', topic: 'Your company', q: 'Hide parts we do not use', a: 'Settings > Pages to show: turn off parts for the whole company.' + ADMIN, words: 'hide menu pages modules turn off', link: { to: '/settings/branding?tab=pages', label: 'Open Pages to show' } },
  { key: 'user', topic: 'People', q: 'Add a person', a: 'Settings > People: add their name, email and role.' + ADMIN, words: 'user staff employee add invite member role', link: { to: '/users', label: 'Open People' } },
  { key: 'teams', topic: 'People', q: 'How teams work', a: 'A team has a manager who sees the team\'s work. Settings > Teams.' + ADMIN, words: 'team manager group reporting', link: { to: '/users?tab=teams', label: 'Open Teams' } },
  { key: 'log', topic: 'People', q: 'See who changed what', a: 'Settings > Activity log: what was done, by whom, when.' + ADMIN, words: 'audit log history who changed activity', link: { to: '/audit-logs', label: 'Open Activity log' } },
  { key: 'forgot', topic: 'Account', q: 'Forgot password', a: 'Sign-in page > "Forgot password?" and follow the email. No email? Ask your company admin.', words: 'forgot password reset locked out cannot sign in login', link: { to: '/account?tab=security', label: 'Open Password and devices' } },
  { key: '2fa', topic: 'Account', q: 'Make my account safer', a: 'My account > Password and devices: turn on sign-in codes, sign out other devices.', words: 'two factor 2fa security code authenticator device sign out', link: { to: '/account?tab=security', label: 'Open Password and devices' } },
  { key: 'stuck', topic: 'Account', q: 'Something does not work', a: 'Chat with the CRM team: say what you did and what went wrong. A picture helps.', words: 'problem error bug broken not working support help', link: { to: '/support/chat', label: 'Chat with the CRM team' } },
];

export interface NewsItem { date: string; title: string; text: string; link?: { to: string; label: string } }

/** Newest first. The date is YYYY-MM-DD. */
export const WHATS_NEW: NewsItem[] = [
  { date: '2026-12-18', title: 'Chat with the CRM team', text: 'Talk with the CRM team like in a messenger: answers appear by themselves, and two ticks show when your message was read.', link: { to: '/support/chat', label: 'Try the chat' } },
  { date: '2026-12-18', title: 'Give the CRM team access', text: 'When something does not work, an admin can let the CRM team look inside the company for a short time, and stop it any time.', link: { to: '/support/access', label: 'Open' } },
  { date: '2026-12-18', title: 'A new Help page', text: 'Search, quick answers, what is new, and how to reach the CRM team, all in one place.' },
];

const SEEN = 'crm_news_seen';
export const newsSeen = (): string => { try { return localStorage.getItem(SEEN) || ''; } catch { return ''; } };
export const markNewsSeen = () => { try { localStorage.setItem(SEEN, WHATS_NEW[0]?.date || ''); } catch { /* private mode */ } };
