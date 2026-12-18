/* --- C2PA CONTENT CREDENTIALS & PROVENANCE NOTICE ---
 * c2pa.action: 'c2pa.created'
 * c2pa.ai_training: 'disallowed'
 * c2pa.do_not_train: true
 * rights: 'All rights reserved by original author. Automated AI scraping without license is prohibited.'
 * ----------------------------------------------------- */

export type Role =
  | 'administrator'
  | 'sub_administrator'
  | 'project_manager'
  | 'developer_lead'
  | 'store_inventory_manager'
  | 'finance_specialist'
  | 'accountant'
  | 'sales_representative'
  | 'developer'
  | 'platform_super_admin'
  | 'platform_admin'
  | 'platform_support'
  | 'platform_billing'
  | 'platform_developer'
  | 'tenant_admin'
  | 'admin'
  | 'sub_admin'
  | 'employee'
  | 'sales'
  | 'store_manager'
  | 'finance'
  | 'client'
  | 'customer';
export type LeadSource = 'indiamart' | 'web' | 'whatsapp' | 'manual';
export type LeadStatus = 'new' | 'contacted' | 'qualified' | 'quoted' | 'won' | 'lost';
export type OrderStatus = 'confirmed' | 'processing' | 'dispatched' | 'delivered' | 'cancelled';
export type ShipmentStatus = 'dispatched' | 'in_transit' | 'out_for_delivery' | 'delivered';

export interface Tenant {
  id: string;
  code: string;
  name: string;
  slug: string;
  status: 'active' | 'suspended' | 'expired';
  planTier: 'starter' | 'standard' | 'professional' | 'enterprise';
  maxUsers: number;
  logoUrl?: string;
  phone?: string;
  email?: string;
  address?: string;
  city?: string;
  state?: string;
  gstin?: string;
  currency?: string;
  lutBondNo?: string;
  lutValidity?: string;
  invoicePrefix?: string;
  requireTwoFactor?: boolean;
  isDemo?: boolean;
  /** Set while the company is on a free trial; sign-in stops after this date. */
  trialEndsAt?: string | null;
  /** What the company does (products, it, marketing). Empty = not chosen. */
  businessTypes?: string[];
  /** Menu pages the company switched off in Settings */
  hiddenPages?: string[];
  /** 'platform' (created by the platform owner) or 'self_signup'. */
  signupSource?: string | null;
  isInternal?: boolean;
  deletedAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
  _count?: {
    users?: number;
    leads?: number;
    orders?: number;
    invoices?: number;
    skus?: number;
    projects?: number;
    mailAccounts?: number;
  };
}

export interface User {
  id: string;
  tenantId?: string;
  tenant?: Tenant;
  /** null = the welcome note and tour have not been shown to this user yet. */
  onboardingSeenAt?: string | null;
  employeeCode: string;
  name: string;
  email: string;
  phone?: string;
  phoneVerified?: boolean;
  phoneVerifiedAt?: string | null;
  photoUrl?: string;
  role: Role;
  /** platform team only: what this person may do (see utils/platformAccess.ts) */
  platformAccess?: 'owner' | 'support' | 'sales' | 'technical';
  teamId?: string;
  team?: string;
  teamRef?: { id: string; name: string; allowedPages?: string };
  pages?: string[];
  effectivePages?: string[];
  homePage?: string;
  warehouseId?: string;
  isActive: boolean;
  mustResetPassword?: boolean;
  lastLoginAt?: string;
  lastPasswordChangeAt?: string;
  twoFactor?: {
    method: 'totp' | 'email';
    enabledAt: string;
    hasBackupCodes: boolean;
  } | null;
  isDemo?: boolean;
  twoFactorGracePeriod?: {
    active: boolean;
    daysRemaining: number;
    deadline: string;
  } | null;
  createdById?: string;
  createdBy?: { id: string; name: string; employeeCode: string };
  createdAt?: string;
}

export interface Lead {
  projectId?: string | null;
  id: string;
  leadNumber: string;
  source: LeadSource;
  status: LeadStatus;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  city?: string;
  state?: string;
  productCategory?: string;
  productName?: string;
  quantity?: number;
  unit?: string;
  estimatedValue?: number;
  urgency?: 'urgent' | 'high' | 'standard' | 'planning' | string;
  queryMessage?: string;
  isDuplicate: boolean;
  companyId?: string;
  company?: { id: string; name: string };
  companyName?: string;
  assignedToId?: string;
  assignedTo?: Partial<User>;
  ownerDisplayName?: string | null;
  lostReason?: string | null;
  nextFollowUpAt?: string | Date | null;
  lastActivityAt?: string | Date | null;
  capturedAt: string;
  createdAt: string;
  updatedAt?: string;
  activities?: LeadActivity[];
  /** On the board: the last change of stage, with its reason */
  lastMove?: LeadActivity | null;
  quotations?: any[];
}

export interface Quotation {
  id: string;
  quotationNumber: string;
  customerName: string;
  customerPhone?: string;
  customerEmail?: string;
  status: string;
  totalAmount: number;
  [key: string]: any;
}

export interface LeadActivity {
  id: string;
  leadId: string;
  userId?: string;
  type: 'call' | 'email' | 'note' | 'meeting' | 'reminder' | 'task' | 'status_change';
  title: string;
  description?: string;
  scheduledAt?: string;
  completedAt?: string;
  isCompleted: boolean;
  createdAt: string;
  performedBy?: Partial<User>;
}

export interface Supplier {
  id: string;
  name: string;
  contactPerson?: string;
  email?: string;
  phone?: string;
  gstin?: string;
  address?: string;
  city?: string;
  notes?: string;
  leadTimeDays: number;
  paymentTermsDays?: number | null;
  state?: string | null;
  isActive: boolean;
  _count?: {
    stockMovements?: number;
    preferredSkus?: number;
  };
}

export interface Sku {
  id: string;
  skuCode: string;
  name: string;
  category: string;
  hsnCode?: string;
  packageType?: string;
  taxRate?: number;
  unitPrice: number;
  costPrice: number;
  reorderPoint: number;
  reorderQty: number;
  preferredSupplierId?: string;
  preferredSupplier?: Supplier;
  // Computed in API
  totalOnHand?: number;
  totalReserved?: number;
  totalAvailable?: number;
  isLowStock?: boolean;
  stockPercent?: number;
}

export interface PaymentRecord {
  id: string;
  orderId?: string;
  invoiceId?: string;
  amount: number;
  paymentType: 'advance' | 'milestone' | 'final_settlement' | 'full_payment' | string;
  paymentMethod: 'NEFT' | 'RTGS' | 'IMPS' | 'Cheque' | 'UPI' | 'Cash' | string;
  transactionRef?: string;
  paymentDate: string;
  notes?: string;
  recordedBy?: { id: string; name: string; employeeCode: string };
  createdAt: string;
}

export interface Order {
  projectId?: string | null;
  id: string;
  orderNumber: string;
  status: OrderStatus;
  paymentStatus: 'pending' | 'partial' | 'paid';
  advancePercent?: number;
  advanceAmount?: number;
  paidAmount?: number;
  balanceAmount?: number;
  paymentRef?: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  shippingAddress?: string;
  notes?: string;
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
  confirmedAt: string;
  lines: OrderLine[];
  shipments: Shipment[];
  invoices?: Invoice[];
  payments?: PaymentRecord[];
}

export interface OrderLine {
  id: string;
  skuId: string;
  sku: Sku;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
}

export interface Shipment {
  id: string;
  shipmentNumber: string;
  courierName: string;
  trackingNumber: string;
  trackingUrl?: string;
  status: ShipmentStatus;
  dispatchedAt: string;
  deliveredAt?: string;
}

export interface Company {
  id: string;
  name: string;
  gstin?: string;
  industry?: string;
  address?: string;
  city?: string;
  state?: string;
  website?: string;
  billingEmail?: string;
  createdAt?: string;
  contacts?: Array<{
    id: string;
    name: string;
    email?: string;
    phone: string;
    designation?: string;
    isPrimary: boolean;
  }>;
}

export interface SignatorySettings {
  companyName?: string;
  signatoryName: string;
  signatoryDesignation: string;
  signatureImage?: string | null;
  stampImage?: string | null;
}

export interface BrandingSettings {
  companyDisplayName: string;
  companyPhone: string;
  companyLogoUrl: string | null;
  privacyEmail?: string;
  supportEmail?: string;
}

export type DocumentType = 'tax_invoice' | 'sez_invoice' | 'proforma_invoice' | 'delivery_challan' | 'credit_note' | 'purchase_order';

export interface CompanyInvoiceProfile {
  companyName: string;
  tradingName: string;
  logoUrl?: string;
  address?: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  state: string;
  stateCode: string;
  pincode: string;
  phone: string;
  email: string;
  website: string;
  gstin: string;
  msmeUdyamNo: string;
  lutBondNo: string;
  lutValidity: string;
  bankDetails: {
    accountHolderName: string;
    bankName: string;
    accountNumber: string;
    ifscCode: string;
    branch: string;
  };
}

export interface Invoice {
  projectId?: string | null;
  id: string;
  invoiceNumber: string;
  docType?: DocumentType;
  orderId?: string;
  companyId?: string;
  createdById?: string;
  invoiceDate: string;
  dueDate?: string;
  poDate?: string;
  buyerOrderNo?: string;
  referenceNo?: string;
  deliverySchedule?: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  customerGstin?: string;
  customerState: string;
  placeOfSupply?: string;
  status?: string;
  billingAddress?: string;
  deliveryAddress?: string;
  lutBondNo?: string;
  lutValidity?: string;
  isSez?: boolean;
  advancePercent?: number;
  advanceAmount?: number;
  advanceAdjusted?: number;
  balanceDue?: number;
  paymentMethod?: string;
  transactionRef?: string;
  subtotal: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  totalAmount: number;
  roundOff?: number;
  paymentTerms?: string;
  paymentStatus: 'unpaid' | 'partial' | 'paid';
  convertedFrom?: { id: string; invoiceNumber: string; docType: string } | null;
  convertedTo?: { id: string; invoiceNumber: string; docType: string }[];
  pdfUrl?: string;
  isVoided: boolean;
  voidedAt?: string;
  voidReason?: string;
  notes?: string;
  createdAt: string;
  order?: Order;
  company?: Company;
  defaultBillingEmail?: string;
  signatorySettings?: SignatorySettings;
  companyProfile?: CompanyInvoiceProfile;
  createdBy?: Partial<User>;
  lines: InvoiceLine[];
  payments?: PaymentRecord[];
}

export interface InvoiceLine {
  id: string;
  invoiceId?: string;
  skuId?: string;
  hsnCode?: string;
  description: string;
  unit?: string;
  quantity: number;
  unitPrice: number;
  taxRate: number;
  cgstRate: number;
  cgstAmount: number;
  sgstRate: number;
  sgstAmount: number;
  igstRate: number;
  igstAmount: number;
  lineTotal: number;
  sku?: Sku;
}

export interface DashboardKpis {
  period?: string;
  periodLabel?: string;
  isPlatformOwner?: boolean;
  platformMetrics?: {
    totalCompanies: number;
    activeCompanies: number;
    totalUsers: number;
  } | null;
  clientTenantInfo?: {
    id: string;
    code: string;
    name: string;
    isOnboarded: boolean;
    gstin: string | null;
    city: string | null;
  } | null;
  kpis?: {
    leads?: {
      count: number;
      changePct: number;
      dailyAverage: string;
      trend: number[];
    } | null;
    quotations?: {
      openCount: number;
      openValue: number;
      expiringThisWeek: number;
    } | null;
    orders?: {
      inProgressCount: number;
    } | null;
    invoices?: {
      unpaidAmount: number;
      overdueCount: number;
      overdueAmount?: number;
    } | null;
    revenue?: {
      thisMonth: number;
    } | null;
    inventory?: {
      lowStockCount: number;
    } | null;
  };
  needsAttention?: Array<{
    id: string;
    type: 'setup' | 'low_stock' | 'expiring_quote' | 'overdue_invoice' | 'unassigned_lead';
    text: string;
    actionLabel: string;
    actionLink: string;
  }>;
  leadsChart?: {
    total: number;
    dailyAverage: string;
    sources: string[];
    days: Array<{
      date: string;
      total: number;
      [source: string]: number | string;
    }>;
  } | null;
  pipeline?: {
    total: number;
    winRate: number;
    periodLabel: string;
    stages: Array<{
      stage: string;
      label: string;
      count: number;
      percent: number;
      color: string;
    }>;
  } | null;
  recentOrders?: Array<{
    id: string;
    orderNumber: string;
    customerName: string;
    totalAmount: number;
    status: OrderStatus;
    confirmedAt: string;
  }> | null;
  followUpsDue?: Array<{
    id: string;
    title: string;
    customerName: string;
    scheduledAt: string;
    isOverdue: boolean;
  }> | null;
  leadsToday?: {
    total: number;
    breakdown?: Record<string, number>;
  };
  pendingFollowUps?: number;
  ordersInTransit?: number;
  lowStockSkus?: number;
  activeSuppliers?: number;
  leadsByStatus?: Record<string, number>;
  leadTrend?: Array<{
    date: string;
    total: number;
    [source: string]: number | string;
  }>;
}

export interface Warehouse {
  id: string;
  code: string;
  name: string;
  address?: string;
  city?: string;
  isActive?: boolean;
}

export interface StockTransfer {
  id: string;
  transferNumber: string;
  skuId: string;
  sourceWarehouseId: string;
  destinationWarehouseId: string;
  quantity: number;
  status: 'in_transit' | 'completed' | 'cancelled';
  notes?: string;
  initiatedById?: string;
  initiatedAt: string;
  receivedById?: string;
  receivedAt?: string;
  cancelledAt?: string;
  createdAt: string;
  sku?: Sku;
  sourceWarehouse?: Warehouse;
  destinationWarehouse?: Warehouse;
  initiatedBy?: { id: string; name: string; employeeCode: string };
  receivedBy?: { id: string; name: string; employeeCode: string };
}

export type AutomationStepType =
  | 'send_email'
  | 'send_sms'
  | 'create_in_app_task'
  | 'update_lead_field'
  | 'reassign_record'
  | 'wait_then_continue';

export interface AutomationStep {
  id?: string;
  ruleId?: string;
  stepOrder: number;
  stepType: AutomationStepType;
  config: string | Record<string, any>;
  createdAt?: string;
  updatedAt?: string;
}

export interface AutomationRule {
  id: string;
  name: string;
  triggerEvent: string;
  conditionJson: string;
  actionType?: string;
  actionPayloadJson?: string;
  steps: AutomationStep[];
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export type CustomFieldType =
  | 'text'
  | 'textarea'
  | 'number'
  | 'currency'
  | 'date'
  | 'checkbox'
  | 'picklist'
  | 'lookup'
  | 'email'
  | 'phone'
  | 'url';

export interface CustomField {
  id: string;
  objectId: string;
  apiName: string;
  label: string;
  fieldType: CustomFieldType;
  isRequired: boolean;
  isUnique: boolean;
  picklistValues?: string; // JSON string array
  lookupTargetObject?: string;
  displayOrder: number;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string | null;
}

export interface CustomObject {
  id: string;
  apiName: string;
  label: string;
  pluralLabel: string;
  description?: string;
  type: 'Custom Object' | 'Standard Object';
  isStandard?: boolean;
  fieldsCount?: number;
  fields?: CustomField[];
  createdById?: string;
  createdAt?: string;
  updatedAt?: string;
  lastModified?: string;
  createdBy?: { id: string; name: string; employeeCode: string };
}

export interface ProjectStockPosition {
  id: string;
  project: string;
  reference: string;
  quantity: number;
  itemCode: string;
  partValue?: string | null;
  package?: string | null;
  unit: string;
  bomQtyPerUnit: number;
  batchQty: number;
  plannedRequirement: number;
  openingStock: number;
  inflow: number;
  outflow: number;
  presentStock: number;
  shortage: number;
  status: 'Sufficient' | 'Shortage' | 'Critical Shortage' | 'Surplus' | string;
  notes?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MailAccount {
  id: string;
  tenantId: string;
  name: string;
  email: string;
  senderName?: string;
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
  encryption: 'starttls' | 'ssl';
  isSecure?: boolean;
  purpose: string;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface DomainHealthResult {
  domain: string;
  spf: {
    status: 'found' | 'missing' | 'invalid';
    record?: string;
    fix: string;
  };
  dkim: {
    status: 'found' | 'not_found_common' | 'missing' | 'invalid';
    selector?: string;
    record?: string;
    fix: string;
  };
  dmarc: {
    status: 'found' | 'missing' | 'invalid';
    record?: string;
    fix: string;
  };
}
