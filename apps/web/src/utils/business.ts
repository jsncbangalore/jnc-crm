/** The Projects page and everything that leads to it. Switched off on 12 Dec 2026; true brings it all back. */
export const PROJECTS_ON = false as boolean;

/** What a company does, chosen at sign-up or in Settings. It only tidies the menu and words; it never blocks anything. */
export const BUSINESS_TYPES: [string, string, string][] = [
  ['products', 'Products and installation', 'Sell, build or install goods'],
  ['it', 'IT and software', 'Websites, apps, support'],
  ['marketing', 'Digital marketing', 'Ads, social media, SEO, design'],
];
export const TYPE_LABEL: Record<string, string> = Object.fromEntries(BUSINESS_TYPES.map(([k, l]) => [k, l]));

/** Pages a company without goods does not need */
export const HIDEABLE_PAGES: [string, string][] = [
  ['orders', 'Orders'],
  ['shipments', 'Shipments'],
  ['inventory', 'Inventory'],
  ['suppliers', 'Suppliers'],
];

/** Same rule as the server uses at sign-up: only companies that handle goods get those pages */
export const pagesHiddenFor = (types: string[]): string[] => (types.length && !types.includes('products') ? HIDEABLE_PAGES.map(([k]) => k) : []);

/** The pages a company with these types gets, in menu order, for the sign-up form and Settings */
export const pagesFor = (types: string[]): string[] => {
  const hidden = pagesHiddenFor(types);
  return ['Leads', 'Quotations', 'Customers', ...HIDEABLE_PAGES.filter(([k]) => !hidden.includes(k)).map(([, l]) => l), 'Invoices', 'Bills', 'Ledger', ...(PROJECTS_ON ? [projectsWord(types)] : []), 'Daily Activities'];
};

/** A company that only does marketing thinks of its projects as client work */
export const projectsWord = (types?: string[] | null) => (types?.length && types.every((t) => t === 'marketing') ? 'Client work' : 'Projects');
