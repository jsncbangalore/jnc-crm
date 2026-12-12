import { applyDecorators } from '@nestjs/common';
import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsNotEmpty, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateNested,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { SanitizeText } from '../common/validation.transformers';

export const PROJECT_STATUSES = ['planned', 'active', 'on_hold', 'completed', 'cancelled'];
export const PROJECT_TYPES = ['products', 'it', 'marketing'];
export const TASK_STATUSES = ['todo', 'in_progress', 'blocked', 'done'];
const DAY = /^(\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01]))?$/;
/** An empty box on a form means "not set" */
const EmptyIsNull = () => Transform(({ value }) => (value === '' ? null : value));

class ProjectFields {
  @SanitizeText()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @IsOptional()
  @IsIn(PROJECT_STATUSES)
  status?: string;

  @EmptyIsNull()
  @IsOptional()
  @IsIn(PROJECT_TYPES)
  type?: string | null;

  @EmptyIsNull()
  @IsOptional()
  @IsString()
  customerId?: string | null;

  @EmptyIsNull()
  @IsOptional()
  @IsString()
  managerId?: string | null;

  @EmptyIsNull()
  @IsOptional()
  @Matches(DAY, { message: 'Enter a valid start date.' })
  startDate?: string | null;

  @EmptyIsNull()
  @IsOptional()
  @Matches(DAY, { message: 'Enter a valid due date.' })
  dueDate?: string | null;

  @EmptyIsNull()
  @IsOptional()
  @IsNumber({}, { message: 'Enter the budget as a number.' })
  @Min(0)
  budget?: number | null;
}
export class CreateProjectDto extends ProjectFields {
  @SanitizeText()
  @IsString()
  @IsNotEmpty({ message: 'Enter the project name.' })
  @MaxLength(120)
  name!: string;

  /** Starts with the tasks and components of a template */
  @EmptyIsNull()
  @IsOptional()
  @IsString()
  templateId?: string | null;
}
export class UpdateProjectDto extends ProjectFields {
  @SanitizeText()
  @IsOptional()
  @IsString()
  @IsNotEmpty({ message: 'Enter the project name.' })
  @MaxLength(120)
  name?: string;
}

class TaskFields {
  @SanitizeText()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;

  @IsOptional()
  @IsIn(TASK_STATUSES)
  status?: string;

  @EmptyIsNull()
  @IsOptional()
  @IsString()
  assigneeId?: string | null;

  @EmptyIsNull()
  @IsOptional()
  @Matches(DAY, { message: 'Enter a valid due date.' })
  dueDate?: string | null;
}
export class SaveTaskDto extends TaskFields {
  @SanitizeText()
  @IsString()
  @IsNotEmpty({ message: 'Enter the task.' })
  @MaxLength(200)
  title!: string;
}
export class UpdateTaskDto extends TaskFields {
  @SanitizeText()
  @IsOptional()
  @IsString()
  @IsNotEmpty({ message: 'Enter the task.' })
  @MaxLength(200)
  title?: string;
}

export class LinkDocumentDto {
  @IsIn(['lead', 'quotation', 'order', 'invoice'])
  kind!: 'lead' | 'quotation' | 'order' | 'invoice';

  /** The document's number, as printed on it */
  @IsString()
  @IsNotEmpty({ message: 'Enter the document number.' })
  @MaxLength(60)
  number!: string;
}

export class UnlinkDocumentDto {
  @IsIn(['lead', 'quotation', 'order', 'invoice'])
  kind!: 'lead' | 'quotation' | 'order' | 'invoice';

  @IsString()
  @IsNotEmpty()
  id!: string;
}

export class MergeProjectDto {
  @IsString()
  @IsNotEmpty({ message: 'Choose the project to keep.' })
  intoId!: string;
}

// ─── Components ────────────────────────────────────────────────────────────

const Quantity = () =>
  applyDecorators(
    IsNumber({ maxDecimalPlaces: 4 }, { message: 'Enter each quantity as a number, with 4 decimals at most.' }),
    Min(0.0001, { message: 'Each quantity must be more than zero.' }),
    Max(1000000, { message: 'A quantity is too large.' }),
  );
/** "Ground floor", "Control room" */
const GroupName = () => applyDecorators(SanitizeText(), IsOptional(), IsString(), MaxLength(60, { message: 'A group name can have 60 letters at most.' }));

export class ProjectStockLineDto {
  @IsString()
  @IsNotEmpty()
  skuId!: string;

  @Quantity()
  quantity!: number;
}

export class ProjectPartLineDto {
  /** Either the item itself, or its code from an Excel sheet */
  @IsOptional()
  @IsString()
  skuId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  skuCode?: string;

  @Quantity()
  quantity!: number;

  @GroupName()
  group?: string;
}

export class AddPartsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(1000, { message: 'Add 1000 lines at most at one time.' })
  @ValidateNested({ each: true })
  @Type(() => ProjectPartLineDto)
  lines!: ProjectPartLineDto[];

  /** add = on top of what is there (default). set = this is the new quantity, so the same sheet can be sent twice. */
  @IsOptional()
  @IsIn(['add', 'set'])
  mode?: 'add' | 'set';
}

export class AddProductDto extends ProjectStockLineDto {
  @GroupName()
  group?: string;
}

export class CopyPartsDto {
  @IsString()
  @IsNotEmpty({ message: 'Choose the project to copy from.' })
  fromId!: string;
}

export class ChangePartDto {
  @IsOptional()
  @Quantity()
  quantity?: number;

  @GroupName()
  group?: string;
}

export class RemovePartsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(2000)
  @IsString({ each: true })
  ids!: string[];
}

export class MoveProjectStockDto {
  /** mark = set aside, unmark = give back, issue = use, return = used goods came back */
  @IsIn(['mark', 'unmark', 'issue', 'return'])
  action!: 'mark' | 'unmark' | 'issue' | 'return';

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(1000)
  @ValidateNested({ each: true })
  @Type(() => ProjectStockLineDto)
  lines!: ProjectStockLineDto[];

  @SanitizeText()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string;

  @IsOptional()
  @IsBoolean()
  allowNegativeStock?: boolean;
}

// ─── Templates ─────────────────────────────────────────────────────────────

export class UseTemplateDto {
  @IsString()
  @IsNotEmpty({ message: 'Choose a template.' })
  templateId!: string;
}

class TemplateTaskDto {
  @SanitizeText()
  @IsString()
  @IsNotEmpty({ message: 'Enter the task.' })
  @MaxLength(200)
  title!: string;

  /** Days after the project starts */
  @IsOptional()
  @IsInt({ message: 'Enter the day as a whole number.' })
  @Min(0)
  @Max(3650)
  day?: number | null;
}

/** Either a project to copy, or the tasks written by hand */
export class SaveTemplateDto {
  @IsOptional()
  @IsString()
  projectId?: string;

  @EmptyIsNull()
  @IsOptional()
  @IsIn(PROJECT_TYPES)
  type?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1, { message: 'Add at least one task.' })
  @ArrayMaxSize(100, { message: 'A template can have 100 tasks at most.' })
  @ValidateNested({ each: true })
  @Type(() => TemplateTaskDto)
  tasks?: TemplateTaskDto[];

  @SanitizeText()
  @IsString()
  @IsNotEmpty({ message: 'Enter a name for the template.' })
  @MaxLength(100)
  name!: string;

  @IsOptional()
  @IsBoolean()
  replace?: boolean;
}
