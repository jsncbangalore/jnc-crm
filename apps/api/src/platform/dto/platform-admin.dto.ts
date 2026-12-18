/* --- C2PA CONTENT CREDENTIALS & PROVENANCE NOTICE ---
 * c2pa.action: 'c2pa.created'
 * c2pa.ai_training: 'disallowed'
 * c2pa.do_not_train: true
 * rights: 'All rights reserved by original author. Automated AI scraping without license is prohibited.'
 * ----------------------------------------------------- */

import {
  IsString,
  IsOptional,
  IsBoolean,
  IsEmail,
  MinLength,
  MaxLength,
  Matches,
  IsIn,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { IsValidContactName, IsValidPhone, SanitizeText, cleanPhoneNumber } from '../../common/validation.transformers';
import { ROLE_RANKS } from '../../common/roles-permissions';

const COMPANY_ROLES = Object.keys(ROLE_RANKS).filter((r) => !r.startsWith('platform') && r !== 'super_admin');

export class ResetTenantAdminPasswordDto {
  @IsOptional()
  @IsString({ message: 'Please enter a valid password.' })
  @MinLength(12, { message: 'Password should be at least 12 characters long.' })
  @MaxLength(200, { message: 'Password cannot exceed 200 characters.' })
  @Matches(/^(?!\s*$).+/, { message: 'Password cannot be empty or whitespace only.' })
  newPassword?: string;

  @IsOptional()
  @IsEmail()
  adminEmail?: string;

  @IsOptional()
  @IsBoolean()
  sendEmail?: boolean;

  @IsOptional()
  @IsBoolean()
  mustResetPassword?: boolean;

  @IsOptional()
  @IsString()
  appUrl?: string;

  @IsOptional()
  @IsString()
  adminPhone?: string;
}

/** A person added to a company from the platform. Platform roles are never given inside a company. */
export class AddTenantUserDto {
  @SanitizeText()
  @IsString()
  @MaxLength(60)
  @IsValidContactName(60)
  name: string;

  @SanitizeText()
  @IsEmail({}, { message: 'Enter a whole email address, for example name@company.com.' })
  @MaxLength(254)
  email: string;

  @Transform(({ value }) => (typeof value === 'string' && value.trim() ? cleanPhoneNumber(value) : undefined))
  @IsOptional()
  @IsValidPhone()
  phone?: string;

  @IsOptional()
  @IsIn(COMPANY_ROLES, { message: 'Choose a role of this company.' })
  role?: string;

  @SanitizeText()
  @IsOptional()
  @IsString()
  @MaxLength(40)
  employeeCode?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  password?: string;
}

export class CreatePlatformAdminDto {
  @IsEmail({}, { message: 'Enter a whole email address, for example name@company.com.' })
  @MaxLength(254)
  email: string;

  @SanitizeText()
  @IsString()
  @MaxLength(60)
  @IsValidContactName(60)
  name: string;

  @IsOptional()
  @IsString()
  fullName?: string;

  @IsOptional()
  @IsString()
  phone?: string;

  /** Only this role can sign in to the platform */
  @IsOptional()
  @IsIn(['platform_super_admin'], { message: 'A platform administrator has the role Platform Super Admin.' })
  role?: string;

  /** owner: everything; support: feedback, sign-ups, errors and reading companies */
  @IsOptional()
  @IsIn(['owner', 'support', 'sales', 'technical'], { message: 'Choose Owner, Support, Sales or Technical.' })
  access?: string;

  @IsOptional()
  @IsString()
  password?: string;
}

export class TogglePlatformAdminActiveDto {
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class PermanentDeleteTenantDto {
  @IsString({ message: 'Confirmation code is required.' })
  confirmCode: string;

  @IsOptional()
  @IsString()
  stepUpToken?: string;

  @IsOptional()
  @IsString()
  twoFactorCode?: string;
}

export class PlatformAccessDto {
  @IsIn(['owner', 'support', 'sales', 'technical'], { message: 'Choose Owner, Support, Sales or Technical.' })
  access: 'owner' | 'support' | 'sales' | 'technical';

  @IsOptional()
  @IsString()
  stepUpToken?: string;
}
