/* --- C2PA CONTENT CREDENTIALS & PROVENANCE NOTICE ---
 * c2pa.action: 'c2pa.created'
 * c2pa.ai_training: 'disallowed'
 * c2pa.do_not_train: true
 * rights: 'All rights reserved by original author. Automated AI scraping without license is prohibited.'
 * ----------------------------------------------------- */

import { IsNotEmpty, IsString, IsOptional, IsNumber, IsIn, IsArray, IsBoolean, MaxLength, Min, Max } from 'class-validator';
import { SanitizeText, TrimString, IsValidName, IsValidContactName, IsValidPhone, IsValidEmail, IsValidQuantity, CleanPhone } from '../../common/validation.transformers';

export class CreateLeadDto {
  /** Empty takes the project off */
  @IsString()
  @IsOptional()
  projectId?: string;

  @SanitizeText()
  @IsNotEmpty()
  @IsString()
  @MaxLength(60)
  @IsValidContactName(60)
  customerName: string;

  @CleanPhone()
  @TrimString()
  @IsNotEmpty()
  @IsString()
  @MaxLength(20)
  @IsValidPhone()
  customerPhone: string;

  @SanitizeText()
  @IsOptional()
  @MaxLength(254)
  @IsValidEmail()
  customerEmail?: string;

  @SanitizeText()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  city?: string;

  @SanitizeText()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  state?: string;

  @IsOptional()
  @IsString()
  @IsIn(['indiamart', 'web', 'whatsapp', 'facebook_lead_ads', 'instagram_lead_ads', 'meta', 'manual'])
  source?: string;

  @SanitizeText()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  productCategory?: string;

  @SanitizeText()
  @IsOptional()
  @IsString()
  @MaxLength(150)
  productName?: string;

  @IsOptional()
  @IsNumber()
  @Min(0.0001)
  @Max(100000)
  @IsValidQuantity()
  quantity?: number;

  @SanitizeText()
  @IsOptional()
  @IsString()
  @MaxLength(50)
  unit?: string;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100000000)
  estimatedValue?: number;

  @SanitizeText()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  queryMessage?: string;

  @SanitizeText()
  @IsOptional()
  @IsString()
  @MaxLength(50)
  urgency?: string;

  @SanitizeText()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  companyName?: string;

  @IsOptional()
  @IsString()
  assignedToId?: string;

  @IsOptional()
  @IsString()
  rawPayload?: string;

  @IsOptional()
  @IsBoolean()
  forceSave?: boolean;

  @IsOptional()
  @IsBoolean()
  allowDuplicate?: boolean;

  // Resilient form aliases
  @IsOptional()
  @IsString()
  name?: string;

  @CleanPhone()
  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  email?: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class UpdateLeadStatusDto {
  @IsNotEmpty()
  @IsString()
  @IsIn(['new', 'contacted', 'qualified', 'quoted', 'won', 'lost'])
  status: string;

  /** Why, when a lead goes back */
  @SanitizeText()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;

  @SanitizeText()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  lostReason?: string;

  /** Takes back the move this person made a moment ago */
  @IsOptional()
  @IsBoolean()
  undo?: boolean;
}

export class CreateLeadActivityDto {
  @IsNotEmpty()
  @IsString()
  @IsIn(['call', 'email', 'note', 'meeting', 'reminder', 'task'])
  type: string;

  @IsNotEmpty()
  @IsString()
  title: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  scheduledAt?: string;

  @IsOptional()
  isCompleted?: boolean;
}

export class ShareLeadDto {
  @IsNotEmpty()
  @IsString()
  targetUserId: string;
}

export class ImportLeadsDto {
  @IsArray()
  records: any[];
}

export class UpdateLeadDto {
  /** Empty takes the project off */
  @IsString()
  @IsOptional()
  projectId?: string;

  @SanitizeText()
  @IsOptional()
  @IsString()
  @MaxLength(60)
  @IsValidContactName(60)
  customerName?: string;

  @CleanPhone()
  @TrimString()
  @IsOptional()
  @IsString()
  @MaxLength(30)
  customerPhone?: string;

  @SanitizeText()
  @IsOptional()
  @MaxLength(254)
  @IsValidEmail()
  customerEmail?: string;

  @SanitizeText()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  city?: string;

  @SanitizeText()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  state?: string;

  @SanitizeText()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  companyName?: string;

  @SanitizeText()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  productCategory?: string;

  @SanitizeText()
  @IsOptional()
  @IsString()
  @MaxLength(150)
  productName?: string;

  @IsOptional()
  @IsNumber()
  @Min(0.0001)
  @Max(100000)
  @IsValidQuantity()
  quantity?: number;

  @SanitizeText()
  @IsOptional()
  @IsString()
  @MaxLength(50)
  unit?: string;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100000000)
  estimatedValue?: number;

  @SanitizeText()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  queryMessage?: string;

  @SanitizeText()
  @IsOptional()
  @IsString()
  @MaxLength(50)
  urgency?: string;

  @IsOptional()
  @IsString()
  assignedToId?: string;

  @IsOptional()
  @IsString()
  ownerDisplayName?: string;

  @IsOptional()
  @IsString()
  nextFollowUpAt?: string;

  @IsOptional()
  @IsString()
  lostReason?: string;

  @IsOptional()
  @IsString()
  status?: string;
}

