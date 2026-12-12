/* --- C2PA CONTENT CREDENTIALS & PROVENANCE NOTICE ---
 * c2pa.action: 'c2pa.created'
 * c2pa.ai_training: 'disallowed'
 * c2pa.do_not_train: true
 * rights: 'All rights reserved by original author. Automated AI scraping without license is prohibited.'
 * ----------------------------------------------------- */

import { IsNotEmpty, IsOptional, IsString, IsArray, MaxLength, IsNumber, Min, Max, IsIn, Matches, IsBoolean } from 'class-validator';
import { Type } from 'class-transformer';
import { SanitizeText, IsValidName } from '../../common/validation.transformers';
import { PROJECT_STATUSES } from '../../projects/projects.dto';

export class CreateProjectDto {
  @SanitizeText()
  @IsNotEmpty()
  @IsString()
  @MaxLength(100)
  @IsValidName()
  name: string;

  @SanitizeText()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @IsOptional()
  @IsIn(PROJECT_STATUSES)
  status?: string;
}

export class UpdateProjectDto {
  @SanitizeText()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  @IsValidName()
  name?: string;

  @SanitizeText()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @IsOptional()
  @IsIn(PROJECT_STATUSES)
  status?: string;
}

export class AssignMembersDto {
  @IsArray()
  @IsString({ each: true })
  memberIds: string[];
}

// The person and the date are never taken from the request: the server uses the signed-in user and today (India time).
export class CreateWorkEntryDto {
  // Optional project for this row (only used by POST /activities/entries; general work has none)
  @IsOptional()
  @IsString()
  @MaxLength(64)
  projectId?: string;

  /** The support request of this project the time was spent on */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  requestId?: string;

  /** The customer pays for these hours */
  @IsOptional()
  @IsBoolean()
  chargeable?: boolean;

  @SanitizeText()
  @IsNotEmpty({ message: 'Please enter the work done.' })
  @IsString()
  @MaxLength(2000)
  workDone: string;

  @Type(() => Number)
  @IsNumber({}, { message: 'Please enter the hours spent.' })
  @Min(0.25, { message: 'Hours must be at least 0.25.' })
  @Max(24, { message: 'Hours cannot be more than 24.' })
  hours: number;

  @IsOptional()
  @IsIn(['done', 'in_progress', 'blocked'])
  status?: string;

  @SanitizeText()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  remarks?: string;
}

export class UpdateWorkEntryDto {
  /** The customer pays for these hours */
  @IsOptional()
  @IsBoolean()
  chargeable?: boolean;

  @SanitizeText()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  workDone?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.25, { message: 'Hours must be at least 0.25.' })
  @Max(24, { message: 'Hours cannot be more than 24.' })
  hours?: number;

  @IsOptional()
  @IsIn(['done', 'in_progress', 'blocked'])
  status?: string;

  @SanitizeText()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  remarks?: string;
}

export class ListWorkEntriesQueryDto {
  @IsOptional()
  @IsString()
  projectId?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  from?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  to?: string;

  @IsOptional()
  @IsString()
  userId?: string;

  @IsOptional()
  @IsIn(['true', 'false'])
  mine?: string;
}
