/**
 * Everything the CRM can do, in one list. The index page's feature search reads it;
 * add a new feature here and it shows up there.
 */
import { PROJECTS_ON } from '../utils/business';

export type FeatureCategory =
  | 'Sales'
  | 'GST billing'
  | 'Dispatch'
  | 'Inventory'
  | 'Accounts'
  | 'Projects'
  | 'Insight'
  | 'Team'
  | 'Security'
  | 'Your brand';

export interface CatalogFeature {
  id: string;
  title: string;
  category: FeatureCategory;
  summary: string;
  keywords: string[];
}

const shown = (category: FeatureCategory) => PROJECTS_ON || category !== 'Projects';

export const FEATURE_CATEGORIES: FeatureCategory[] = ([
  'Sales',
  'GST billing',
  'Dispatch',
  'Inventory',
  'Accounts',
  'Projects',
  'Insight',
  'Team',
  'Security',
  'Your brand',
] as FeatureCategory[]).filter(shown);

const ALL_FEATURES: CatalogFeature[] = [
  // Sales
  { id: 'leads', category: 'Sales', title: 'Leads and lead import', summary: 'Capture leads by hand, from Excel or CSV, and track each one to a sale.', keywords: ['lead', 'import', 'excel', 'csv', 'pipeline', 'enquiry'] },
  { id: 'web-forms', category: 'Sales', title: 'Website lead forms', summary: 'Put a lead form on your website; inquiries land straight in the CRM.', keywords: ['form', 'website', 'web to lead', 'inquiry', 'embed', 'webhook'] },
  { id: 'public-inquiry', category: 'Sales', title: 'Public inquiry page', summary: 'A branded page customers can use to send you a request for quote.', keywords: ['inquiry', 'rfq', 'request', 'quote', 'public page'] },
  { id: 'quotations', category: 'Sales', title: 'Quotations', summary: 'Priced quotes with GST that turn into orders in one click.', keywords: ['quote', 'quotation', 'estimate', 'proposal', 'pdf'] },
  { id: 'orders', category: 'Sales', title: 'Sales orders', summary: 'Follow every order from confirmation to delivery and invoice.', keywords: ['order', 'sales order', 'so', 'delivery'] },
  { id: 'customers', category: 'Sales', title: 'Customers and contacts', summary: 'One record per customer with contacts, GSTIN and full history.', keywords: ['customer', 'party', 'client', 'contact', 'account'] },
  { id: 'shared-cart', category: 'Sales', title: 'Shared cart link', summary: 'Send a customer a link to a ready cart they can review and confirm.', keywords: ['cart', 'share', 'link', 'whatsapp'] },

  // GST billing
  { id: 'tax-invoice', category: 'GST billing', title: 'GST tax invoices', summary: 'Correct CGST and SGST or IGST split from place of supply, printed as PDF.', keywords: ['gst', 'invoice', 'tax invoice', 'cgst', 'sgst', 'igst', 'pdf', 'print'] },
  { id: 'sez-invoice', category: 'GST billing', title: 'SEZ invoices (LUT or bond)', summary: 'Zero-rated SEZ supplies with your LUT or bond details.', keywords: ['sez', 'lut', 'bond', 'export', 'zero rated'] },
  { id: 'other-documents', category: 'GST billing', title: 'Proforma, challan, bill of supply', summary: 'Proforma invoices, delivery challans and bills of supply from the same screen.', keywords: ['proforma', 'pi', 'delivery challan', 'dc', 'bill of supply'] },
  { id: 'credit-notes', category: 'GST billing', title: 'Credit notes', summary: 'Issue credit notes and apply them against open invoices.', keywords: ['credit note', 'return', 'adjustment', 'cn'] },
  { id: 'purchase-orders', category: 'GST billing', title: 'Purchase orders', summary: 'Send POs to suppliers with delivery schedules.', keywords: ['po', 'purchase order', 'supplier', 'vendor'] },
  { id: 'numbering', category: 'GST billing', title: 'Document numbers and print formats', summary: 'Automatic or manual numbers per series; A4 or A5, original and duplicate copies.', keywords: ['number', 'series', 'prefix', 'format', 'a4', 'a5', 'duplicate', 'template'] },
  { id: 'payments', category: 'GST billing', title: 'Payments and receivables', summary: 'Record payments and advances, and see what is overdue.', keywords: ['payment', 'receipt', 'advance', 'receivable', 'overdue', 'outstanding', 'due'] },
  { id: 'email-documents', category: 'GST billing', title: 'Email documents to customers', summary: 'Send invoices and quotes as PDF from your own company mail.', keywords: ['email', 'send', 'mail', 'pdf', 'share'] },

  // Dispatch
  { id: 'shipments', category: 'Dispatch', title: 'Shipments and tracking', summary: 'Courier, AWB and tracking number on every dispatch and invoice.', keywords: ['shipment', 'dispatch', 'courier', 'awb', 'tracking', 'delivery'] },
  { id: 'courier-charges', category: 'Dispatch', title: 'Courier charges and bills', summary: 'Courier costs and bills linked to the shipment and invoice.', keywords: ['courier charge', 'freight', 'shipping cost', 'courier bill'] },

  // Inventory
  { id: 'stock', category: 'Inventory', title: 'Stock and SKUs', summary: 'Live stock by SKU and warehouse, with every movement logged.', keywords: ['stock', 'inventory', 'sku', 'product', 'warehouse', 'item'] },
  { id: 'transfers', category: 'Inventory', title: 'Stock transfers and project stock', summary: 'Move stock between warehouses and see stock reserved per project.', keywords: ['transfer', 'warehouse', 'project', 'reserve', 'allocation'] },
  { id: 'suppliers', category: 'Inventory', title: 'Suppliers and purchase bills', summary: 'Supplier records and purchase bills that update stock.', keywords: ['supplier', 'vendor', 'purchase bill', 'purchase', 'grn'] },
  { id: 'bulk-import', category: 'Inventory', title: 'Bulk Excel import', summary: 'Load products, stock and customers from a spreadsheet.', keywords: ['import', 'excel', 'bulk', 'upload', 'csv'] },

  // Accounts
  { id: 'ledger', category: 'Accounts', title: 'Party ledger', summary: 'Customer and supplier statements with opening balances, as PDF.', keywords: ['ledger', 'statement', 'account', 'balance', 'opening'] },
  { id: 'bank-accounts', category: 'Accounts', title: 'Bank accounts on documents', summary: 'Several company bank accounts; pick which one prints on each invoice.', keywords: ['bank', 'ifsc', 'upi', 'account'] },

  // Projects
  { id: 'projects', category: 'Projects', title: 'Projects and components', summary: 'Tasks, hours, papers, files and the component list of every job in one place.', keywords: ['project', 'task', 'hours', 'component', 'job', 'team'] },
  { id: 'project-profit', category: 'Projects', title: 'Profit for each project', summary: 'Invoices less components, bills and work, with budget and steps to invoice.', keywords: ['profit', 'budget', 'cost', 'milestone', 'margin'] },
  { id: 'support-contracts', category: 'Projects', title: 'Support and renewals', summary: 'Support requests, yearly contracts, domains and licences with reminders before they end.', keywords: ['support', 'amc', 'ticket', 'domain', 'hosting', 'licence', 'renewal'] },
  { id: 'content-campaigns', category: 'Projects', title: 'Content and campaigns', summary: 'Content calendar, customer approval by link, campaign results and a monthly report.', keywords: ['marketing', 'social media', 'content', 'calendar', 'approval', 'campaign', 'ads', 'leads'] },

  // Insight
  { id: 'dashboard', category: 'Insight', title: 'Dashboard and analytics', summary: 'Leads, quotes, orders, receivables and team activity at a glance.', keywords: ['dashboard', 'analytics', 'report', 'chart', 'kpi'] },

  // Team
  { id: 'roles', category: 'Team', title: 'Users and roles', summary: 'Nine ready roles, from Administrator to Sales Representative.', keywords: ['user', 'role', 'admin', 'staff', 'employee', 'permission'] },
  { id: 'access-teams', category: 'Team', title: 'Access teams', summary: 'Choose page by page what each team can see and do.', keywords: ['team', 'access', 'permission', 'page access', 'restrict'] },
  { id: 'daily-activities', category: 'Team', title: 'Daily activities and follow-ups', summary: 'Daily work logs, follow-up reminders and notifications.', keywords: ['activity', 'daily', 'log', 'follow up', 'reminder', 'notification', 'task'] },

  // Security
  { id: 'two-step', category: 'Security', title: 'Two-step sign-in', summary: 'Authenticator app or email code on top of the password.', keywords: ['2fa', 'two factor', 'otp', 'authenticator', 'security', 'login'] },
  { id: 'audit', category: 'Security', title: 'Audit logs and session control', summary: 'Who changed what and when; idle sessions sign out on their own.', keywords: ['audit', 'log', 'history', 'session', 'timeout'] },
  { id: 'isolation', category: 'Security', title: 'Private company data', summary: 'Each company sees only its own data.', keywords: ['privacy', 'data', 'separate', 'isolation', 'tenant'] },

  // Your brand
  { id: 'branding', category: 'Your brand', title: 'Logo, stamp and signatory', summary: 'Your logo, company stamp and signature on every document.', keywords: ['logo', 'stamp', 'signature', 'signatory', 'brand'] },
  { id: 'gst-profile', category: 'Your brand', title: 'GST profile', summary: 'GSTIN, PAN, address and state used across all documents.', keywords: ['gstin', 'pan', 'gst profile', 'address', 'state'] },
  { id: 'mail-accounts', category: 'Your brand', title: 'Company mail accounts', summary: 'Send documents from your own email address.', keywords: ['mail', 'smtp', 'email account', 'sender'] },
];
export const FEATURE_CATALOG = ALL_FEATURES.filter((f) => shown(f.category));

/** Case-insensitive search over title, summary and keywords; title matches rank first. */
export function searchFeatures(query: string, category: FeatureCategory | 'All' = 'All'): CatalogFeature[] {
  const q = query.trim().toLowerCase();
  const pool = category === 'All' ? FEATURE_CATALOG : FEATURE_CATALOG.filter((f) => f.category === category);
  if (!q) return pool;
  const words = q.split(/\s+/).filter(Boolean);
  const scored = pool
    .map((f) => {
      const title = f.title.toLowerCase();
      const hay = `${title} ${f.summary.toLowerCase()} ${f.keywords.join(' ').toLowerCase()} ${f.category.toLowerCase()}`;
      if (!words.every((w) => hay.includes(w))) return null;
      const score = (title.includes(q) ? 4 : 0) + words.filter((w) => title.includes(w)).length * 2 + (f.keywords.some((k) => k.includes(q)) ? 1 : 0);
      return { f, score };
    })
    .filter((x): x is { f: CatalogFeature; score: number } => x !== null);
  scored.sort((a, b) => b.score - a.score);
  return scored.map((x) => x.f);
}
