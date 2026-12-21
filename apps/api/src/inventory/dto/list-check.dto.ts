import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsNumber, IsOptional, IsString, IsUUID, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { PART_CATEGORIES } from '../part-match.util';

export class CheckRowDto {
  @IsOptional() @IsString() @MaxLength(400) reference?: string;
  @IsOptional() @IsString() @MaxLength(300) name?: string;
  @IsOptional() @IsString() @MaxLength(300) value?: string;
  @IsOptional() @IsString() @MaxLength(100) package?: string;
  @IsOptional() @IsString() @MaxLength(200) remark?: string;
  @IsOptional() @IsNumber() @Min(0) @Max(1_000_000) quantity?: number;
}

export class CheckListDto {
  @IsArray() @ArrayMaxSize(1000) @ValidateNested({ each: true }) @Type(() => CheckRowDto) rows: CheckRowDto[];
  /** How many boards or products are made: every quantity is multiplied by it */
  @IsOptional() @IsNumber() @Min(1) @Max(1_000_000) boards?: number;
}

export class NewItemDto {
  @IsString() @MaxLength(200) name: string;
  @IsIn(PART_CATEGORIES, { message: 'Choose one of the categories.' }) category: string;
  @IsOptional() @IsString() @MaxLength(60) packageType?: string;
}

export class ApplyLineDto {
  /** The inventory item; or `create` for a part that is not in the inventory yet */
  @IsOptional() @IsUUID() skuId?: string;
  @IsOptional() @ValidateNested() @Type(() => NewItemDto) create?: NewItemDto;
  /** How many to put on the buying list (0 = only make the item) */
  @IsNumber() @Min(0) @Max(10_000_000) buy: number;
}

export class ApplyListDto {
  @IsArray() @ArrayMaxSize(1000) @ValidateNested({ each: true }) @Type(() => ApplyLineDto) lines: ApplyLineDto[];
  @IsOptional() @IsString() @MaxLength(120) project?: string;
  @IsOptional() @IsBoolean() addToBuyList?: boolean;
}

export class MergeItemsDto {
  @IsUUID() keepId: string;
  @IsArray() @ArrayMaxSize(50) @IsUUID('all', { each: true }) mergeIds: string[];
}

export class CategoryChangeDto {
  @IsUUID() id: string;
  @IsIn(PART_CATEGORIES, { message: 'Choose one of the categories.' }) category: string;
}

export class FixCategoriesDto {
  @IsArray() @ArrayMaxSize(2000) @ValidateNested({ each: true }) @Type(() => CategoryChangeDto) changes: CategoryChangeDto[];
}
