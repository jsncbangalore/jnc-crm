import { ArrayUnique, IsArray, IsBoolean, IsEmail, IsIn, IsOptional, IsString, Length, Matches, MaxLength } from 'class-validator';
import { BUSINESS_TYPES } from '../../common/tenant-provisioning';

/** Every public sign-up body carries `website`: a hidden field people never see. Bots fill it in. */
class HoneypotDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  website?: string;
}

export class IdentifyEmailDto extends HoneypotDto {
  @IsEmail({}, { message: 'Enter a valid email address.' })
  @MaxLength(160)
  email!: string;
}

export class SignupRequestCodeDto extends HoneypotDto {
  @IsEmail({}, { message: 'Enter a valid email address.' })
  @MaxLength(160)
  email!: string;
}

export class SignupVerifyCodeDto extends HoneypotDto {
  @IsEmail({}, { message: 'Enter a valid email address.' })
  @MaxLength(160)
  email!: string;

  @IsString()
  @Matches(/^\d{6}$/, { message: 'Enter the 6-digit code from the email.' })
  code!: string;
}

export class SignupCompleteDto extends HoneypotDto {
  @IsString()
  @MaxLength(2000)
  signupToken!: string;

  @IsString()
  @Length(2, 80, { message: 'Enter your name (2 to 80 characters).' })
  name!: string;

  @IsString()
  @MaxLength(20)
  phone!: string;

  @IsString()
  @MaxLength(200)
  password!: string;

  @IsString()
  @Length(2, 120, { message: 'Enter the company name (2 to 120 characters).' })
  companyName!: string;

  @IsString()
  @Matches(/^[A-Za-z0-9]{2,12}$/, { message: 'Company code: 2 to 12 letters or digits, no spaces.' })
  companyCode!: string;

  @IsString()
  @Length(2, 60, { message: 'Choose your state.' })
  state!: string;

  @IsOptional()
  @IsString()
  @MaxLength(15)
  gstin?: string;

  /** What the company does: products, it, marketing */
  @IsOptional()
  @IsIn(BUSINESS_TYPES, { each: true })
  @ArrayUnique()
  @IsArray()
  businessTypes?: string[];

  @IsBoolean()
  acceptTerms!: boolean;
}
