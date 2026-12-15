/* --- C2PA CONTENT CREDENTIALS & PROVENANCE NOTICE ---
 * c2pa.action: 'c2pa.created'
 * c2pa.ai_training: 'disallowed'
 * c2pa.do_not_train: true
 * rights: 'All rights reserved by original author. Automated AI scraping without license is prohibited.'
 * ----------------------------------------------------- */

import { Type } from 'class-transformer';
import {
  IsString,
  IsNotEmpty,
  IsOptional,
  IsNumber,
  IsArray,
  Min,
  Max,
  MaxLength,
  IsBoolean,
  ValidateNested,
  ArrayMaxSize,
  ValidateIf,
} from 'class-validator';
import {
  SanitizeText,
  TrimString,
  IsValidName,
  IsValidPhone,
  IsValidEmail,
  IsValidGstin,
  CleanItemText,
  IsItemText,
  IsValidUnitRate,
  IsValidGstRate,
  IsValidLogo,
  CleanPhone,
  CleanGstin,
  CleanPan,
  CleanIfsc,
} from '../../common/validation.transformers';

export class InvoiceLineItemDto {
  /** The item of the converted document this line takes from */
  @IsString()
  @IsOptional()
  @MaxLength(300)
  sourceKey?: string;

  @IsString()
  @IsOptional()
  skuId?: string;

  @CleanItemText()
  @SanitizeText()
  @IsString()
  @IsItemText()
  description: string;

  @TrimString()
  @IsString()
  @IsOptional()
  @MaxLength(20)
  hsnCode?: string;

  @SanitizeText()
  @IsString()
  @IsOptional()
  @MaxLength(50)
  unit?: string;

  @IsNumber()
  @Min(0.0001)
  @Max(100000)
  quantity: number;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100000000)
  // A rate of 0 is allowed here only for delivery challans, which carry no prices; the service rejects 0 for every other type
  @ValidateIf((o) => o.unitPrice !== 0)
  @IsValidUnitRate()
  unitPrice: number;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  discount?: number;

  @IsOptional()
  @IsNumber()
  @IsValidGstRate()
  taxRate?: number;

  @IsOptional()
  @IsBoolean()
  isExempt?: boolean;

  @IsOptional()
  @IsBoolean()
  isNilRated?: boolean;

  @IsOptional()
  @IsString()
  taxExemption?: string;

  @IsOptional()
  @IsString()
  taxExemptReason?: string;
}

export class RecordPaymentNowDto {
  @IsNumber()
  @IsOptional()
  amount?: number;

  @IsString()
  @IsOptional()
  paymentMethod?: string;

  @IsString()
  @IsOptional()
  reference?: string;

  @IsString()
  @IsOptional()
  bankAccountId?: string;

  @IsString()
  @IsOptional()
  notes?: string;
}

export class CreateDirectInvoiceDto {
  /** The saved document this one is made from */
  @IsString()
  @IsOptional()
  convertFromId?: string;

  /** The person agreed to convert more than is left */
  @IsBoolean()
  @IsOptional()
  convertAgain?: boolean;

  /** Take the goods on this document out of stock (a credit note puts them back) */
  @IsBoolean()
  @IsOptional()
  moveStock?: boolean;

  /** An administrator agreed to sell more than is in stock */
  @IsBoolean()
  @IsOptional()
  allowNegativeStock?: boolean;

  @IsString()
  @IsOptional()
  docType?: string;

  /** Empty takes the project off */
  @IsString()
  @IsOptional()
  projectId?: string;

  /** Sales order this document is made for (e.g. from Create Shipment) */
  @IsString()
  @IsOptional()
  orderId?: string;

  /** Approved quotation this invoice is made from, when there is no order */
  @IsString()
  @IsOptional()
  quotationId?: string;

  @IsString()
  @IsOptional()
  companyId?: string;

  @IsString()
  @IsOptional()
  customerId?: string;

  @IsString()
  @IsOptional()
  invoiceNumber?: string;

  @IsString()
  @IsOptional()
  invoiceDate?: string;

  @IsString()
  @IsOptional()
  dueDate?: string;

  @IsString()
  @IsOptional()
  poDate?: string;

  @IsString()
  @IsOptional()
  buyerOrderNo?: string;

  @IsString()
  @IsOptional()
  referenceNo?: string;

  @IsString()
  @IsOptional()
  customerName?: string;

  @CleanPhone()
  @IsString()
  @IsOptional()
  customerPhone?: string;

  @IsString()
  @IsOptional()
  customerEmail?: string;

  @IsString()
  @IsOptional()
  customerAddress?: string;

  @IsString()
  @IsOptional()
  billingAddress?: string;

  @IsString()
  @IsOptional()
  shippingAddress?: string;

  @IsString()
  @IsOptional()
  deliveryAddress?: string;

  @CleanGstin()
  @IsString()
  @IsOptional()
  @IsValidGstin()
  customerGstin?: string;

  @IsString()
  @IsOptional()
  customerState?: string;

  @IsString()
  @IsOptional()
  paymentTerms?: string;

  @IsString()
  @IsOptional()
  paymentStatus?: string;

  @IsString()
  @IsOptional()
  deliverySchedule?: string;

  @IsString()
  @IsOptional()
  lutBondNo?: string;

  @IsString()
  @IsOptional()
  lutValidity?: string;

  @IsBoolean()
  @IsOptional()
  lutAcknowledged?: boolean;

  @IsBoolean()
  @IsOptional()
  isSez?: boolean;

  @IsString()
  @IsOptional()
  sezType?: string;

  @IsNumber()
  @IsOptional()
  advancePercent?: number;

  @IsNumber()
  @IsOptional()
  advanceAdjusted?: number;

  @IsNumber()
  @IsOptional()
  balanceDue?: number;

  @IsString()
  @IsOptional()
  paymentMethod?: string;

  @IsString()
  @IsOptional()
  transactionRef?: string;

  @IsString()
  @IsOptional()
  notes?: string;

  @IsArray()
  @IsOptional()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => InvoiceLineItemDto)
  lines?: InvoiceLineItemDto[];

  @IsArray()
  @IsOptional()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => InvoiceLineItemDto)
  items?: InvoiceLineItemDto[];

  @IsNumber()
  @IsOptional()
  discount?: number;

  @IsNumber()
  @IsOptional()
  shippingCharges?: number;

  @IsOptional()
  @ValidateNested()
  @Type(() => RecordPaymentNowDto)
  recordPaymentNow?: RecordPaymentNowDto;

  @IsBoolean()
  @IsOptional()
  applyAdvance?: boolean;

  @IsBoolean()
  @IsOptional()
  confirmedHighAmount?: boolean;

  @IsBoolean()
  @IsOptional()
  confirmHighAmount?: boolean;

  @IsBoolean()
  @IsOptional()
  isManualNumber?: boolean;
}

export class UpdateInvoiceDto {
  /** An administrator confirmed that stock may go below zero */
  @IsOptional()
  @IsBoolean()
  allowNegativeStock?: boolean;

  /** Empty takes the project off */
  @IsString()
  @IsOptional()
  projectId?: string;

  @IsString()
  @IsOptional()
  docType?: string;

  @IsString()
  @IsOptional()
  invoiceNumber?: string;

  @IsString()
  @IsOptional()
  invoiceDate?: string;

  @IsString()
  @IsOptional()
  dueDate?: string;

  @IsString()
  @IsOptional()
  poDate?: string;

  @IsString()
  @IsOptional()
  buyerOrderNo?: string;

  @IsString()
  @IsOptional()
  referenceNo?: string;

  @IsString()
  @IsOptional()
  customerName?: string;

  @CleanPhone()
  @IsString()
  @IsOptional()
  customerPhone?: string;

  @IsString()
  @IsOptional()
  customerEmail?: string;

  @IsString()
  @IsOptional()
  customerAddress?: string;

  @IsString()
  @IsOptional()
  billingAddress?: string;

  @IsString()
  @IsOptional()
  shippingAddress?: string;

  @IsString()
  @IsOptional()
  deliveryAddress?: string;

  @CleanGstin()
  @IsString()
  @IsOptional()
  @IsValidGstin()
  customerGstin?: string;

  @IsString()
  @IsOptional()
  customerState?: string;

  @IsString()
  @IsOptional()
  paymentTerms?: string;

  @IsString()
  @IsOptional()
  paymentStatus?: string;

  @IsString()
  @IsOptional()
  status?: string;

  @IsString()
  @IsOptional()
  deliverySchedule?: string;

  @IsString()
  @IsOptional()
  lutBondNo?: string;

  @IsString()
  @IsOptional()
  lutValidity?: string;

  @IsBoolean()
  @IsOptional()
  lutAcknowledged?: boolean;

  @IsBoolean()
  @IsOptional()
  isSez?: boolean;

  @IsString()
  @IsOptional()
  sezType?: string;

  @IsNumber()
  @IsOptional()
  advancePercent?: number;

  @IsNumber()
  @IsOptional()
  advanceAdjusted?: number;

  @IsNumber()
  @IsOptional()
  balanceDue?: number;

  @IsString()
  @IsOptional()
  paymentMethod?: string;

  @IsString()
  @IsOptional()
  transactionRef?: string;

  @IsString()
  @IsOptional()
  notes?: string;

  @IsArray()
  @IsOptional()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => InvoiceLineItemDto)
  lines?: InvoiceLineItemDto[];

  @IsArray()
  @IsOptional()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => InvoiceLineItemDto)
  items?: InvoiceLineItemDto[];

  @IsNumber()
  @IsOptional()
  discount?: number;

  @IsNumber()
  @IsOptional()
  shippingCharges?: number;

  @IsString()
  @IsOptional()
  customerId?: string;

  @IsString()
  @IsOptional()
  companyId?: string;

  // Accepted because the form sends them; updateDocument explains that payments go through Record Payment
  @IsOptional()
  @ValidateNested()
  @Type(() => RecordPaymentNowDto)
  recordPaymentNow?: RecordPaymentNowDto;

  @IsBoolean()
  @IsOptional()
  applyAdvance?: boolean;

  @IsBoolean()
  @IsOptional()
  confirmedHighAmount?: boolean;

  @IsBoolean()
  @IsOptional()
  confirmHighAmount?: boolean;

  @IsBoolean()
  @IsOptional()
  isManualNumber?: boolean;
}

export class CompanyProfileDto {
  @IsString()
  @IsOptional()
  name?: string;

  @IsString()
  @IsOptional()
  address?: string;

  @CleanGstin()
  @IsString()
  @IsOptional()
  gstin?: string;

  @CleanPan()
  @IsString()
  @IsOptional()
  pan?: string;

  @IsString()
  @IsOptional()
  email?: string;

  @CleanPhone()
  @IsString()
  @IsOptional()
  phone?: string;

  @IsString()
  @IsOptional()
  bankName?: string;

  @IsString()
  @IsOptional()
  bankBranch?: string;

  @IsString()
  @IsOptional()
  accountNumber?: string;

  @IsString()
  @IsOptional()
  ifscCode?: string;

  @IsString()
  @IsOptional()
  lutArn?: string;

  @IsString()
  @IsOptional()
  termsAndConditions?: string;
}

export class SignatorySettingsDto {
  @IsString()
  @IsOptional()
  companyName?: string;

  @IsString()
  @IsOptional()
  signatoryName?: string;

  @IsString()
  @IsOptional()
  signatoryDesignation?: string;

  @IsString()
  @IsOptional()
  @IsValidLogo()
  signatureImage?: string | null;

  @IsString()
  @IsOptional()
  @IsValidLogo()
  stampImage?: string | null;
}

export class GenerateFromOrderDto {
  @IsString()
  @IsOptional()
  paymentTerms?: string;

  @IsString()
  @IsOptional()
  dueDate?: string;

  @IsString()
  @IsOptional()
  notes?: string;

  @IsOptional()
  confirmDuplicate?: boolean;
}

export class VoidInvoiceDto {
  @IsString()
  @IsOptional()
  reason?: string;

  @IsOptional()
  reversePayments?: boolean;
}

export class RecordInvoicePaymentDto {
  @IsNumber()
  @Min(0.01)
  amount: number;

  @IsString()
  @IsOptional()
  paymentType?: string;

  @IsString()
  @IsOptional()
  paymentMethod?: string;

  @IsString()
  @IsOptional()
  transactionRef?: string;

  @IsString()
  @IsOptional()
  paymentDate?: string;

  @IsString()
  @IsOptional()
  notes?: string;

  @IsOptional()
  confirmDuplicate?: boolean;
}

export class EmailInvoiceDto {
  @IsString()
  @IsOptional()
  recipientEmail?: string;

  @IsString()
  @IsOptional()
  customNote?: string;

  @IsString()
  @IsOptional()
  templateType?: string;
}

export class DirectPrintDto {
  @IsString()
  @IsOptional()
  printerName?: string;

  @IsNumber()
  @IsOptional()
  @Min(1)
  copies?: number;

  @IsString()
  @IsOptional()
  copyType?: string;

  @IsString()
  @IsOptional()
  templateType?: string;

  @IsString()
  @IsOptional()
  paperSize?: string;
}

