import { IsArray, IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, ArrayMaxSize, ArrayMinSize, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { SanitizeText } from '../../common/validation.transformers';

export const STOCK_ACTIONS = ['in', 'out', 'issue', 'mark', 'unmark', 'count'] as const;

export class StockActionDto {
  @IsString()
  skuId: string;

  /** in = add, out = remove, issue = used on a project, mark/unmark = set aside for a project, count = the real quantity counted */
  @IsIn(STOCK_ACTIONS as any)
  action: (typeof STOCK_ACTIONS)[number];

  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0)
  @Max(10000000)
  quantity: number;

  @IsString()
  @IsOptional()
  warehouseId?: string;

  @SanitizeText()
  @IsString()
  @IsOptional()
  @MaxLength(120)
  project?: string;

  @SanitizeText()
  @IsString()
  @IsOptional()
  @MaxLength(120)
  reason?: string;

  @SanitizeText()
  @IsString()
  @IsOptional()
  @MaxLength(500)
  note?: string;

  @IsNumber()
  @IsOptional()
  @Min(0)
  @Max(100000000)
  unitCost?: number;

  @IsBoolean()
  @IsOptional()
  allowNegativeStock?: boolean;
}

export class ResolveStockCheckDto {
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0)
  @Max(10000000)
  quantity: number;
}

export class BulkItemsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(1000)
  @IsString({ each: true })
  ids: string[];

  @SanitizeText()
  @IsString()
  @IsOptional()
  @MaxLength(100)
  category?: string;

  @IsString()
  @IsOptional()
  preferredSupplierId?: string;

  @IsNumber()
  @IsOptional()
  @Min(0)
  @Max(100)
  taxRate?: number;

  @IsInt()
  @IsOptional()
  @Min(0)
  @Max(100000)
  reorderPoint?: number;

  @IsInt()
  @IsOptional()
  @Min(0)
  @Max(100000)
  reorderQty?: number;
}

export class PhotoDto {
  /** Empty removes the photo */
  @IsString()
  @MaxLength(120000)
  @Matches(/^(data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+)?$/, { message: 'The photo must be a JPG, PNG or WebP picture.' })
  data: string;
}

export class BuyListLineDto {
  @IsString()
  skuId: string;

  @SanitizeText()
  @IsString()
  @IsOptional()
  @MaxLength(120)
  project?: string;

  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0.0001)
  @Max(10000000)
  quantity: number;
}

export class AddToBuyListDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(1000)
  @ValidateNested({ each: true })
  @Type(() => BuyListLineDto)
  lines: BuyListLineDto[];
}

export class BuyQuantityDto {
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0.0001)
  @Max(10000000)
  quantity: number;
}

export class UpdateWarehouseDto {
  @SanitizeText()
  @IsString()
  @IsOptional()
  @MaxLength(100)
  name?: string;

  @SanitizeText()
  @IsString()
  @IsOptional()
  @MaxLength(300)
  address?: string;

  @SanitizeText()
  @IsString()
  @IsOptional()
  @MaxLength(100)
  city?: string;
}

export class PartLineDto {
  @IsString()
  skuId: string;

  @IsNumber({ maxDecimalPlaces: 4 }, { message: 'Enter each quantity as a number.' })
  @Min(0.0001, { message: 'Each quantity must be more than zero.' })
  @Max(1000000)
  quantity: number;
}

export class SavePartsDto {
  @IsArray()
  @ArrayMaxSize(300)
  @ValidateNested({ each: true })
  @Type(() => PartLineDto)
  parts: PartLineDto[];
}

export class MakeProductDto {
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0.0001, { message: 'Enter a quantity more than zero.' })
  @Max(1000000)
  quantity: number;

  /** Puts the parts back and takes the product out */
  @IsBoolean()
  @IsOptional()
  takeApart?: boolean;

  @IsString()
  @IsOptional()
  warehouseId?: string;

  @SanitizeText()
  @IsString()
  @IsOptional()
  @MaxLength(300)
  note?: string;

  @IsBoolean()
  @IsOptional()
  allowNegativeStock?: boolean;
}
