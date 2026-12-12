/** Requests of the Money, Support, Content, Campaigns and Files tabs */
import { applyDecorators } from '@nestjs/common';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsNotEmpty, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateIf, ValidateNested } from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { SanitizeText } from '../common/validation.transformers';
import { realDay } from './project-periods.util';

export const REQUEST_PRIORITIES = ['low', 'normal', 'high', 'urgent'];
export const REQUEST_STATUSES = ['open', 'in_progress', 'waiting', 'solved'];
export const RENEWAL_KINDS = ['support', 'domain', 'hosting', 'ssl', 'licence', 'other'];
export const CONTENT_KINDS = ['post', 'reel', 'story', 'video', 'blog', 'ad', 'email', 'report', 'other'];
export const CONTENT_STATUSES = ['idea', 'design', 'approval', 'change', 'approved', 'posted'];
export const CAMPAIGN_STATUSES = ['active', 'paused', 'ended'];

const EmptyIsNull = () => Transform(({ value }) => (value === '' ? null : value));
/** A day that does not exist, such as 30 February, becomes text the pattern refuses */
const Day = (message: string) =>
  applyDecorators(Transform(({ value }) => (value === '' ? null : typeof value === 'string' && realDay(value) ? value : value == null ? value : 'wrong')), Matches(/^\d{4}-\d{2}-\d{2}$/, { message }));
const Text = (max: number) => applyDecorators(SanitizeText(), IsString(), MaxLength(max));
const Title = (message: string, max = 200) => applyDecorators(SanitizeText(), IsString(), IsNotEmpty({ message }), MaxLength(max));
const Money = (message: string) => applyDecorators(IsNumber({ maxDecimalPlaces: 2 }, { message }), Min(0, { message }), Max(1e10, { message }));
const WebLink = () => applyDecorators(EmptyIsNull(), IsOptional(), IsString(), MaxLength(1000), Matches(/^https?:\/\/\S+$/i, { message: 'A link must start with http:// or https://' }));
/** Left out = not changed */
const IfSent = () => ValidateIf((_o, v) => v !== undefined);

// ─── Money ─────────────────────────────────────────────────────────────────

export class StaffCostDto {
  @IsString()
  @IsNotEmpty()
  userId!: string;

  /** Empty removes the cost of that day */
  @EmptyIsNull()
  @IsOptional()
  @Money('Enter the cost per hour as a number.')
  perHour?: number | null;

  @Day('Enter a valid day.')
  fromDay!: string;
}

export class ChargeDto {
  @Title('Enter what the customer pays for.')
  title!: string;

  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'Enter the amount as a number, with 2 decimals at most.' })
  @Min(0.01, { message: 'The amount must be more than zero.' })
  @Max(1e10, { message: 'The amount is too large.' })
  amount!: number;

  @IsOptional()
  @IsNumber({}, { message: 'Choose the GST rate.' })
  @Min(0)
  @Max(100)
  taxRate?: number;

  @EmptyIsNull()
  @IsOptional()
  @Matches(/^\d{4,8}$/, { message: 'An HSN or SAC code has 4 to 8 digits.' })
  hsnCode?: string | null;

  @EmptyIsNull()
  @IsOptional()
  @IsIn(['month', 'quarter', 'year'])
  repeat?: 'month' | 'quarter' | 'year' | null;

  @IsOptional()
  @Day('Enter a valid day.')
  startDay?: string | null;

  @IsOptional()
  @Day('Enter a valid last day.')
  endDay?: string | null;

  @IsOptional()
  @IsBoolean()
  adMoney?: boolean;
}

export class ChargesDto {
  @IsArray()
  @ArrayMinSize(1, { message: 'Add at least one step.' })
  @ArrayMaxSize(30, { message: 'Add 30 steps at most at one time.' })
  @ValidateNested({ each: true })
  @Type(() => ChargeDto)
  charges!: ChargeDto[];
}

export class ChargeDoneDto {
  @IsBoolean()
  done!: boolean;
}

export class ChargePeriodDto {
  /** YYYY-MM-DD, or "once" */
  @Matches(/^(once|\d{4}-\d{2}-\d{2})$/)
  period!: string;

  @IsOptional()
  @IsString()
  invoiceId?: string;

  /** This period needs no invoice from here */
  @IsOptional()
  @IsBoolean()
  skip?: boolean;
}

export class ChargeableDto {
  @IsBoolean()
  chargeable!: boolean;
}

// ─── Support ───────────────────────────────────────────────────────────────

export class SupportRequestDto {
  @IfSent()
  @Title('Enter the problem.')
  title?: string;

  @IsOptional()
  @Text(4000)
  details?: string;

  @IsOptional()
  @IsIn(REQUEST_PRIORITIES)
  priority?: string;

  @IsOptional()
  @IsIn(REQUEST_STATUSES)
  status?: string;

  @IsOptional()
  @Text(120)
  reportedBy?: string;

  @EmptyIsNull()
  @IsOptional()
  @IsString()
  assigneeId?: string | null;

  @IsOptional()
  @Text(4000)
  solution?: string;
}

export class RenewalDto {
  @IfSent()
  @IsIn(RENEWAL_KINDS, { message: 'Choose what it is.' })
  kind?: string;

  @IfSent()
  @Title('Enter the name.')
  name?: string;

  @IsOptional()
  @Text(120)
  provider?: string;

  @IsOptional()
  @Day('Enter a valid start day.')
  startDay?: string | null;

  @IfSent()
  @Day('Enter a valid end day.')
  endDay?: string;

  @EmptyIsNull()
  @IsOptional()
  @Money('Enter the price as a number.')
  price?: number | null;

  @IsOptional()
  @Text(2000)
  notes?: string;

  @IsOptional()
  @IsBoolean()
  closed?: boolean;
}

export class RenewDto {
  @Day('Enter a valid new end day.')
  endDay!: string;

  /** Adds the price to "Invoices to make" */
  @IsOptional()
  @IsBoolean()
  charge?: boolean;
}

// ─── Content and campaigns ─────────────────────────────────────────────────

export class PackageLineDto {
  @IsIn(CONTENT_KINDS)
  kind!: string;

  @IsInt({ message: 'Enter whole numbers.' })
  @Min(0)
  @Max(1000)
  perMonth!: number;
}
export class PackageDto {
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => PackageLineDto)
  lines!: PackageLineDto[];
}

export class ContentDto {
  @IfSent()
  @IsIn(CONTENT_KINDS)
  kind?: string;

  @IfSent()
  @Title('Enter a title.')
  title?: string;

  @IsOptional()
  @Text(6000)
  text?: string;

  @IsOptional()
  @Text(60)
  platform?: string;

  @WebLink()
  link?: string | null;

  @IsOptional()
  @Day('Enter a valid day.')
  day?: string | null;

  @IsOptional()
  @IsIn(CONTENT_STATUSES)
  status?: string;

  @EmptyIsNull()
  @IsOptional()
  @IsString()
  assigneeId?: string | null;

  @WebLink()
  postedLink?: string | null;
}

export class CampaignDto {
  @IfSent()
  @Title('Enter the campaign name.', 120)
  name?: string;

  @IfSent()
  @Title('Enter the platform, for example Google Ads.', 60)
  platform?: string;

  @IsOptional()
  @Day('Enter a valid start day.')
  startDay?: string | null;

  @IsOptional()
  @Day('Enter a valid end day.')
  endDay?: string | null;

  @EmptyIsNull()
  @IsOptional()
  @Money('Enter the budget as a number.')
  budget?: number | null;

  @IsOptional()
  @IsBoolean()
  paidByUs?: boolean;

  @IsOptional()
  @IsIn(CAMPAIGN_STATUSES)
  status?: string;

  @IsOptional()
  @Text(2000)
  notes?: string;
}

export class FigureDto {
  /** The campaign, or its name and platform from an Excel sheet */
  @IsOptional()
  @IsString()
  campaignId?: string;

  @IsOptional()
  @Text(120)
  campaign?: string;

  @IsOptional()
  @Text(60)
  platform?: string;

  @Day('Enter a valid day.')
  day!: string;

  @Money('Enter the money spent as a number.')
  spend!: number;

  @IsInt({ message: 'Leads must be a whole number.' })
  @Min(0)
  @Max(1e7)
  leads!: number;

  @IsOptional()
  @IsInt({ message: 'Clicks must be a whole number.' })
  @Min(0)
  @Max(1e9)
  clicks?: number;
}
export class FiguresDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(1000, { message: 'Add 1000 rows at most at one time.' })
  @ValidateNested({ each: true })
  @Type(() => FigureDto)
  rows!: FigureDto[];
}

export class ReportDto {
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'Choose the month.' })
  month!: string;

  /** Printed on the report */
  @IsOptional()
  @Text(3000)
  note?: string;
}

/** Sent by the customer, who has no login */
export class ApprovalAnswerDto {
  @IsIn(['approve', 'change'])
  answer!: 'approve' | 'change';

  @IsOptional()
  @Text(2000)
  note?: string;

  @Title('Enter your name.', 80)
  name!: string;
}
